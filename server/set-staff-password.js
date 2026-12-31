// Gives one staff account a new password and signs it out everywhere: the shared @iol2027.web.app accounts have no
// mailbox, so "Forgot your password?" cannot reach them.
// usage: NEW_PASSWORD=... npm run staff:password -- finance@iol2027.web.app   (reads DATABASE_URL from the environment or .env)
import 'dotenv/config'
import pg from 'pg'
import { checkPasswordRules, hashPassword } from './auth.js'
import { insertAudit } from './lib.js'

const email = (process.argv[2] ?? '').trim().toLowerCase()
const password = process.env.NEW_PASSWORD
const stop = (message) => { console.error(message); process.exit(1) }
if (!process.env.DATABASE_URL) stop('DATABASE_URL is not set.')
if (!email || !password) stop('usage: NEW_PASSWORD=... npm run staff:password -- <staff email>')
try { checkPasswordRules(password) } catch (error) { stop(error.message) }

const client = new pg.Client({ connectionString: process.env.DATABASE_URL })
await client.connect()
try {
  await client.query('BEGIN')
  const { rows: [account] } = await client.query(
    `UPDATE accounts SET password_hash = $1, email_verified_at = COALESCE(email_verified_at, now()), updated_at = now()
     WHERE lower(email) = $2 AND role NOT IN ('team_leader', 'participant') RETURNING id, disabled_at`, [hashPassword(password), email])
  if (!account) throw new Error(`There is no staff account ${email}.`)
  await client.query('DELETE FROM sessions WHERE account_id = $1', [account.id])
  await client.query('DELETE FROM login_attempts WHERE lower(email) = $1 AND NOT succeeded', [email])
  await insertAudit(client, { eventType: 'staff_password_changed', entityType: 'account', entityId: account.id, details: { account: email } })
  await client.query('COMMIT')
  console.log(`New password set for ${email}; every device is signed out.${account.disabled_at ? ' The account is still disabled: press Enable on Accounts.' : ''}`)
} catch (error) {
  await client.query('ROLLBACK')
  console.error(error.message)
  process.exitCode = 1
} finally {
  await client.end()
}
