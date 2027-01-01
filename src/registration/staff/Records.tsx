import { useState } from 'react'
import { Download, RotateCw } from 'lucide-react'
import { api, roleBeside, roleLabel, type Role } from '../api'
import { Done, FilterField, Note, PAGE_SIZE, Pager, Panel, Problem, TableWrap, errorText, human, useLoad, when } from './common'

// In the order they are listed. Each file has one row per thing and plain values: dates as YYYY-MM-DD, times in
// Bangkok time, yes or no, so it can be filtered, cleaned or charted as it is.
const exportInfo: Record<string, { title: string; description: string }> = {
  summary: { title: 'Summary by country', description: 'One row per registration (each country, jury member and volunteer) with numbers only: teams, observers, single rooms, people entered, statuses, amount due, badges and check-ins. No names. Good for charts.' },
  people: { title: 'People, every detail', description: 'Everyone with every detail, including passports, health notes and status. Handle as confidential.' },
  people_status: { title: 'People and progress', description: 'Everyone’s name, country, team, role, registration stage, badge and first check-in. No personal details.' },
  delegations: { title: 'Countries', description: 'One row per registration, jury members and volunteers included: fee rate, who registered and their contacts, counts, registration, payment and travel status, room and welfare requests.' },
  payments: { title: 'Payments', description: 'One row per payment: who registered, references, receipt numbers, amounts, fee rate and tier, and who reviewed it.' },
  invoices: { title: 'Invoices', description: 'One row per invoice. A payment split between payers has a row for each payer and amount.' },
  travel: { title: 'Travel', description: 'Arrival and departure trips in date order, with how many people and who is on each.' },
  checkins: { title: 'Check-ins', description: 'Every badge scan: time, checkpoint, result, person and who scanned.' },
  rooming: { title: 'Rooming', description: 'One row per person who needs a room: gender for rooming, single room, under 20 or not, arrival and departure dates, and their room requests.' },
  welfare: { title: 'Food, health and phones', description: 'One row per person: food, medical and accessibility notes, and their phone for the WhatsApp groups. No passport data.' },
  contest: { title: 'Contest overview', description: 'One row per team: the country, its registration and payment, the team contest language, the individual contest languages and how many contestants have accessibility requirements. For the Jury coordinator.' },
  jury: { title: 'Jury and observers', description: 'One row per person, jury members and their observers: names, email, phone, arrival and departure, and where the registration stands. For the Jury coordinator.' },
  contestants: { title: 'Contestants and languages', description: 'Every contestant with their team, their individual and team contest languages, and any accessibility requirements for the contests. For the Jury and the Problem Committee.' },
}
const exportOrder = Object.keys(exportInfo)

export function Exports() {
  const { data, error } = useLoad<{ kinds: string[] }>('/api/admin/exports')
  return (
    <Panel id="exports" title="Exports" intro="Spreadsheet downloads (CSV, opens in Excel, Google Sheets or any data tool). Each role sees the files it may download; each download is recorded in the activity log.">
      <Problem message={error} />
      {data && (
        <ul className="reg-export-list">
          {[...data.kinds].sort((a, b) => exportOrder.indexOf(a) - exportOrder.indexOf(b)).map((kind) => (
            <li key={kind}>
              <div><strong>{exportInfo[kind]?.title ?? human(kind)}</strong><span>{exportInfo[kind]?.description}</span></div>
              <a className="reg-btn reg-btn-secondary" href={`/api/admin/exports/${kind}`} download><Download size={16} aria-hidden="true" />Download<span className="reg-visually-hidden"> {exportInfo[kind]?.title ?? kind}</span></a>
            </li>
          ))}
        </ul>
      )}
      <Note>Personal data in these files is covered by Thailand’s PDPA. Keep downloads on organiser devices and delete them when you are done.</Note>
    </Panel>
  )
}

type AuditEvent = {
  id: string; eventType: string; entityType: string; details: Record<string, unknown>; createdAt: string
  actorName: string | null; actorEmail: string | null; actorRole: Role | null
  /** The country, or "Jury · Anna Novak"; and what it is, as a jury member or volunteer acting on their own is named so. */
  registration: string | null
  kind: 'country' | 'jury' | 'volunteer' | null
}

