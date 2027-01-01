/**
 * IOL 2027 transactional email.
 *
 * Every outbound email goes through sendEmail(), which records it in email_deliveries and sends it with:
 *   - Gmail (the organisers' own mailbox, iol2027.th@gmail.com) when GMAIL_USER and GMAIL_APP_PASSWORD are set, or
 *   - Resend when RESEND_API_KEY and EMAIL_FROM are set (needs a verified domain to reach anyone but the account owner), or
 *   - nothing: the email is only recorded ("queued").
 * Emails that go out on their own (payment, registration, badges, the daily summary) are sent with `retry`: if
 * sending fails, the message is kept and the scheduled job (jobs.js) tries again later. Codes and invitations are
 * not: whoever asked for them sees the failure and can send again. See docs/EMAIL_SETUP.md.
 */
import nodemailer from 'nodemailer'

const RESEND_API = 'https://api.resend.com/emails'

// ── colours (site palette) ─────────────────────────────────────────────────────
// White page, near-black text, no dark blocks: mail apps that force dark mode invert a plain white email cleanly.
const C = {
  ink:    '#160c1b',
  text:   '#2b2230',
  muted:  '#574e5c',
  line:   '#ddd6cb',
  orange: '#eda363',
  jade:   '#719a79',
}

const SMALL = `font-size:14px;color:${C.muted}`

const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

// ── shared layout ─────────────────────────────────────────────────────────────
// Why the reader got the email, in the footer.
const TEAM_LEADER_REASON = 'This message was sent to you because you are registering your country or territory for IOL 2027 as its national representative.'
const ORGANISER_REASON = 'This message was sent to you because you are an IOL 2027 organiser with access to the registration back office.'
const ACCOUNT_REASON = 'This message was sent to you because someone asked for a code for your IOL 2027 account.'
// Jury members and volunteers register only themselves (review of 27 Nov 2026: they were told they register a country).
const reasonFor = (kind = 'country') => (kind === 'jury' ? 'This message was sent to you because you are registering for IOL 2027 as a member of the jury.'
  : kind === 'volunteer' ? 'This message was sent to you because you are registering for IOL 2027 as a volunteer.' : TEAM_LEADER_REASON)

/** What a jury member or volunteer registers as, where a country's emails name the delegation. */
const ownRole = (kind) => (kind === 'jury' ? 'Jury member' : 'Volunteer')

function layout(previewText, bodyHtml, reason = TEAM_LEADER_REASON) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<meta name="color-scheme" content="light only">
<meta name="supported-color-schemes" content="light only">
<title>IOL 2027 Thailand</title>
<style>:root{color-scheme:light only;supported-color-schemes:light only}</style>
<!--[if mso]><noscript><xml><o:OfficeDocumentSettings><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml></noscript><![endif]-->
</head>
<body style="margin:0;padding:0;background:#ffffff;color:${C.text};font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;-webkit-font-smoothing:antialiased">
<span style="display:none;max-height:0;overflow:hidden">${previewText}&nbsp;</span>
<table width="100%" cellpadding="0" cellspacing="0" role="presentation" bgcolor="#ffffff" style="background:#ffffff">
  <tr><td align="center" style="padding:32px 20px 40px">
    <table width="600" cellpadding="0" cellspacing="0" role="presentation" bgcolor="#ffffff" style="max-width:600px;width:100%;background:#ffffff">

      <!-- header -->
      <tr><td style="padding:0 0 16px;border-bottom:3px solid ${C.orange}">
        <p style="margin:0;font-size:20px;font-weight:700;line-height:1.2;color:${C.ink}">IOL 2027</p>
        <p style="margin:4px 0 0;font-size:14px;line-height:1.4;color:${C.muted}">International Linguistics Olympiad · Bangkok, Thailand</p>
      </td></tr>

      <!-- body -->
      <tr><td style="padding:32px 0 12px">
        ${bodyHtml}
      </td></tr>

      <!-- footer -->
      <tr><td style="padding:20px 0 0;border-top:1px solid ${C.line}">
        <p style="margin:0;font-size:14px;color:${C.muted};line-height:1.6">
          IOL 2027 Organising Committee · Bangkok, Thailand<br>
          <a href="mailto:iol2027.th@gmail.com" style="color:${C.ink}">iol2027.th@gmail.com</a>
          · add it to your contacts, so our emails reach your inbox and not spam
        </p>
        <p style="margin:12px 0 0;font-size:13px;color:${C.muted};line-height:1.5">
          ${reason}
          Do not share this email with unauthorised parties.
        </p>
      </td></tr>

    </table>
  </td></tr>
