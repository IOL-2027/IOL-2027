// The jury (meeting of 22 Dec 2026) and the volunteers (1 Jan 2027) who have signed up: how to reach them, when they
// arrive and leave, how far their registration is, and their photo, to download or to put on the website's Jury or
// Volunteers page (PeoplePages.tsx). A jury member's observer is with them. No passports, health or payments.
import { ArrowRight, Download, Globe2, Pencil } from 'lucide-react'
import type { PeoplePageId } from '../../peoplePages'
import { PersonPhoto, registeredPhoto, type PagePerson } from './PeoplePages'
import { Note, Panel, Problem, TableWrap, day, human, useLoad } from './common'

type Trip = { date: string | null; time: string | null; flight: string | null; airport: string | null; transport: string | null } | null
type Person = { id: string; name: string | null; officialName: string | null; email: string | null; phone: string | null; livesInThailand?: boolean; arrival: Trip; departure: Trip }
type Registration = Person & {
  registrationStatus: string; submittedAt: string | null; observersChosen: number; observers: Person[]
  /** Their own record, once they have started it; consent is null until they answer. website: on the page already. */
  memberId: string | null; hasPhoto: boolean; consent: boolean | null; website: { id: string; shown: boolean } | null
}
/** photos: how many are in each part of the ZIP download. */
type Answer = { jury?: Registration[]; volunteers?: Registration[]; photos: number[] }

const lists = {
  jury: {
    page: 'jury' as PeoplePageId, title: 'Jury', one: 'Jury member', many: 'Jury members', address: '/api/admin/jury',
    intro: 'Every jury member who has signed up and the observer each is bringing, with their contact details, travel and photo. Once someone has a photo and has consented, you can add them to the website’s Jury page.',
    nobody: 'No jury member has signed up yet.',
  },
  volunteers: {
    page: 'volunteers' as PeoplePageId, title: 'Volunteers', one: 'Volunteer', many: 'Volunteers', address: '/api/admin/volunteers',
    intro: 'Every volunteer who has signed up with their invitation code, with their contact details, travel and photo. Once someone has a photo and has consented, you can add them to the website’s Volunteers page. The forms sent in on the website are under Volunteer applications.',
    nobody: 'No volunteer has signed up yet.',
  },
}

/** An email address that breaks after its @ when the column is narrow, not in the middle of a word. */
function EmailLink({ email }: { email: string }) {
  const at = email.indexOf('@') + 1
  return <a href={`mailto:${email}`}>{email.slice(0, at)}<wbr />{email.slice(at)}</a>
}

/** Without the year, which is always the Olympiad's, and with the airport's code ("Suvarnabhumi Airport (BKK)") rather
 *  than its name: so the whole table fits on a small laptop, its buttons too. */
function TripCell({ trip, none }: { trip: Trip; none: string }) {
  if (!trip?.date) return <span className="reg-muted">{none}</span>
  const airport = trip.airport?.match(/\(([A-Z]{3})\)/)?.[1] ?? trip.airport
  const how = [trip.flight, airport].filter(Boolean).join(', ') || (trip.transport === 'own' ? 'Own way' : '')
  return <>{day(trip.date).replace(/ \d{4}$/, '')}{trip.time && `, ${trip.time}`}{how && <small>{how}</small>}</>
}

/** Where someone's photo is on its way to the website, with what can be done now. */
function PhotoCell({ person, page, onWebsite }: { person: Registration; page: PeoplePageId; onWebsite: (person: PagePerson) => void }) {
  const { memberId, hasPhoto, consent, website } = person
  const name = person.name ?? 'this person'
  const status = website?.shown ? <span className="reg-chip is-ok">On the website</span>
    : website ? <span className="reg-chip is-attention">Added, not shown</span>
      : !hasPhoto ? <span className="reg-muted">No photo yet</span>
        : consent === null ? <span className="reg-muted">Consent form not answered yet</span>
          : consent === false ? <span className="reg-muted">Did not consent: not for the website</span> : null
  return (
    <div className="reg-photo-cell">
      {status}
      {website && <button type="button" className="reg-btn reg-btn-secondary reg-btn-small" onClick={() => onWebsite({ personId: website.id })} aria-label={`Change: ${name} on the website`}><Pencil size={15} aria-hidden="true" />Change</button>}
      {!website && hasPhoto && consent && <button type="button" className="reg-btn reg-btn-secondary reg-btn-small" onClick={() => onWebsite({ memberId: memberId! })} aria-label={`Add to the website: ${name}`}><Globe2 size={15} aria-hidden="true" />Add to the website</button>}
      {hasPhoto && <a className="reg-btn-link" href={`${registeredPhoto(page, memberId!)}?download=1`} download aria-label={`Download photo: ${name}`}><Download size={15} aria-hidden="true" />Download photo</a>}
    </div>
  )
}

