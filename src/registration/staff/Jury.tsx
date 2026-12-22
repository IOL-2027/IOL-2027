// The jury, for the Jury coordinator (meeting of 22 Dec 2026): each jury member who has signed up and the observer they
// bring, how to reach them, when they arrive and leave, and how far their registration is. No passports, health or payments.
import { Download } from 'lucide-react'
import { Note, Panel, Problem, TableWrap, day, human, useLoad } from './common'

type Trip = { date: string | null; time: string | null; flight: string | null; airport: string | null; transport: string | null } | null
type Person = { id: string; name: string | null; officialName: string | null; email: string | null; phone: string | null; arrival: Trip; departure: Trip }
type JuryMember = Person & { registrationStatus: string; submittedAt: string | null; observersChosen: number; observers: Person[] }

function TripCell({ trip }: { trip: Trip }) {
  if (!trip?.date) return <span className="reg-muted">Not entered yet</span>
  const how = [trip.flight, trip.airport].filter(Boolean).join(', ') || (trip.transport === 'own' ? 'Own way' : '')
  return <>{day(trip.date)}{trip.time && `, ${trip.time}`}{how && <small>{how}</small>}</>
}

export default function Jury() {
  const { data, error } = useLoad<{ jury: JuryMember[] }>('/api/admin/jury')
  const jury = data?.jury ?? []
  return (
    <Panel id="jury" title="Jury" intro="Every jury member who has signed up and the observer each is bringing, with their contact details and travel.">
      {data && <ul className="reg-stage-legend">
        <li>Jury members signed up <strong>{jury.length}</strong></li>
        <li>Submitted <strong>{jury.filter((j) => j.registrationStatus === 'submitted').length}</strong></li>
        <li>Observers <strong>{jury.reduce((n, j) => n + Math.max(j.observersChosen, j.observers.length), 0)}</strong></li>
      </ul>}
      <Problem message={error} />
      {data && (jury.length === 0 ? <Note>No jury member has signed up yet.</Note> : (
        <TableWrap label="Jury">
          <thead><tr><th scope="col">Name</th><th scope="col">Contact</th><th scope="col">Arrival</th><th scope="col">Departure</th><th scope="col">Registration</th></tr></thead>
          <tbody>{jury.flatMap((j) => {
            // An observer chosen in Name and room but not named yet still has a row.
            const waiting = Array.from({ length: Math.max(0, j.observersChosen - j.observers.length) }, (_, i): Person => ({ id: `${j.id}-${i}`, name: null, officialName: null, email: null, phone: null, arrival: null, departure: null }))
            const people: Person[] = [j, ...j.observers, ...waiting]
            return people.map((p, i) => (
              <tr key={p.id}>
                <th scope="row">{p.name ?? <span className="reg-muted">Name not entered yet</span>}
                  <small>{i === 0 ? 'Jury member' : `Observer${j.name ? `, with ${j.name}` : ''}`}</small>
                  {p.officialName && p.officialName !== p.name && <small>Official name: {p.officialName}</small>}</th>
                <td className="reg-contact">{p.phone ? <a href={`https://wa.me/${p.phone.replace(/\D/g, '')}`} target="_blank" rel="noreferrer">{p.phone}</a> : <span className="reg-muted">No phone yet</span>}
                  {p.email && <small><a href={`mailto:${p.email}`}>{p.email}</a></small>}</td>
                <td><TripCell trip={p.arrival} /></td>
                <td><TripCell trip={p.departure} /></td>
                {i === 0 && <td rowSpan={people.length}>{human(j.registrationStatus)}{j.submittedAt && <small>{day(j.submittedAt)}</small>}</td>}
              </tr>
            ))
          })}</tbody>
        </TableWrap>
      ))}
      <div className="reg-staff-downloads">
        <a className="reg-btn reg-btn-secondary" href="/api/admin/exports/jury" download><Download size={16} aria-hidden="true" />Download the jury list (CSV)</a>
      </div>
    </Panel>
  )
}