</table>
</body>
</html>`
}

function h1(text) {
  return `<h1 style="margin:0 0 20px;font-size:26px;font-weight:700;line-height:1.25;color:${C.ink}">${text}</h1>`
}

function p(text, style = '') {
  return `<p style="margin:0 0 16px;font-size:16px;line-height:1.6;color:${C.text};${style}">${text}</p>`
}

function codeBlock(code, expiry = 'Expires in 30 minutes') {
  return `<table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="margin:24px 0">
    <tr><td align="center" style="border:2px solid ${C.ink};border-radius:10px;padding:20px 16px">
      <p style="margin:0 0 6px;font-size:14px;color:${C.muted}">Your code</p>
      <p style="margin:0;padding-left:.25em;font-size:34px;font-weight:700;letter-spacing:.25em;color:${C.ink};font-family:'Courier New',Courier,monospace">${code}</p>
      <p style="margin:8px 0 0;font-size:14px;color:${C.muted}">${expiry}</p>
    </td></tr>
  </table>`
}

function infoTable(rows) {
  const cells = rows.map(([label, value], index) => {
    const rule = index < rows.length - 1 ? `border-bottom:1px solid ${C.line};` : ''
    return `
    <tr>
      <td style="padding:12px 16px;${rule}font-size:14px;line-height:1.4;color:${C.muted};width:40%;vertical-align:top">${label}</td>
      <td style="padding:12px 16px;${rule}font-size:16px;line-height:1.4;font-weight:600;color:${C.ink};word-break:break-word">${esc(value)}</td>
    </tr>`
  }).join('')
  return `<table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="border:1px solid ${C.line};border-radius:8px;border-collapse:separate;margin:24px 0">
    <tbody>${cells}</tbody>
  </table>`
}

function button(label, href) {
  return `<table cellpadding="0" cellspacing="0" role="presentation" style="margin:28px 0 8px">
    <tr><td bgcolor="${C.orange}" style="background:${C.orange};border-radius:8px">
      <a href="${href}" style="display:inline-block;padding:14px 24px;font-size:16px;font-weight:700;color:${C.ink};text-decoration:none">${label} →</a>
    </td></tr>
  </table>`
}

function notice(text, color = C.jade) {
  const tint = color === C.orange ? '#fdf4ea' : '#f0f6f1'
  return `<table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="margin:20px 0">
    <tr><td bgcolor="${tint}" style="border-left:4px solid ${color};background:${tint};padding:14px 18px;border-radius:0 8px 8px 0;font-size:15px;line-height:1.6;color:${C.ink}">${text}</td></tr>
  </table>`
}

// ── email builders ────────────────────────────────────────────────────────────

export function buildVerificationEmail({ countryTerritory, fullName, code, kind = 'country' }) {
  const subject = 'Your IOL 2027 verification code'
  const preview = `Your verification code is ${code} — expires in 30 minutes.`
  const body = `
    ${h1('Verify your email')}
    ${p(`Hi ${esc(fullName || 'there')},`)}
    ${p(kind === 'country'
      ? `You're creating the registration account for <strong style="color:${C.ink}">${esc(countryTerritory)}</strong> at IOL 2027. Enter the code below to verify your email address and continue.`
      : `You're creating your IOL 2027 ${kind === 'jury' ? 'jury' : 'volunteer'} registration account. Enter the code below to verify your email address and continue.`)}
    ${codeBlock(code)}
    ${p(`If you did not request this code, please ignore this email.`, SMALL)}
  `
  return { subject, html: layout(preview, body, reasonFor(kind)) }
}

export function buildProofReceivedEmail({ countryTerritory, fullName, paymentReference, amountDue, currency, invoiceCount, peopleUrl, kind = 'country' }) {
  const country = kind === 'country'
  const subject = 'Payment proof received — IOL 2027'
  const preview = country ? `We received your payment proof for ${countryTerritory}. People is open now, so you can carry on with your registration.` : 'We received your payment proof. You can carry on with your registration.'
  const body = `
    ${h1('Payment proof received')}
    ${p(`Hi ${esc(fullName || 'there')},`)}
    ${p(`We have received your proof of payment for ${country ? `the IOL 2027 registration of <strong style="color:${C.ink}">${esc(countryTerritory)}</strong>` : 'your IOL 2027 registration'}.
         Your payment is being verified against the bank statement, typically within 5 business days. Please note that international bank transfers may require additional processing time before the funds are received. You will be emailed once the payment is confirmed.`)}
    ${infoTable([
      country ? ['Delegation', countryTerritory] : ['Registering as', ownRole(kind)],
      ['Payment reference', paymentReference],
      ['Amount declared', amountDue ? `${Number(amountDue).toLocaleString()} ${currency || 'USD'}` : 'Not specified'],
      ['Invoices requested', String(invoiceCount || 1)],
      ['Status', 'Awaiting payment verification'],
    ])}
    ${notice(country ? '<strong>You do not need to wait.</strong> People is open now, so you can add everyone’s details while the payment is being verified.' : '<strong>You do not need to wait.</strong> Carry on with the other steps while the payment is being verified.')}
    ${peopleUrl ? button('Continue your registration', peopleUrl) : ''}
    ${p(`${country ? 'Team and observers' : kind === 'jury' ? 'Your room, whether you bring an observer,' : 'Your room'} and the invoice details are now locked, because they set the amount you paid. To change them, reply to this email.`, SMALL)}
    ${p(`If you have questions about your payment, reply to this email with your payment reference.`, SMALL)}
  `
  return { subject, html: layout(preview, body, reasonFor(kind)) }
}

export function buildProofReturnedEmail({ countryTerritory, fullName, paymentReference, note, paymentUrl, kind = 'country' }) {
  const country = kind === 'country'
  const subject = 'Please upload a new proof of payment — IOL 2027'
  const preview = `${country ? `The proof of payment for ${countryTerritory}` : 'Your proof of payment'} could not be matched. Please upload a new one.`
  const body = `
    ${h1('Please upload a new proof of payment')}
    ${p(`Hi ${esc(fullName || 'there')},`)}
    ${p(`Your proof of payment ${country ? `for <strong style="color:${C.ink}">${esc(countryTerritory)}</strong> ` : ''}could not be matched against the bank statement, so it has been returned.`)}
    ${notice(`<strong>Note:</strong> ${esc(note)}`, C.orange)}
    ${infoTable([
      country ? ['Delegation', countryTerritory] : ['Registering as', ownRole(kind)],
      ['Payment reference', paymentReference],
    ])}
    ${p('Add the missing or corrected files in the Payment step, and remove any that were wrong. Everything else you have entered is kept, and you can carry on with the other steps meanwhile.')}
    ${button('Upload a new proof', paymentUrl)}
    ${p(`If you have questions about your payment, reply to this email with your payment reference.`, SMALL)}
  `
  return { subject, html: layout(preview, body, reasonFor(kind)) }
}

export function buildFinanceAlertEmail({ countryTerritory, paymentReference, amountDue, currency, proofFilename, delegationId, kind = 'country' }) {
  const subject = `[IOL 2027 Finance] Proof received — ${countryTerritory} · ${paymentReference}`
  const preview = `New payment proof uploaded for ${countryTerritory}.`
  const body = `
    ${h1('New payment proof')}
    ${p(`A ${kind === 'country' ? 'national representative' : kind === 'jury' ? 'jury member' : 'volunteer'} has uploaded a proof of payment, and it is waiting for Finance to review it.`)}
    ${infoTable([
      ['Delegation', countryTerritory],
      ['Payment reference', paymentReference],
      ['Amount declared', amountDue ? `${Number(amountDue).toLocaleString()} ${currency || 'USD'}` : 'Not specified'],
      ['Files uploaded', proofFilename || '—'],
      ['Delegation ID', delegationId],
    ])}
    ${notice(`Use the admin dashboard to confirm or reject this payment. Confirming will automatically send them a confirmation email.`, C.orange)}
  `
  return { subject, html: layout(preview, body, ORGANISER_REASON) }
}

/** `travelComplete` and `submitted` decide what comes next: the flights, submitting, or nothing more. */
export function buildPaymentConfirmedEmail({ countryTerritory, fullName, paymentReference, amountPaid, currency, receiptNumber, travelUrl, paymentUrl, kind = 'country', travelComplete = false, submitted = false }) {
  const country = kind === 'country'
  const subject = 'Payment confirmed — IOL 2027 registration'
  const preview = `Your payment ${country ? `for ${countryTerritory} ` : ''}is confirmed.${travelComplete ? '' : country ? ' Next, add everyone’s flights.' : ' Next, add your travel.'}`
  const next = !travelComplete
    ? (country
      ? '<strong>Next: add your flights.</strong> Enter each person’s arrival and departure, with flight number, date and time, in the Travel step. Once your registration is submitted and everyone’s travel is in, we will email you everyone’s badges.'
      : '<strong>Next: your travel.</strong> Enter your arrival and departure in the Travel step, or say there that you live in Thailand. Once your registration is submitted and your travel is in, we will email you your badge.')
    : submitted ? `<strong>Everything is in.</strong> ${country ? 'Everyone’s badges follow' : 'Your badge follows'} in a separate email.`
    : `<strong>Next: submit your registration.</strong> Once it is submitted, we will email you ${country ? 'everyone’s badges' : 'your badge'}.`
  const body = `
    ${h1('Payment confirmed')}
    ${p(`Hi ${esc(fullName || 'there')},`)}
    ${p(`Your payment ${country ? `for <strong style="color:${C.ink}">${esc(countryTerritory)}</strong> ` : ''}has been verified and confirmed. Thank you.`)}
    ${infoTable([
      country ? ['Delegation', countryTerritory] : ['Registering as', ownRole(kind)],
      ['Payment reference', paymentReference],
      ['Amount confirmed', amountPaid ? `${Number(amountPaid).toLocaleString()} ${currency || 'USD'}` : '—'],
      ...(receiptNumber ? [['Receipt number', receiptNumber]] : []),
    ])}
    ${notice(next)}
    ${travelComplete ? button('See where everything stands', travelUrl.replace('step=travel', 'step=submit')) : button(country ? 'Add flight details' : 'Go to Travel', travelUrl)}
    ${p(`Your e-receipt is in the Payment step of the registration portal: <a href="${paymentUrl}" style="color:${C.ink}">download the receipt</a>.`, SMALL)}
  `
  return { subject, html: layout(preview, body, reasonFor(kind)) }
}

export function buildRegistrationSubmittedEmail({ countryTerritory, fullName, numberOfTeams, numberOfObservers, paymentConfirmed, travelComplete, travelUrl, kind = 'country', owes = true, peopleDeadline, travelDeadline, peopleClosed = false, travelClosed = false }) {
  const country = kind === 'country'
  const [theDetails, theTravel] = country ? ['people’s details', 'flights'] : ['your details', 'your travel']
  const organisers = `<a href="mailto:iol2027.th@gmail.com" style="color:${C.ink}">iol2027.th@gmail.com</a>`
  const subject = 'Registration submitted — IOL 2027'
  const preview = country ? `The registration for ${countryTerritory} has been submitted. Your invoice is attached.` : `Your IOL 2027 registration has been submitted.${owes ? ' Your invoice is attached.' : ''}`
  const paid = paymentConfirmed || !owes
  const settled = paid && travelComplete
  const next = [
    !paid && 'Your transfer is being verified. You will be emailed once the payment is confirmed.',
    !travelComplete && (country ? 'Add each person’s arrival and departure in the Travel step.' : 'Add your arrival and departure in the Travel step, or say there that you live in Thailand.'),
    settled
      ? (country ? 'Everything is in. Everyone’s badges follow in a separate email.' : 'Everything is in. Your badge follows in a separate email.')
      : (country ? 'Once the payment is confirmed and everyone’s travel is in, we will email you everyone’s badges.' : `Once ${owes ? 'the payment is confirmed and ' : ''}your travel is in, we will email you your badge.`),
  ].filter(Boolean)
  const body = `
    ${h1('Registration submitted')}
    ${p(`Hi ${esc(fullName || 'there')},`)}
    ${p(country
      ? `The registration for <strong style="color:${C.ink}">${esc(countryTerritory)}</strong> at IOL 2027 has been submitted. Your invoice is attached to this email as a PDF.`
      : `Your registration for IOL 2027 has been submitted.${owes ? ' Your invoice is attached to this email as a PDF.' : ''}`)}
    ${infoTable([
      ...(country ? [['Delegation', countryTerritory], ['Teams', String(numberOfTeams || 1)]] : [['Registering as', ownRole(kind)]]),
      ...(country || numberOfObservers ? [['Observers', String(numberOfObservers || 0)]] : []),
      ['Registration', 'Submitted'],
      ...(owes ? [['Payment', paymentConfirmed ? 'Confirmed' : 'Being verified']] : []),
    ])}
    ${notice(`<strong>What happens next</strong><ul style="margin:8px 0 0;padding-left:20px">${next.map((item) => `<li style="margin:4px 0">${item}</li>`).join('')}</ul>`, settled ? C.jade : C.orange)}
    ${travelComplete ? button('See where everything stands', travelUrl.replace('step=travel', 'step=submit')) : button(country ? 'Add flight details' : 'Go to Travel', travelUrl)}
    ${p(travelClosed ? `To change ${theDetails} or ${theTravel} now, please write to ${organisers}.`
      : peopleClosed ? `You can still change ${theTravel} in the registration portal until ${longDate(travelDeadline)}. To change ${theDetails} now, please write to ${organisers}.`
      : peopleDeadline && travelDeadline
      ? `You can still change ${theDetails} in the registration portal until ${longDate(peopleDeadline)}, and ${theTravel} until ${longDate(travelDeadline)}.`
      : `You can still update ${country ? 'people' : 'your details'} and travel in the registration portal.`, SMALL)}
  `
  return { subject, html: layout(preview, body, reasonFor(kind)) }
}

/** "1 July 2027" from "2027-07-01". */
const longDate = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })

function tag(text) {
  return `<span style="display:inline-block;margin-left:8px;padding:2px 8px;border-radius:10px;background:#fdf4ea;font-size:12px;font-weight:700;line-height:1.5;color:${C.ink};vertical-align:2px">${text}</span>`
}

const changeTag = { new: 'New', changed: 'Changed', new_qr: 'New QR code' }
const changeText = {
  new: (name) => `New badge for ${name}`,
  changed: (name) => `Name, role or team changed for ${name}`,
  new_qr: (name) => `New QR code for ${name}. The old one no longer scans`,
}

/**
 * Every person's badge, attached to the email as a PDF. `people` is what each badge says ({ name, fullName, role,
 * detail, change, skippedName }). An `update` follows a change since the last email: `change` marks each badge that
 * is new or different, and `removed` names the people no longer in the delegation. A jury member or volunteer alone
 * (`one`) is written to about their own badge.
 */
export function buildBadgesEmail({ countryTerritory, fullName, people, removed = [], update = false, printCutoff, cutoffPassed, portalUrl, kind = 'country' }) {
  const country = kind === 'country'
  const one = !country && people.length === 1
  const subject = !country ? (update ? 'Your badge has changed — IOL 2027' : 'Your IOL 2027 badge: please check the name')
    : update ? `Badge update for ${countryTerritory} — IOL 2027` : `Badges for ${countryTerritory}: please check the names — IOL 2027`
  const checkBy = cutoffPassed ? '' : ` by ${longDate(printCutoff)}`
  const preview = one ? `${update ? 'Your badge has changed. The new one is' : 'Your badge is'} attached as a PDF. Please check the name${checkBy}.`
    : update ? `The badges ${country ? `for ${countryTerritory} ` : ''}have changed. Every badge is attached again.`
    : `${people.length} badges${country ? ` for ${countryTerritory}` : ''}, attached as PDFs. Please check the names${checkBy}.`
  const changes = [
    ...people.filter((person) => person.change).map((person) => changeText[person.change](esc(person.name))),
    ...removed.map((name) => `${esc(name)} is no longer in the ${country ? 'delegation' : 'registration'}, so their badge no longer scans`),
  ]
  const rows = people.map((person, i) => {
    const rule = i < people.length - 1 ? `border-bottom:1px solid ${C.line};` : ''
    return `<tr><td style="padding:14px 16px;${rule}">
      <p style="margin:0;font-size:17px;font-weight:700;line-height:1.35;color:${C.ink}">${esc(person.name)}${person.change ? tag(changeTag[person.change]) : ''}</p>
      ${person.fullName ? `<p style="margin:2px 0 0;font-size:14px;line-height:1.45;color:${C.text}">${esc(person.fullName)}</p>` : ''}
      <p style="margin:2px 0 0;font-size:14px;line-height:1.45;color:${C.muted}">${esc(person.role)}${person.detail ? ` · ${esc(person.detail)}` : ''}</p>
      ${person.skippedName ? `<p style="margin:6px 0 0;font-size:13px;line-height:1.45;color:${C.muted}">“${esc(person.skippedName)}” has characters the badge fonts cannot print, so the name above is printed instead.</p>` : ''}
      ${(person.transfers ?? []).map((line) => `<p style="margin:6px 0 0;font-size:14px;line-height:1.45;color:${C.text}">${esc(line)}</p>`).join('')}
    </td></tr>`
  }).join('')
  const cutoff = cutoffPassed
    ? `The print cut-off (${longDate(printCutoff)}) has passed, so a change made now is printed at the registration desk when you arrive.`
    : `<strong>Please check ${one ? 'the' : 'every'} name by ${longDate(printCutoff)}.</strong> That is the last day for changes to go to the print shop. Anything changed later is printed at the registration desk when you arrive.`
  const body = `
    ${h1(one ? (update ? 'Your badge has changed' : 'Your badge is ready') : update ? 'Your badges have changed' : 'Your badges are ready')}
    ${p(`Hi ${esc(fullName || 'there')},`)}
    ${one && update ? p('Your badge has changed since our last email. The new one is attached, so please use it in place of the earlier one.')
      : update && !country ? p('The badges have changed since our last email. Every badge is attached again, so this email replaces the earlier one.')
      : update
      ? p(`The badges for <strong style="color:${C.ink}">${esc(countryTerritory)}</strong> have changed since our last email. Every badge is attached again, so this email replaces the earlier one.`)
      : country ? p(`Everything for <strong style="color:${C.ink}">${esc(countryTerritory)}</strong> is in: the registration is submitted, the payment is confirmed and everyone’s travel is added. Each person’s badge is attached as a PDF, exactly as it will be printed.`)
      : p(`Everything is in for your IOL 2027 registration. ${one ? 'Your badge is' : 'Each badge is'} attached as a PDF, exactly as it will be printed.`)}
    ${changes.length ? notice(`<strong>What changed</strong><ul style="margin:8px 0 0;padding-left:20px">${changes.map((line) => `<li style="margin:4px 0">${line}</li>`).join('')}</ul>`) : ''}
    ${notice(cutoff, C.orange)}
    <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="border:1px solid ${C.line};border-radius:8px;border-collapse:separate;margin:24px 0">
      <tbody>${rows}</tbody>
    </table>
    ${notice(`${one ? 'Your' : 'Each'} badge has a personal QR code. Staff scan it at the arrival desk and at event checkpoints. ${one ? 'The code' : `Forward ${country ? 'each person' : 'your observer'} their own PDF, with their transfers listed above: the code`} scans from a phone screen as well as from the printed badge you collect in Bangkok.`)}
    ${people.some((person) => (person.transfers ?? []).some((line) => /to follow/i.test(line))) ? p('Any pickup times still to come will be emailed separately, as soon as the transport team plans the buses.', SMALL) : ''}
    ${p(`To correct ${one ? 'the' : 'a'} name, change it in ${country ? 'the People step' : 'Your details'} ${country ? 'of' : 'in'} the <a href="${portalUrl}/?step=people" style="color:${C.ink}">registration portal</a>, or reply to this email. Changes reach you the next morning, with ${one ? 'the new badge attached' : 'every badge attached again'}.`, SMALL)}
  `
  return { subject, html: layout(preview, body, reasonFor(kind)) }
}

/**
 * The registration admins' morning summary: badges waiting to be printed, the print cut-off, and emails that could not
 * be sent. Rows with nothing to report are left out.
 */
export function buildSummaryEmail({ fullName, toPrint, staffToPrint, reprint, needQr, waiting, badgeEmails, failedEmails, printCutoff, daysToCutoff, portalUrl }) {
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`
  const headline = [
    toPrint && plural(toPrint, 'badge to print', 'badges to print'),
    reprint && `${reprint} to print again`,
    failedEmails && plural(failedEmails, 'email not sent', 'emails not sent'),
  ].filter(Boolean).join(', ')
  const subject = `IOL 2027 registration: ${headline}`
  const cutoff = daysToCutoff > 1 ? `${longDate(printCutoff)}, in ${daysToCutoff} days` : daysToCutoff === 1 ? `${longDate(printCutoff)}, tomorrow`
    : daysToCutoff === 0 ? `${longDate(printCutoff)}, today` : `${longDate(printCutoff)}, passed`
  const rows = [
    toPrint && ['Badges to print', staffToPrint ? `${toPrint}, of which ${staffToPrint} for staff, guides, volunteers or guests` : String(toPrint)],
    reprint && ['Badges to print again', `${reprint}, changed after they were printed`],
    needQr && ['Badges that need a new QR first', String(needQr)],
    ['Print cut-off', cutoff],
    waiting.people && ['Countries still finishing registration', `${plural(waiting.countries, 'country', 'countries')}, ${plural(waiting.people, 'person', 'people')} without a badge yet`],
    ['Badge emails to national representatives in the last day', String(badgeEmails)],
    failedEmails && ['Emails not sent', `${failedEmails}, after trying for a day and a half`],
  ].filter(Boolean)
  const body = `
    ${h1('Daily summary')}
    ${p(`Hi ${esc(fullName || 'there')},`)}
    ${p('Here is what is waiting in the registration back office this morning.')}
    ${infoTable(rows)}
    ${button('Open Badges', `${portalUrl}/staff#badges`)}
    ${failedEmails ? p(`<a href="${portalUrl}/staff#email" style="color:${C.ink}">Open the email log</a> to see why emails were not sent and to try them again.`) : ''}
    ${p('Sent at 8:00 Bangkok time on days when these numbers change. Printing stays with you: download the print file in Badges, send it to the print shop, then mark the badges as printed.', SMALL)}
  `
  return { subject, html: layout(headline, body, ORGANISER_REASON) }
}

export function buildPasswordCodeEmail({ fullName, code, setup, portalUrl, email }) {
  const subject = setup ? 'Set up your IOL 2027 staff account' : 'Reset your IOL 2027 password'
  const expiry = setup ? 'Expires in 7 days' : 'Expires in 30 minutes'
  const preview = `Your code is ${code}. ${expiry}.`
  const body = `
    ${h1(setup ? 'Set your password' : 'Reset your password')}
    ${p(`Hi ${esc(fullName || 'there')},`)}
    ${p(setup
      ? 'An IOL 2027 organiser has created a staff account for you. Use the button below: it opens the page to set your password, with your email address filled in. Enter this code there.'
      : 'Someone asked to reset the password for your IOL 2027 account. Enter this code on the sign-in page to choose a new password.')}
    ${codeBlock(code, expiry)}
    ${setup && portalUrl ? button('Set your password', `${portalUrl}/staff?reset=${encodeURIComponent(email ?? '')}`) : ''}
    ${p('If you did not ask for this, you can ignore this email. Your password stays the same.', SMALL)}
  `
  return { subject, html: layout(preview, body, setup ? ORGANISER_REASON : ACCOUNT_REASON) }
}

/** The invitation, with the guide that shows every step (approved by the user, 1 Jan 2027). */
export function buildInviteEmail({ countryTerritory, organisation, code, portalUrl }) {
  const guideUrl = `${portalUrl.replace(/\/portal\/?$/, '')}/docs/national-representatives`
  const subject = `Your IOL 2027 registration invitation — ${countryTerritory}`
  const preview = `Your invitation code for ${countryTerritory} is ${code}.`
  const body = `
    ${h1('Register your team for IOL 2027')}
    ${p(`You are receiving this as the official contact for <strong style="color:${C.ink}">${esc(countryTerritory)}</strong>${organisation ? ` (${esc(organisation)})` : ''}. The 24th International Linguistics Olympiad takes place in Bangkok, Thailand, from 21 to 28 July 2027.`)}
    ${p('Use this code once to create your country’s registration account. It links the account to your country and its team allowance.')}
    ${infoTable([['Country or territory', countryTerritory], ['Invitation code', code]])}
    ${button('Create the account', `${portalUrl}/?invite=${encodeURIComponent(code)}`)}
    ${p(`The <a href="${guideUrl}" style="color:${C.ink}">guide for national representatives</a> shows every step with pictures, and what to have ready before you start.`)}
    ${notice('Registration happens in stages: team numbers and payment first, then people, travel once flights are booked, the signed consent forms, and finally submitting. Everything saved is kept, so it can be done over several sittings.')}
    ${p('Please do not forward this code outside your national organisation. If you are not the right contact, reply to this email.', SMALL)}
  `
  return { subject, html: layout(preview, body) }
}

/** The answer to the volunteer form on the website (meeting of 24 Dec 2026): what was received, and what happens next. */
export function buildVolunteerApplicationEmail({ fullName, email, phone, country, age, organisation, languages, cvFilename }) {
  const subject = 'We have received your volunteer application — IOL 2027'
  const preview = 'Thank you for applying to volunteer at IOL 2027. The organisers will read your application and write to you.'
  const body = `
    ${h1('Application received')}
    ${p(`Hi ${esc(fullName)},`)}
    ${p('Thank you for applying to volunteer at the 24th International Linguistics Olympiad, in Bangkok, Thailand, from 21 to 28 July 2027. We have received your application and your CV.')}
    ${infoTable([['Name', fullName], ['Email', email], ['Phone', phone], ['Country', country], ['Age on 21 July 2027', String(age)], ['University or workplace', organisation || 'Left blank'], ['Languages', languages], ['CV', cvFilename]])}
    ${notice('<strong>What happens next</strong><br>The organisers read every application and choose the volunteers. If you are chosen, we will email you an invitation code to register.')}
    ${p('To correct something, send the form again with the same email address: the newest application replaces the earlier one.', SMALL)}
    ${p('If you did not send this application, reply to this email and we will remove it.', SMALL)}
  `
  return { subject, html: layout(preview, body, 'This message was sent to you because this email address was used to apply as a volunteer for IOL 2027.') }
}

/**
 * A reminder before something closes (IOL Board, 16 Nov 2026): the early bird rate, the last day to pay,
 * People, travel or the contest languages. `items` lists what is still missing, in plain words.
 */
export function buildReminderEmail({ fullName, countryTerritory, title, lead, deadline, items = [], buttonLabel, url, kind = 'country' }) {
  const subject = `${title} — IOL 2027`
  const preview = `${lead} ${deadline}.`
  const body = `
    ${h1(esc(title))}
    ${p(`Hi ${esc(fullName || 'there')},`)}
    ${p(`${esc(lead)} <strong style="color:${C.ink}">${esc(deadline)}</strong>.`)}
    ${items.length ? `${p(kind === 'country' ? `Still to do for ${esc(countryTerritory)}:` : 'Still to do:')}<ul style="margin:0 0 16px;padding-left:20px;font-size:15px;line-height:1.6;color:${C.ink}">${items.slice(0, 15).map((item) => `<li>${esc(item)}</li>`).join('')}${items.length > 15 ? `<li>and ${items.length - 15} more</li>` : ''}</ul>` : ''}
    ${button(buttonLabel, url)}
    ${p('If you have already done this, thank you: there is nothing more to do. Questions? Reply to this email.', SMALL)}
  `
  return { subject, html: layout(preview, body, reasonFor(kind)) }
}

/**
 * The consent forms (meeting of 24 Nov 2026), one PDF for each person, attached: Form A for anyone 20 or over on 21 July
 * 2027, Form B, signed by a parent or guardian, for anyone younger. Sent once People is complete, and again on request.
 * A jury member or volunteer registering alone is written to about their own form, and parents are mentioned only when
 * someone's form needs one (IOL Board, 26 Dec 2026).
 */
export function buildConsentFormsEmail({ fullName, countryTerritory, people, url, again = false, kind = 'country' }) {
  const self = kind !== 'country' && people.length === 1
  const subject = `Consent ${self ? 'form' : 'forms'} to sign — IOL 2027`
  const guardian = people.some((person) => person.form === 'under20')
  const preview = self ? 'Your consent form, attached.' : `${people.length} consent ${people.length === 1 ? 'form' : 'forms'}${kind === 'country' ? ` for ${countryTerritory}` : ''}, attached.`
  const rows = people.map((person) => `<li>${esc(person.name)}: ${person.form === 'under20' ? 'Form B, signed by a parent or guardian' : 'Form A, signed by themselves'}</li>`).join('')
  const body = `
    ${h1(`Consent ${self ? 'form' : 'forms'} to sign`)}
    ${p(`Hi ${esc(fullName || 'there')},`)}
    ${self ? `${p(`${again ? 'Here again is' : 'Here is'} your consent form, with your name already filled in. It covers the photos, videos and personal data of IOL 2027.`)}
    ${p('Please sign it yourself. The form can be filled in on a computer or tablet, or printed, signed by hand and photographed.')}
    ${p('Then upload the signed form in the portal and tick whether you consent. The registration can be submitted once it is in.')}` : `${p(`${again ? 'Here again are' : 'Here are'} the consent forms for ${kind === 'country' ? `<strong style="color:${C.ink}">${esc(countryTerritory)}</strong>, one for each person, with their name and country already filled in` : 'you and your observer, with your names already filled in'}. They cover the photos, videos and personal data of IOL 2027.`)}
    <ul style="margin:0 0 16px;padding-left:20px;font-size:15px;line-height:1.6;color:${C.ink}">${rows}</ul>
    ${p(`Please pass each form on to be signed.${guardian ? ' Anyone under 20 on 21 July 2027 needs a parent or guardian to sign.' : ''} The forms can be filled in on a computer or tablet, or printed, signed by hand and photographed.`)}
    ${p('Then upload the signed forms in the portal, as one file or several, and tick for each person whether they consent. The registration can be submitted once they are in.')}`}
    ${button(self ? 'Go to Consent form' : 'Go to Consent forms', url)}
    ${p('Questions? Reply to this email.', SMALL)}
  `
  return { subject, html: layout(preview, body, reasonFor(kind)) }
}

/** Each arrival and departure with its pickup time, bus group and meeting point, from the transport team. */
export function buildPickupEmail({ fullName, countryTerritory, trips, url, kind = 'country' }) {
  const subject = `Your airport pickup and drop-off — IOL 2027`
  const country = kind === 'country'
  const preview = `${country ? '' : 'Your '}${country ? 'Pickup' : 'pickup'} and drop-off times${country ? ` for ${countryTerritory}` : ''}.`
  const rows = trips.map((t) => `
    <tr><td style="padding:10px 0;border-top:1px solid ${C.line};font-size:15px;line-height:1.5;color:${C.ink}">
      <strong>${t.direction === 'arrival' ? 'Arrival' : 'Departure'} · ${esc(t.date)}${t.flight ? ` · ${esc(t.flight)}` : ''}</strong><br>
      ${t.pickupTime ? `${t.direction === 'arrival' ? 'Pickup' : 'Bus leaves the hotel'} at ${esc(t.pickupTime)}` : 'Time to follow'}${t.group ? ` · bus ${esc(t.group)}` : ''}${t.meeting ? ` · ${esc(t.meeting)}` : ''}<br>
      <span style="color:${C.muted}">${esc(t.people)}</span>
    </td></tr>`).join('')
  const body = `
    ${h1('Your airport pickup and drop-off')}
    ${p(`Hi ${esc(fullName || 'there')},`)}
    ${p(`Here are the transfers the transport team has planned for ${country ? `<strong style="color:${C.ink}">${esc(countryTerritory)}</strong>. Please pass them on to everyone travelling` : 'you'}.`)}
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 18px">${rows}</table>
    ${notice('If a flight changes, update it in the portal before the travel deadline, or reply to this email.')}
    ${button('See your travel', url)}
  `
  return { subject, html: layout(preview, body, reasonFor(kind)) }
}

// ── delivery ──────────────────────────────────────────────────────────────────

/** Which service sends email right now. Gmail wins when both are configured. */
export function emailProvider() {
  if (process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD) return 'gmail'
  if (process.env.RESEND_API_KEY && process.env.EMAIL_FROM) return 'resend'
  return null
}

// Addresses that can never receive mail: the domains RFC 2606 reserves for testing, and the website's own
// iol2027.web.app / iol2027-dev.web.app, which have no mailboxes. The organising team's shared accounts, which sign in
// with a username, have an address ending in .invalid. Sending to them would only bounce back into the organisers' inbox, so they are recorded and skipped.
const isTestAddress = (address) => /\.(test|example|invalid|localhost)$|@iol2027(-dev)?\.web\.app$/i.test(address.trim())

let gmailTransport
function gmail() {
  gmailTransport ??= nodemailer.createTransport({
    host: 'smtp.gmail.com', port: 465, secure: true,
    // Google shows app passwords in groups of four; the spaces are not part of it.
    auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD.replace(/\s+/g, '') },
    connectionTimeout: 15_000, greetingTimeout: 10_000, socketTimeout: 20_000,
  })
  return gmailTransport
}

/** The plain-text part of an email, from its HTML: spam filters and text-only readers expect one (review of 27 Nov 2026). */
export function htmlToText(html) {
  return html
    .replace(/<head[\s\S]*?<\/head>/i, '')
    .replace(/<span style="display:none[^>]*>[\s\S]*?<\/span>/i, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<a [^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, (_, href, label) => `${label.replace(/<[^>]+>/g, '').trim()} (${href})`)
    .replace(/<li[^>]*>/gi, '\n- ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|h1|h2|h3|tr|ul|ol|table|div)>/gi, '\n\n')
    .replace(/<\/td>/gi, '  ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .split('\n').map((line) => line.replace(/[ \t]+/g, ' ').trim()).join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

async function sendWithGmail({ to, subject, html, attachments }) {
  const user = process.env.GMAIL_USER
  // Gmail only sends as the signed-in mailbox, so the From address is always that account.
  const from = process.env.EMAIL_FROM?.includes(user) ? process.env.EMAIL_FROM : `IOL 2027 Registration <${user}>`
  const replyTo = process.env.EMAIL_REPLY_TO && process.env.EMAIL_REPLY_TO !== user ? process.env.EMAIL_REPLY_TO : undefined
  const info = await gmail().sendMail({ from, to, subject, html, text: htmlToText(html), replyTo, attachments })
  return info.messageId
}

async function sendWithResend({ to, subject, html, attachments }) {
  const response = await fetch(RESEND_API, {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    // Replies go to the central mailbox (EMAIL_REPLY_TO), not the no-reply sending address.
    body: JSON.stringify({
      from: process.env.EMAIL_FROM, to: [to], subject, html, text: htmlToText(html), ...(process.env.EMAIL_REPLY_TO ? { reply_to: process.env.EMAIL_REPLY_TO } : {}),
      ...(attachments.length ? { attachments: attachments.map((file) => ({ filename: file.filename, content: file.content.toString('base64') })) } : {}),
    }),
  })
  const payload = await response.json()
  if (!response.ok) throw new Error(payload.message || 'Resend rejected the request.')
  return payload.id
}

// After a failed send, an email kept for retrying is tried again after these waits (about a day and a half in all),
// then given up: the email log shows it as Failed, with Try again.
const RETRY_AFTER_MINUTES = [15, 60, 180, 480, 1440]
const MAX_ATTEMPTS = RETRY_AFTER_MINUTES.length + 1
// How long a send may take before the scheduled job assumes the server stopped mid-send and tries again.
const SENDING_LEASE = "interval '15 minutes'"

/**
 * Records an email, without sending it. `db` may be a transaction client, so the email is recorded with the change
 * that caused it; send it after the commit with deliverEmail().
 *
 * @param {object} opts
 * @param {string}  opts.to           - recipient email address
 * @param {string}  opts.subject
 * @param {string}  opts.html
 * @param {string}  opts.purpose      - stored in email_deliveries
 * @param {{ filename: string, content: Buffer, contentType?: string, cid?: string }[]} [opts.attachments]
 *   files to attach; one with a cid can be shown in the body as <img src="cid:...">
 * @param {boolean} [opts.retry]      - keep the message so a failed send is tried again later
 * @param {string}  [opts.accountId]
 * @param {string}  [opts.delegationId]
 * @returns the email_deliveries row: status 'sending' when it is ready to send, otherwise 'queued' (no email
 *   service configured) or 'skipped' (a test address).
 */
export async function queueEmail(db, { to, subject, html, purpose, attachments = [], retry = false, accountId = null, delegationId = null }) {
  const provider = emailProvider()
  const status = !provider ? 'queued' : isTestAddress(to) ? 'skipped' : 'sending'
  const message = status === 'sending' && retry
    ? { html, attachments: attachments.map(({ content, ...file }) => ({ ...file, content: content.toString('base64') })) }
    : null
  return (await db.query(
    `INSERT INTO email_deliveries (account_id, delegation_id, recipient_email, purpose, subject, provider, status, error_message, message, next_attempt_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, CASE WHEN $9::jsonb IS NULL THEN NULL ELSE now() + ${SENDING_LEASE} END)
     RETURNING *`,
    [accountId, delegationId, to, purpose, subject, provider ?? 'none', status, status === 'skipped' ? 'Test address: not sent.' : null, message],
  )).rows[0]
}

/**
 * Sends a recorded email ('sending'), from `content` or from the message kept for retrying. Resolves with the updated
 * row: 'sent', or 'retrying' when it failed and will be tried again. Throws when it failed and will not be.
 */
export async function deliverEmail(pool, delivery, content = null) {
  const kept = delivery.message && { html: delivery.message.html, attachments: delivery.message.attachments.map((file) => ({ ...file, content: Buffer.from(file.content, 'base64') })) }
  const { html, attachments = [] } = content ?? kept
  const attempts = delivery.attempts + 1
  try {
    const send = emailProvider() === 'gmail' ? sendWithGmail : emailProvider() === 'resend' ? sendWithResend : null
    if (!send) throw new Error('Email is switched off on this server.')
    const messageId = await send({ to: delivery.recipient_email, subject: delivery.subject, html, attachments })
    return (await pool.query(
      `UPDATE email_deliveries SET status = 'sent', provider_message_id = $1, sent_at = now(), attempts = $2, error_message = NULL,
         message = NULL, next_attempt_at = NULL WHERE id = $3 RETURNING *`,
      [messageId, attempts, delivery.id],
    )).rows[0]
  } catch (error) {
    const again = Boolean(delivery.message) && attempts < MAX_ATTEMPTS
    const row = (await pool.query(
      `UPDATE email_deliveries SET status = $1, attempts = $2, error_message = $3,
         next_attempt_at = CASE WHEN $4::int IS NULL THEN NULL ELSE now() + make_interval(mins => $4::int) END WHERE id = $5 RETURNING *`,
      [again ? 'retrying' : 'failed', attempts, error.message, again ? RETRY_AFTER_MINUTES[attempts - 1] : null, delivery.id],
    )).rows[0]
    if (!again) throw error
    return row
  }
}

/**
 * Sends one email and records it (see queueEmail for the options). Resolves with `configured` true only when the email
 * really went out. With `retry`, a failed send resolves too (it is tried again later); otherwise it throws.
 */
export async function sendEmail({ pool, ...email }) {
  const delivery = await queueEmail(pool, email)
  if (delivery.status !== 'sending') return { delivery, configured: false }
  const sent = await deliverEmail(pool, delivery, { html: email.html, attachments: email.attachments })
  return { delivery: sent, configured: sent.status === 'sent' }
}

/** Takes a kept email for one more attempt now, unless another attempt has it. Null if it cannot be sent again. */
async function claim(pool, id, { due }) {
  return (await pool.query(
    `UPDATE email_deliveries SET status = 'sending', next_attempt_at = now() + ${SENDING_LEASE}
     WHERE id = $1 AND message IS NOT NULL AND (${due ? `status IN ('retrying', 'sending') AND next_attempt_at <= now()` : `status IN ('retrying', 'failed')`})
     RETURNING *`,
    [id],
  )).rows[0] ?? null
}

/** Try again (the email log's button): one more attempt now. Throws the error if it fails and will not be retried. */
export async function retryEmail(pool, id) {
  const delivery = await claim(pool, id, { due: false })
  return delivery && deliverEmail(pool, delivery)
}

/** The scheduled job's part: kept emails whose next attempt is due, oldest first. */
export async function retryDueEmails(pool, { limit = 25 } = {}) {
  const due = (await pool.query(
    `SELECT id FROM email_deliveries WHERE message IS NOT NULL AND status IN ('retrying', 'sending') AND next_attempt_at <= now()
     ORDER BY created_at LIMIT $1`,
    [limit],
  )).rows
  let sent = 0
  for (const { id } of due) {
    const delivery = await claim(pool, id, { due: true })
    if (!delivery) continue
    const row = await deliverEmail(pool, delivery).catch((error) => { console.error(`email ${id} failed again`, error.message); return null })
    if (row?.status === 'sent') sent++
  }
  return { due: due.length, sent }
}
