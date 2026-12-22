// The jury, for the Jury coordinator (meeting of 22 Dec 2026): each jury member who has signed up, how far their
// registration is, and the observer they bring. Nothing else about them.
import { Download } from 'lucide-react'
import { Note, Panel, Problem, TableWrap, day, human, useLoad } from './common'

type JuryMember = {
  id: string; name: string | null; officialName: string | null; registrationStatus: string; submittedAt: string | null
  observersChosen: number; observers: { id: string; name: string }[]
}

export default function Jury() {
  const { data, error } = useLoad<{ jury: JuryMember[] }>('/api/admin/jury')
  const jury = data?.jury ?? []
  return (
    <Panel id="jury" title="Jury" intro="Every jury member who has signed up, and the observer each is bringing.">
      {data && <ul className="reg-stage-legend">
        <li>Jury members signed up <strong>{jury.length}</strong></li>
        <li>Submitted <strong>{jury.filter((j) => j.registrationStatus === 'submitted').length}</strong></li>
        <li>Observers <strong>{jury.reduce((n, j) => n + Math.max(j.observersChosen, j.observers.length), 0)}</strong></li>
      </ul>}
      <Problem message={error} />
      {data && (jury.length === 0 ? <Note>No jury member has signed up yet.</Note> : (
        <TableWrap label="Jury">
          <thead><tr><th scope="col">Jury member</th><th scope="col">Registration</th><th scope="col">Observer</th></tr></thead>
          <tbody>{jury.map((j) => (
            <tr key={j.id}>
              <th scope="row">{j.name ?? <span className="reg-muted">Name not entered yet</span>}{j.officialName && j.officialName !== j.name && <small>Official name: {j.officialName}</small>}</th>
              <td>{human(j.registrationStatus)}{j.submittedAt && <small>{day(j.submittedAt)}</small>}</td>
              <td>{j.observers.length ? j.observers.map((o) => o.name).join(', ') : <span className="reg-muted">{j.observersChosen ? 'Name not entered yet' : 'None'}</span>}</td>
            </tr>
          ))}</tbody>
        </TableWrap>
      ))}
      <div className="reg-staff-downloads">
        <a className="reg-btn reg-btn-secondary" href="/api/admin/exports/jury" download><Download size={16} aria-hidden="true" />Download the jury list (CSV)</a>
      </div>
    </Panel>
  )
}