export const eventText: Record<string, string> = {
  team_leader_account_created: 'Created the account', delegation_updated: 'Changed the registration', invoice_saved: 'Saved invoice details',
  team_updated: 'Changed a team', member_added: 'Added a person', member_updated: 'Changed a person', member_removed: 'Removed a person',
  lives_in_thailand_saved: 'Said whether someone lives in Thailand', travel_saved: 'Saved a trip', travel_removed: 'Removed a trip', payment_proof_uploaded: 'Uploaded proof of payment', payment_approved: 'Approved a payment', payment_rejected: 'Returned a proof',
  registration_submitted: 'Submitted the registration', guardian_consent_uploaded: 'Uploaded a consent form', badge_issued: 'Issued a badge',
  invite_created: 'Created an invitation code', invite_sent: 'Sent an invitation', invite_revoked: 'Revoked an invitation code', invite_reactivated: 'Reactivated an invitation code',
  invite_updated: 'Changed an invitation contact', export_downloaded: 'Downloaded an export', settings_updated: 'Changed settings', role_changed: 'Changed a role',
  account_created: 'Created a staff account', account_disabled: 'Disabled an account', account_enabled: 'Enabled an account', password_reset: 'Reset their password', staff_password_changed: 'Set a new password for a staff account',
  badges_issued: 'Issued badges', badge_new_qr: 'Gave a badge a new QR code', badges_print_file: 'Downloaded a badge print file', badges_marked_printed: 'Marked badges as printed',
  event_staff_added: 'Added staff badges', event_staff_updated: 'Changed a staff badge', event_staff_removed: 'Removed a staff badge',
  email_retried: 'Tried an email again', invite_codes_downloaded: 'Downloaded the invitation codes (PDF)',
  volunteer_applications_downloaded: 'Downloaded the volunteer applications', volunteer_application_removed: 'Removed a volunteer application',
  consent_forms_uploaded: 'Uploaded signed consent forms', consent_form_removed: 'Removed a signed consent form', consents_saved: 'Saved the consent answers', photo_uploaded: 'Uploaded a photo',
  payment_proof_file_removed: 'Removed a file of the proof', fee_tier_changed: 'Changed the fee rate', invite_fee_rate_changed: 'Changed a country’s fee rate', unverified_email_changed: 'Corrected the email of a new account',
  transport_planned: 'Set a pickup time and bus', pickup_schedule_sent: 'Emailed the pickup details',
  slide_added: 'Added a homepage slide', slide_changed: 'Changed a homepage slide', slide_removed: 'Removed a homepage slide', slides_reordered: 'Reordered the homepage slides',
  gallery_photo_added: 'Added a gallery photo', gallery_video_added: 'Added a gallery video', gallery_item_changed: 'Changed a gallery item', gallery_item_removed: 'Removed a gallery item',
  site_person_added: 'Added a person to a website page', site_person_changed: 'Changed a person on a website page', site_person_removed: 'Removed a person from a website page',
  site_people_reordered: 'Reordered the people on a website page', site_page_text_changed: 'Changed the text of a website page', site_page_text_reset: 'Went back to the original text of a website page',
  photos_downloaded: 'Downloaded the jury’s or volunteers’ photos',
}

/** Who did it. Badges and the change to the regular rate happen by themselves, and server/set-staff-password.js has nobody's name on it. */
export const actorText = (e: { eventType: string; actorName: string | null }) => e.actorName ?? (['badges_issued', 'fee_tier_changed', 'staff_password_changed'].includes(e.eventType) ? 'The system' : 'Account since removed')

const settingName: Record<string, string> = { fees: 'Fees', guardianConsent: 'Guardian consent policy', invoice: 'Invoice and bank account', badges: 'Badge print cut-off', badgeBack: 'Back of the badge', event: 'Dates and notices' }

const countWord: Record<string, [string, string]> = {
  badges_print_file: ['badge', 'badges'], badges_marked_printed: ['badge', 'badges'], event_staff_added: ['person', 'people'], volunteer_applications_downloaded: ['application', 'applications'],
}

