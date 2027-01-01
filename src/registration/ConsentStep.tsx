// Consent forms (meeting of 24 Nov 2026). Each person signs a form about the photos, videos and personal data of IOL
// 2027: Form A at 20 or over on 21 July 2027, Form B, signed by a parent or guardian, under 20 (adults under Thai law are
// 20 or over; IOL Board, 21 Dec 2026). The forms come filled in
// with the name and country, by email once People is complete and here to download. The national representative
// uploads each signed form on that person's row, beside its download, so whose forms are missing shows at a glance
// (testers' feedback, 14 Dec 2026), or all of them in one file; then ticks for each person whether they consent. The
// organisers go by the ticks and keep the files as the record. Someone registering only themselves has one form and one
// answer, so they see those rather than a table of one row (1 Jan 2027).
import type { FormEvent } from 'react'
import { Check, CircleAlert, Download, FileText, Mail, Upload } from 'lucide-react'
import type { DelegationData, Member } from './api'
import { adultRoles, isOwnLeader, isSelf, roleToLabel, tellApart } from './live'
import { mail } from './portalData'
import { Alert, Card, EmailName, Handoff } from './ui'

/** Ages count on the first day of the Olympiad, as on the server (server/consent-pdf.js). */
const AGE_DAY = '2027-07-21'
export function consentForm(member: Member): 'adult' | 'under20' | null {
  if (!member.dateOfBirth) return null
  // Adults by their role, as on the server: always Form A, whatever date was typed (IOL Board, 26 Dec 2026).
  if (adultRoles[member.role]) return 'adult'
  const [by, bm, bd] = member.dateOfBirth.slice(0, 10).split('-').map(Number)
  const [y, m, d] = AGE_DAY.split('-').map(Number)
  return y - by - (m < bm || (m === bm && d < bd) ? 1 : 0) >= 20 ? 'adult' : 'under20'
}

/** Whether a parent or guardian may have to sign: in a country's delegation, or when someone's form is Form B. */
export const guardianSigns = (data: DelegationData) => data.delegation.kind === 'country' || data.members.some((m) => consentForm(m) === 'under20')

export const consentFiles = (data: DelegationData) => data.attachments.filter((a) => a.kind === 'consent_form').sort((a, b) => a.createdAt.localeCompare(b.createdAt))
export const consentUnanswered = (data: DelegationData) => data.members.filter((m) => m.photoConsent === null || m.photoConsent === undefined)
export const consentDone = (data: DelegationData) => data.members.length > 0 && !consentUnanswered(data).length && consentFiles(data).length > 0

const ACCEPT = '.pdf,.jpg,.jpeg,.png,.webp,.heic,.heif,application/pdf,image/jpeg,image/png,image/webp,image/heic,image/heif'
const dayOf = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })
const memberOrder = (m: Member) => (m.role === 'team_leader' ? 0 : m.role === 'contestant' ? 1 : 2)

type Props = {
  data: DelegationData
  busy: boolean
  country: boolean
  error: React.ReactNode
  onUpload: (files: File[], memberId?: string) => void
  onRemove: (id: string) => void
  onEmail: () => void
  onSave: (answers: { memberId: string; consents: boolean | null }[]) => void
}

