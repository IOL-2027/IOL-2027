// Reusable test codes for real countries (IOL team, 4 Dec 2026), so testers can register as a given country and check
// its prices: each gets the fee rate a real code for that country would get (defaultFeeCategory). Test servers only;
// signing up again with one replaces the account made with it before, as with the Reviewland codes.
import { defaultFeeCategory } from './fees.js'

const countries = [
  // Accredited, previous IOL hosts: 10% off the team fees, up to two teams.
  ['GBR', 'United Kingdom'], ['USA', 'United States of America'], ['NLD', 'Netherlands'], ['KOR', 'Republic of Korea'], ['TWN', 'Taiwan'], ['BRA', 'Brazil'],
  // Accredited: the full rate, up to two teams.
  ['THA', 'Thailand'], ['JPN', 'Japan'], ['SGP', 'Singapore'], ['MYS', 'Malaysia'], ['PHL', 'Philippines'], ['AUS', 'Australia'], ['DEU', 'Germany'], ['ESP', 'Spain'], ['HKG', 'Hong Kong, China'],
  // Not accredited: one team, at the second-team rate.
  ['VNM', 'Vietnam'], ['IDN', 'Indonesia'], ['FRA', 'France'], ['ITA', 'Italy'], ['ARE', 'United Arab Emirates'],
  // A second set for the IOL team's testers (12 Dec 2026): one more country per fee rate.
  ['POL', 'Poland'], ['CHE', 'Switzerland'], ['MEX', 'Mexico'],
]

export const testCountryCodes = countries.map(([letters, country]) => {
  const feeCategory = defaultFeeCategory(country)
  return { code: `IOL2027-${letters}-TEST`, country: `${country} (TEST)`, feeCategory, maxTeams: feeCategory === 'non_accredited' ? 1 : 2 }
})

/** Adds any of the codes that are missing; leaves the ones already there, and anyone registered with them, alone. */
export async function addTestCountryCodes(db) {
  let added = 0
  for (const item of testCountryCodes) {
    const { rowCount } = await db.query(
      `INSERT INTO invite_codes (code, country_territory, accredited_organisation, status, reusable, fee_category, max_teams)
       VALUES ($1, $2, 'Test organisation', 'active', true, $3, $4) ON CONFLICT (code) DO NOTHING`,
      [item.code, item.country, item.feeCategory, item.maxTeams],
    )
    added += rowCount
  }
  return added
}

// Three representatives already signed up, for three other countries, one per fee rate (IOL team, 12 Dec 2026): testers
// sign in with the test password and start at the first step, as if they had just used their invitation code.
const loginCountries = [['BGR', 'Bulgaria', 'rep.bulgaria'], ['HUN', 'Hungary', 'rep.hungary'], ['ARG', 'Argentina', 'rep.argentina']]

export const testLogins = loginCountries.map(([letters, country, user]) => {
  const feeCategory = defaultFeeCategory(country)
  return { code: `IOL2027-${letters}-LOGIN`, country: `${country} (TEST)`, team: country, email: `${user}@iol2027.test`, feeCategory, maxTeams: feeCategory === 'non_accredited' ? 1 : 2 }
})

/** Adds any of the signed-up representatives that are missing; leaves the ones already there, and what testers saved, alone. */
export async function addTestLogins(db, passwordHash) {
  let added = 0
  for (const item of testLogins) {
    if ((await db.query('SELECT 1 FROM accounts WHERE lower(email) = $1', [item.email])).rowCount) continue
    const account = (await db.query(
      `INSERT INTO accounts (email, full_name, password_hash, role, email_verified_at) VALUES ($1, '', $2, 'team_leader', now()) RETURNING id`,
      [item.email, passwordHash],
    )).rows[0]
    const invite = (await db.query(
      `INSERT INTO invite_codes (code, country_territory, accredited_organisation, contact_email, status, used_at, used_by_account_id, fee_category, max_teams)
       VALUES ($1, $2, 'Test organisation', $3, 'used', now(), $4, $5, $6) RETURNING id`,
      [item.code, item.country, item.email, account.id, item.feeCategory, item.maxTeams],
    )).rows[0]
    const delegation = (await db.query(
      `INSERT INTO delegations (account_id, invite_code_id, country_territory, accredited_organisation, national_representative_name, team_leader_email,
         registration_contact_email, number_of_teams, number_of_contestants, number_of_observers, fee_category, kind)
       VALUES ($1, $2, $3, 'Test organisation', '', $4, $4, 1, 4, 0, $5, 'country') RETURNING id`,
      [account.id, invite.id, item.country, item.email, item.feeCategory],
    )).rows[0]
    await db.query(`INSERT INTO teams (delegation_id, name, code, status) VALUES ($1, $2, $3, 'draft')`,
      [delegation.id, item.team, `${item.team.slice(0, 3).toUpperCase()}-A`])
    added += 1
  }
  return added
}