function summary(event: AuditEvent) {
  const d = event.details ?? {}
  if (Array.isArray(d.fields)) return (d.fields as string[]).map((f) => human(f.replace(/([A-Z])/g, '_$1').toLowerCase())).join(', ')
  if (event.eventType === 'export_downloaded') return `${exportInfo[String(d.kind)]?.title ?? human(String(d.kind))}, ${d.rows} ${d.rows === 1 ? 'row' : 'rows'}`
  if (event.eventType === 'payment_rejected') return String(d.note ?? '')
  if (event.eventType === 'payment_approved' && d.receiptNumber) return `Receipt ${d.receiptNumber}`
  if (event.eventType === 'settings_updated') return settingName[String(d.key)] ?? human(String(d.key ?? ''))
  if (['role_changed', 'account_created', 'account_disabled', 'account_enabled', 'staff_password_changed'].includes(event.eventType)) return [d.account, d.role && (roleLabel[d.role as Role] ?? human(String(d.role)))].filter(Boolean).join(': ')
  if (event.eventType === 'invite_created') return String(d.country ?? '')
  if (event.eventType === 'invite_sent') return d.emailSent ? 'Email sent' : 'Recorded; email switched off'
  if (event.eventType.startsWith('site_p') || event.eventType === 'photos_downloaded') return [d.name, d.page && `${human(String(d.page))}${d.count ? '' : ' page'}`, d.count && `${d.count} ${d.count === 1 ? 'photo' : 'photos'}`].filter(Boolean).join(', ')
  if (d.originalFilename) return String(d.originalFilename)
  // Whose badge, which slide or picture, and how many at once.
  const named = d.name ?? d.title ?? d.caption
  if (named) return String(named)
  const [one, many] = countWord[event.eventType] ?? []
  if (one && typeof d.count === 'number') return `${d.count} ${d.count === 1 ? one : many}`
  return ''
}

/** Moving to another page of a log brings its panel back into view. */
const showPage = (panelId: string, setOffset: (offset: number) => void) => (offset: number) => {
  setOffset(offset)
  const panel = document.getElementById(panelId)
  if (panel && panel.getBoundingClientRect().top < 0) panel.scrollIntoView({ block: 'start' })
}