export function ConsentStep({ data, busy, country, error, onUpload, onRemove, onEmail, onSave }: Props) {
  const d = data.delegation
  const people = [...data.members].sort((a, b) => memberOrder(a) - memberOrder(b))
  const files = consentFiles(data)
  // Files uploaded on a person's row, and files holding several people's forms.
  const fileOf = (m: Member) => files.find((f) => f.memberId === m.id)
  const combined = files.filter((f) => !f.memberId || !people.some((m) => m.id === f.memberId))
  const withForm = people.filter((m) => fileOf(m)).length
  const guardian = guardianSigns(data)
  // Only one person, the one registering: the form and the answer are in the first person.
  const self = !country && people.length === 1
  // The row of the person registering: a representative who leads a team, a jury member or a volunteer.
  const isMe = (m: Member) => isOwnLeader(m, data) || isSelf(m.role)
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    onSave(people.map((m) => {
      const v = form.get(`consent-${m.id}`)
      return { memberId: m.id, consents: v === 'yes' ? true : v === 'no' ? false : null }
    }))
  }
  const formName = (m: Member) => {
    const f = consentForm(m)
    return f === 'adult' ? (isMe(m) ? 'Form A: you sign it yourself' : 'Form A: signs it themselves') : f === 'under20' ? 'Form B: a parent or guardian signs' : `Date of birth needed in ${country ? 'People' : 'Your details'}`
  }
  const me = self ? people[0] : undefined
  const myFile = files[0]

  return (
    <form onSubmit={submit} noValidate data-dirty-key="consent">
      <div className="reg-cards">
        {!self && !files.length && (
          <Handoff id="consent-handoff" title="Consent for personal data and photos / video recordings"
            who={`Each person signs their own form${guardian ? '; for anyone under 20 on 21 July 2027, a parent or guardian signs' : ''}.`}
            when={`Collecting the signatures can take a week or two${guardian ? ', especially where parents sign' : ''}.`}
            know={<>When the signed forms are back with you: upload each one on that person’s row in part 1, then tick each person’s answer in part 2. Both parts are needed to submit.</>}
            meanwhile={<>The forms are in your inbox too, in <EmailName subject={mail.consentForms} />. Everything here is saved, so you can sign out and come back with the signed forms.</>} />
        )}
        <Card id="consent-forms" number={1} done={self ? files.length > 0 : people.length > 0 && (withForm === people.length || combined.length > 0)} title={self ? 'Your form: download, sign, upload' : 'Each person’s form: download, sign, upload'}
          intro={self
            ? 'The form covers the photos, videos and personal data of IOL 2027. Your name is already filled in: type the rest in on a computer or tablet, or print it, sign it and take a photo. Then upload it here.'
            : `Each form covers the photos, videos and personal data of IOL 2027, with the person’s name and country already filled in.${guardian ? ' Anyone under 20 on 21 July 2027 needs a parent or guardian to sign.' : ''} The forms can be typed in on a computer or tablet, or printed, signed and photographed. Upload each signed form on the same row, so you can see whose are still missing.`}>
          <p className="reg-consent-status">
            <Mail size={18} aria-hidden="true" />
            <span>{d.consentFormsEmailedAt
              ? <>We emailed {self ? 'your form' : 'the forms'} to {d.teamLeaderEmail} on {dayOf(d.consentFormsEmailedAt)}. Not there? Check your spam folder, or download {self ? 'it' : 'them'} below.</>
              : <>We email {self ? 'your form' : 'everyone’s forms'} to {d.teamLeaderEmail} once {self ? 'your details are' : 'everyone’s details are'} complete in {self ? 'Your details' : 'People'}. You can download {self ? 'it' : 'them'} here meanwhile.</>}</span>
            <button type="button" className="reg-btn-link" disabled={busy} onClick={onEmail}>{d.consentFormsEmailedAt ? 'Email again' : 'Email now'}</button>
          </p>
          {me && (
            <div className="reg-consent-own">
              {consentForm(me)
                ? <p><a className="reg-btn reg-btn-secondary" href={`/api/registration/members/${me.id}/consent-form`} download><Download size={18} aria-hidden="true" />Download your form</a><small>{formName(me)}</small></p>
                : <p className="reg-aside reg-aside-warn"><CircleAlert size={18} aria-hidden="true" /><span>Your form is ready once your date of birth is in Your details.</span></p>}
              {files.length > 0 && (
                <ul className="reg-files" aria-label="Your signed form">
                  {files.map((file) => (
                    <li key={file.id}>
                      <FileText size={20} aria-hidden="true" />
                      <span><strong>{file.originalFilename}</strong>Uploaded {dayOf(file.createdAt)}</span>
                      <button type="button" className="reg-btn-link reg-btn-remove" disabled={busy} onClick={() => onRemove(file.id)}>Remove<span className="reg-visually-hidden"> {file.originalFilename}</span></button>
                    </li>
                  ))}
                </ul>
              )}
              <div className="reg-field reg-field-wide">
                <span className="reg-label-text" id="consent-own-label">{myFile ? 'Another page, or a new copy' : 'Your signed form'}</span>
                <p className="reg-hint" id="consent-own-hint">PDF, JPG, PNG, WEBP or HEIC, up to 10 MB.</p>
                <label className={`reg-dropzone${myFile ? ' is-filled' : ''}`}>
                  <input type="file" accept={ACCEPT} disabled={busy} aria-labelledby="consent-own-label" aria-describedby="consent-own-hint"
                    onChange={(e) => { const chosen = e.target.files?.[0]; if (chosen) onUpload([chosen], me.id); e.target.value = '' }} />
                  {myFile ? <><Check size={22} strokeWidth={2.6} aria-hidden="true" /><span><strong>{busy ? 'Uploading…' : 'Signed form uploaded'}</strong>Choose a file to add another.</span></>
                    : <><Upload size={22} aria-hidden="true" /><span><strong>{busy ? 'Uploading…' : 'Choose your signed form'}</strong><span className="reg-drag-hint">or drag it here</span></span></>}
                </label>
              </div>
            </div>
          )}
          {!self && <p className="reg-consent-count" role="status">Signed forms uploaded for {withForm} of {people.length} {people.length === 1 ? 'person' : 'people'}{combined.length ? `, and ${combined.length === 1 ? 'one file' : `${combined.length} files`} with several forms below` : ''}.</p>}
          {!self && <ul className="reg-consent-people">
            {people.map((m) => {
              const file = fileOf(m)
              return (
                <li key={m.id}>
                  <span><strong>{tellApart(m, data)}</strong><small>{roleToLabel[m.role]} · {formName(m)}</small></span>
                  <span className="reg-consent-get">{consentForm(m)
                    ? <a className="reg-btn-link" href={`/api/registration/members/${m.id}/consent-form`} download><Download size={16} aria-hidden="true" />Download<span className="reg-visually-hidden"> the form for {tellApart(m, data)}</span></a>
                    : <span className="reg-muted">Not ready</span>}</span>
                  <span className="reg-consent-signed">{file
                    ? <><span className="reg-consent-file"><Check size={15} strokeWidth={3} aria-hidden="true" /><span>Signed form uploaded<small>{file.originalFilename}</small></span></span>
                      <button type="button" className="reg-btn-link reg-btn-remove" disabled={busy} onClick={() => onRemove(file.id)}>Remove<span className="reg-visually-hidden"> the signed form for {tellApart(m, data)}</span></button></>
                    : <label className={`reg-btn-link reg-consent-upload${busy ? ' is-busy' : ''}`}>
                      <input type="file" className="reg-visually-hidden" accept={ACCEPT} disabled={busy}
                        onChange={(e) => { const chosen = e.target.files?.[0]; if (chosen) onUpload([chosen], m.id); e.target.value = '' }} />
                      <Upload size={16} aria-hidden="true" />Upload signed form<span className="reg-visually-hidden"> for {tellApart(m, data)}</span>
                    </label>}</span>
                </li>
              )
            })}
          </ul>}
          {!self && people.filter((m) => consentForm(m)).length > 1 && (
            <p className="reg-card-actions"><a className="reg-btn reg-btn-secondary reg-btn-small" href={`/api/registration/delegations/${d.id}/consent-forms.zip`} download><Download size={16} aria-hidden="true" />Download all forms (ZIP)</a></p>
          )}

          {!self && <>
          <h4 className="reg-card-subhead">Or all the forms in one file</h4>
          <p className="reg-hint">Scanned everyone’s forms together? Upload the PDF here instead of on each row. Photos of printed forms are fine too.</p>
          {combined.length > 0 && (
            <ul className="reg-files" aria-label="Files with several signed forms">
              {combined.map((file) => (
                <li key={file.id}>
                  <FileText size={20} aria-hidden="true" />
                  <span><strong>{file.originalFilename}</strong>Uploaded {dayOf(file.createdAt)}</span>
                  <button type="button" className="reg-btn-link reg-btn-remove" disabled={busy} onClick={() => onRemove(file.id)}>
                    Remove<span className="reg-visually-hidden"> {file.originalFilename}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="reg-field reg-field-wide">
            <span className="reg-label-text" id="consent-files-label">{combined.length ? 'Add more files' : 'Files with several forms'}</span>
            <p className="reg-hint" id="consent-files-hint">You can choose several files at once: PDF, JPG, PNG, WEBP or HEIC, up to 10 MB each.</p>
            <label className="reg-dropzone">
              <input type="file" multiple accept={ACCEPT} disabled={busy}
                aria-labelledby="consent-files-label" aria-describedby="consent-files-hint"
                onChange={(e) => { const chosen = [...(e.target.files ?? [])]; if (chosen.length) onUpload(chosen); e.target.value = '' }} />
              <Upload size={22} aria-hidden="true" /><span><strong>{busy ? 'Uploading…' : combined.length ? 'Choose more files' : 'Choose files'}</strong><span className="reg-drag-hint">or drag them here</span></span>
            </label>
          </div>
          </>}
        </Card>

        <Card id="consent-answers" number={2} done={!consentUnanswered(data).length && people.length > 0} title="Consent to photography and video recording">
          {/* Part 3 of the consent form, in the professor's wording (30 Nov 2026). */}
          <div className="reg-card-lead reg-consent-text">
            <p>Photographs and video recordings taken during IOL 2027 may be used for event documentation, communication, and promotional purposes, including publication on the official IOL 2027 website, social media channels, and event-related materials.</p>
            <p><strong>{self ? 'Do you consent to the use and publication of photographs and video recordings in which you appear for the purposes stated above?'
              : 'Does each person consent to the use and publication of photographs and video recordings in which they appear for the purposes stated above?'}</strong></p>
            {!self && (
              <ul>
                {guardian && <li>For anyone under 20, a parent or guardian gives consent: please ask them.</li>}
                <li>Anyone who does not consent can step out of group photos.</li>
              </ul>
            )}
            {/* What a "no" means at the event (meeting of 17 Dec 2026). */}
            <p>{self ? 'If you do not consent, you can step out of group photos, and your badge has' : 'Anyone who does not consent has'} a red strip along the bottom of {self ? 'it' : 'their badge'} (and along the top of the back), so our photographers know to leave {self ? 'you' : 'them'} out.</p>
          </div>
          {me ? (
            <div className="reg-radios is-two" role="radiogroup" aria-label="Your answer">
              {([['yes', 'I consent', true], ['no', 'I do not consent', false]] as const).map(([value, label, answer]) => (
                <label key={value} className="reg-check"><input type="radio" name={`consent-${me.id}`} value={value} defaultChecked={me.photoConsent === answer} /><span>{label}</span></label>
              ))}
            </div>
          ) : (
          <table className="reg-consent-table">
            <thead><tr><th scope="col">Participant</th><th scope="col">Consents</th><th scope="col">Does not consent</th></tr></thead>
            <tbody>
              {people.map((m) => (
                <tr key={m.id}>
                  <th scope="row">{tellApart(m, data)}{isMe(m) && ' (yourself)'}<small>{roleToLabel[m.role]}</small></th>
                  <td><label className="reg-consent-choice"><input type="radio" name={`consent-${m.id}`} value="yes" defaultChecked={m.photoConsent === true} /><span className="reg-visually-hidden">{tellApart(m, data)}: {isMe(m) ? 'I consent' : 'Consents'}</span></label></td>
                  <td><label className="reg-consent-choice"><input type="radio" name={`consent-${m.id}`} value="no" defaultChecked={m.photoConsent === false} /><span className="reg-visually-hidden">{tellApart(m, data)}: {isMe(m) ? 'I do not consent' : 'Does not consent'}</span></label></td>
                </tr>
              ))}
            </tbody>
          </table>
          )}
        </Card>
      </div>
      <div className="reg-panel-actions">
        <Alert>{error}</Alert>
        <button type="submit" className="reg-btn reg-btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save and continue'}</button>
      </div>
    </form>
  )
}
