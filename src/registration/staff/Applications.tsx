// People who applied to volunteer with the form on the website (meeting of 24 Dec 2026). The list, and a download of
// every application and CV for the people who choose. Whoever is chosen is then given the volunteer code (Invitation codes).
import { useState } from 'react'
import { Download, Trash2 } from 'lucide-react'
import { api } from '../api'
import { Done, FilterField, Note, Panel, Problem, TableWrap, day, errorText, useLoad } from './common'

type Application = {
  id: string; number: number; fullName: string; email: string; phone: string; country: string; ageOnArrival: number
  organisation: string | null; languages: string; days: string; about: string | null; cvFilename: string; cvSize: number; createdAt: string
}
type Loaded = { applications: Application[]; downloads: { from: number; to: number; count: number }[] }

export default function Applications() {
  const { data, error, reload } = useLoad<Loaded>('/api/admin/volunteer-applications')
  const [search, setSearch] = useState('')
  const [done, setDone] = useState('')
  const [actionError, setActionError] = useState('')
  const applications = data?.applications ?? []
  const downloads = data?.downloads ?? []
  const term = search.trim().toLowerCase()
  const rows = applications.filter((a) => !term || `${a.fullName} ${a.email} ${a.country} ${a.organisation ?? ''} ${a.languages}`.toLowerCase().includes(term))

  const remove = async (a: Application) => {
    if (!window.confirm(`Remove the application of ${a.fullName}, with their CV? This cannot be undone.`)) return
    setActionError(''); setDone('')
    try {
      await api(`/api/admin/volunteer-applications/${a.id}`, { method: 'DELETE' })
      setDone(`The application of ${a.fullName} was removed.`)
      reload()
    } catch (e) { setActionError(errorText(e)) }
  }

  return (
    <Panel id="applications" title="Volunteer applications" intro="Everyone who applied with the form on the website’s Volunteers page. Give the volunteer code, under Invitation codes, to the people who are chosen: applying does not create an account.">
      {downloads.length > 0 && <>
        <div className="reg-staff-form-actions">
          {downloads.map((part, i) => <a key={part.from} className="reg-btn reg-btn-secondary" href={`/api/admin/volunteer-applications/download.zip?part=${i + 1}`} download><Download size={16} aria-hidden="true" />{downloads.length === 1 ? `Download all applications (${part.count})` : `Download part ${i + 1}: numbers ${part.from} to ${part.to}`}</a>)}
        </div>
        <p className="reg-hint">A ZIP file for the people who choose: a list of everyone that opens in Excel, and a folder for each person with their answers and CV as PDFs.</p>
      </>}
      {applications.length > 0 && <div className="reg-filter-bar">
        <FilterField id="application-search" label="Search">
          <input id="application-search" className="reg-control reg-control-compact" type="search" placeholder="Name, country or language" value={search} onChange={(e) => setSearch(e.target.value)} />
        </FilterField>
      </div>}
      <Problem message={error || actionError} />
      <Done message={done} />
      {data && (rows.length === 0 ? <Note>{applications.length ? 'No applications match.' : 'Nobody has applied yet.'}</Note> : (
        <TableWrap label="Volunteer applications">
          <thead><tr><th scope="col">Name</th><th scope="col">Contact</th><th scope="col">Country</th><th scope="col">Can help</th><th scope="col">About</th><th scope="col">Sent</th></tr></thead>
          <tbody>{rows.map((a) => (
            <tr key={a.id}>
              <th scope="row">{a.fullName}<small>Number {a.number} · {a.ageOnArrival} years old on 21 July 2027{a.organisation && ` · ${a.organisation}`}</small></th>
              <td className="reg-contact"><a href={`mailto:${a.email}`}>{a.email}</a><small>{a.phone}</small></td>
              <td>{a.country}</td>
              <td>{a.days}<small>{a.languages}</small></td>
              <td>{a.about ? <details className="reg-about"><summary>Read</summary><p>{a.about}</p></details> : <span className="reg-muted">Left blank</span>}</td>
              <td>{day(a.createdAt)}
                <div className="reg-row-actions">
                  <a className="reg-btn-link" href={`/api/admin/volunteer-applications/${a.id}/cv`} download><Download size={15} aria-hidden="true" />CV<span className="reg-visually-hidden"> of {a.fullName}</span></a>
                  <button type="button" className="reg-btn-link" onClick={() => void remove(a)}><Trash2 size={15} aria-hidden="true" />Remove<span className="reg-visually-hidden"> {a.fullName}</span></button>
                </div></td>
            </tr>
          ))}</tbody>
        </TableWrap>
      ))}
    </Panel>
  )
}