export function Activity() {
  const [eventType, setEventType] = useState('')
  const [offset, setOffset] = useState(0)
  const { data, error } = useLoad<{ events: AuditEvent[]; total: number }>(`/api/admin/audit?limit=${PAGE_SIZE}&offset=${offset}${eventType ? `&eventType=${eventType}` : ''}`)
  return (
    <Panel id="activity" title="Activity log" intro="Who changed what, and when. Newest first, 50 at a time.">
      <div className="reg-filter-bar">
        <FilterField id="activity-type" label="Show">
          <select id="activity-type" className="reg-control reg-control-compact" value={eventType} onChange={(e) => { setEventType(e.target.value); setOffset(0) }}>
            <option value="">Everything</option>
            {Object.entries(eventText).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </FilterField>
      </div>
      <Problem message={error} />
      {data && (data.events.length === 0 ? <Note>Nothing recorded yet.</Note> : (
        <TableWrap label="Activity log">
          <thead><tr><th scope="col">When</th><th scope="col">Who</th><th scope="col">What</th><th scope="col">Registration</th><th scope="col">Detail</th></tr></thead>
          <tbody>{data.events.map((e) => {
            const role = e.actorRole === 'team_leader' && e.kind === 'jury' ? 'Jury member' : e.actorRole === 'team_leader' && e.kind === 'volunteer' ? 'Volunteer' : e.actorRole && roleBeside(e.actorName, e.actorRole)
            return (
              <tr key={e.id}>
                <td className="reg-nowrap">{when(e.createdAt)}</td>
                <td>{e.actorName ?? <span className="reg-muted">{actorText(e)}</span>}{role && <small>{role}</small>}</td>
                <td>{eventText[e.eventType] ?? human(e.eventType)}</td>
                <td>{e.registration ?? '—'}</td>
                <td>{summary(e) || '—'}</td>
              </tr>
            )
          })}</tbody>
        </TableWrap>
      ))}
      {data && <Pager offset={offset} count={data.events.length} total={data.total} onPage={showPage('activity', setOffset)} />}
    </Panel>
  )
}

type EmailRow = {
  id: string; recipientEmail: string; purpose: string; subject: string | null; status: string; errorMessage: string | null
  attempts: number; nextAttemptAt: string | null; canRetry: boolean; createdAt: string
}

const purposeText: Record<string, string> = {
  account_verification: 'Email check code', password_reset: 'Password reset code', account_setup: 'Staff account set-up code',
  invite_code: 'Invitation code', payment_proof_received: 'Proof received', finance_proof_alert: 'Proof alert to Finance',
  payment_confirmed: 'Payment confirmed', payment_proof_returned: 'Proof returned', registration_submitted: 'Registration submitted, with invoice',
  badges_issued: 'Badges', badges_updated: 'Badge update', daily_summary: 'Daily summary',
  volunteer_application: 'Volunteer application received', pickup_schedule: 'Airport pickup details',
  consent_forms: 'Consent forms to sign', consent_forms_again: 'Consent forms to sign, changed',
  reminder_early_bird: 'Reminder: early bird payment', reminder_registration_end: 'Reminder: payment', reminder_languages: 'Reminder: contest languages', reminder_people: 'Reminder: people', reminder_travel: 'Reminder: flights',
}
const statusText: Record<string, string> = { queued: 'Queued', sending: 'Sending', sent: 'Sent', retrying: 'Trying again', failed: 'Failed', skipped: 'Skipped' }

export function EmailLog() {
  const [offset, setOffset] = useState(0)
  const [show, setShow] = useState('')
  const [busy, setBusy] = useState('')
  const [done, setDone] = useState('')
  const [problem, setProblem] = useState('')
  const { data, error, reload } = useLoad<{ deliveries: EmailRow[]; total: number }>(`/api/admin/email-deliveries?limit=${PAGE_SIZE}&offset=${offset}${show ? `&show=${show}` : ''}`)
  const retry = async (row: EmailRow) => {
    setBusy(row.id); setDone(''); setProblem('')
    try {
      const { delivery } = await api<{ delivery: EmailRow }>(`/api/admin/email-deliveries/${row.id}/retry`, { method: 'POST' })
      if (delivery.status === 'sent') setDone(`Sent to ${delivery.recipientEmail}.`)
      else setProblem(`Not sent: ${(delivery.errorMessage ?? 'unknown error').replace(/\.+$/, '')}.${delivery.status === 'retrying' ? ` It will be tried again ${when(delivery.nextAttemptAt)}.` : ''}`)
      reload()
    } catch (e) {
      setProblem(errorText(e))
    } finally {
      setBusy('')
    }
  }
  return (
    <Panel id="email" title="Email log" intro="Every email the system tried to send, newest first. When sending fails, the emails that go out on their own (payment, registration, badges, the daily summary) are tried again for about a day and a half, then marked Failed with Try again. Codes and invitations are not: whoever sent them sees the error. Skipped is an address with no mailbox (a test address, or a shared account that signs in with a username); Queued means email is switched off on this server.">
      <div className="reg-filter-bar">
        <FilterField id="email-show" label="Show">
          <select id="email-show" className="reg-control reg-control-compact" value={show} onChange={(e) => { setShow(e.target.value); setOffset(0) }}>
            <option value="">Everything</option>
            <option value="unsent">Not sent: trying again or failed</option>
          </select>
        </FilterField>
      </div>
      <Problem message={error || problem} />
      <Done message={done} />
      {data && (data.deliveries.length === 0 ? <Note>{show ? 'Every email went out.' : 'No emails yet.'}</Note> : (
        <TableWrap label="Email log">
          <thead><tr><th scope="col">When</th><th scope="col">To</th><th scope="col">Email</th><th scope="col">Status</th></tr></thead>
          <tbody>{data.deliveries.map((d) => (
            <tr key={d.id}>
              <td className="reg-nowrap">{when(d.createdAt)}</td>
              <td>{d.recipientEmail}</td>
              <td>{purposeText[d.purpose] ?? human(d.purpose)}{d.subject && <small>{d.subject}</small>}</td>
              <td className="reg-email-status">
                {statusText[d.status] ?? human(d.status)}
                {d.status === 'retrying' && <small>Attempt {d.attempts} failed. Next try {when(d.nextAttemptAt)}.</small>}
                {d.errorMessage && <small>{d.errorMessage}</small>}
                {d.canRetry && <button type="button" className="reg-btn-link" disabled={busy === d.id} onClick={() => void retry(d)}><RotateCw size={15} aria-hidden="true" />{busy === d.id ? 'Sending…' : 'Try again'}</button>}
              </td>
            </tr>
          ))}</tbody>
        </TableWrap>
      ))}
      {data && <Pager offset={offset} count={data.deliveries.length} total={data.total} onPage={showPage('email', setOffset)} />}
    </Panel>
  )
}