/** onOpen: for those who may open a registration and change it (not the jury coordinator). */
export default function SignedUp({ kind, onWebsite, onOpen }: { kind: 'jury' | 'volunteers'; onWebsite: (person: PagePerson) => void; onOpen?: (delegationId: string) => void }) {
  const { page, title, one, many, address, intro, nobody } = lists[kind]
  const { data, error } = useLoad<Answer>(address)
  const all = data?.[kind] ?? []
  const withObservers = kind === 'jury'
  return (
    <Panel id={kind} title={title} intro={intro}>
      {data && <ul className="reg-stage-legend">
        <li>{many} signed up <strong>{all.length}</strong></li>
        <li>Submitted <strong>{all.filter((p) => p.registrationStatus === 'submitted').length}</strong></li>
        {withObservers && <li>Observers <strong>{all.reduce((n, p) => n + Math.max(p.observersChosen, p.observers.length), 0)}</strong></li>}
        <li>Photos <strong>{all.filter((p) => p.hasPhoto).length}</strong></li>
        <li>On the website <strong>{all.filter((p) => p.website?.shown).length}</strong></li>
      </ul>}
      <Problem message={error} />
      {data && (all.length === 0 ? <Note>{nobody}</Note> : (
        <TableWrap label={title}>
          <thead><tr><th scope="col">Name</th><th scope="col">Contact</th><th scope="col">Arrival</th><th scope="col">Departure</th><th scope="col">Registration</th><th scope="col">Photo and website</th></tr></thead>
          <tbody>{all.flatMap((member) => {
            // An observer chosen but not named yet still has a row.
            const waiting = Array.from({ length: Math.max(0, member.observersChosen - member.observers.length) }, (_, i): Person => ({ id: `${member.id}-${i}`, name: null, officialName: null, email: null, phone: null, arrival: null, departure: null }))
            const people: Person[] = [member, ...member.observers, ...waiting]
            // As on the Statistics page: someone who lives in Thailand comes on their own (1 Jan 2027), and so does a
            // volunteer who submitted without any trip before that was asked.
            const noTrip = (p: Person) => (p.livesInThailand ? 'Lives in Thailand' : kind === 'volunteers' && member.registrationStatus !== 'draft' && !member.arrival && !member.departure ? 'Not needed' : 'Not entered yet')
            return people.map((p, i) => (
              <tr key={p.id}>
                <th scope="row"><div className={i === 0 ? 'reg-person-name' : undefined}>
                  {i === 0 && <PersonPhoto src={member.hasPhoto ? registeredPhoto(page, member.memberId!) : null} name={p.name ?? ''} />}
                  <div>{p.name ?? <span className="reg-muted">Name not entered yet</span>}
                    <small>{i === 0 ? one : `Observer${member.name ? `, with ${member.name}` : ''}`}</small>
                    {p.officialName && p.officialName !== p.name && <small>Official name: {p.officialName}</small>}</div>
                </div></th>
                <td className="reg-contact">{p.phone ? <a href={`https://wa.me/${p.phone.replace(/\D/g, '')}`} target="_blank" rel="noreferrer">{p.phone}</a> : <span className="reg-muted">No phone yet</span>}
                  {p.email && <small><EmailLink email={p.email} /></small>}</td>
                {/* One answer for both ways is said once. */}
                {!p.arrival && !p.departure && noTrip(p) !== 'Not entered yet'
                  ? <td colSpan={2}><TripCell trip={null} none={noTrip(p)} /></td>
                  : <><td><TripCell trip={p.arrival} none={noTrip(p)} /></td><td><TripCell trip={p.departure} none={noTrip(p)} /></td></>}
                {i === 0 && <td rowSpan={people.length}>{human(member.registrationStatus)}{member.submittedAt && <small>{day(member.submittedAt)}</small>}
                  {onOpen && <button type="button" className="reg-btn-link" onClick={() => onOpen(member.id)}>Open<span className="reg-visually-hidden"> the registration of {member.name ?? member.email}</span> <ArrowRight size={16} aria-hidden="true" /></button>}</td>}
                {i === 0 && <td rowSpan={people.length}><PhotoCell person={member} page={page} onWebsite={onWebsite} /></td>}
              </tr>
            ))
          })}</tbody>
        </TableWrap>
      ))}
      <div className="reg-staff-downloads">
        {data?.photos.map((count, i) => (
          <a key={i} className="reg-btn reg-btn-secondary" href={`/api/content/people/${page}/photos.zip?part=${i + 1}`} download><Download size={16} aria-hidden="true" />
            {data.photos.length > 1 ? `Download photos, part ${i + 1} of ${data.photos.length} (ZIP)` : `Download ${count === 1 ? 'the photo' : `all ${count} photos`} (ZIP)`}</a>
        ))}
        {withObservers && <a className="reg-btn reg-btn-secondary" href="/api/admin/exports/jury" download><Download size={16} aria-hidden="true" />Download the jury list (CSV)</a>}
      </div>
    </Panel>
  )
}
