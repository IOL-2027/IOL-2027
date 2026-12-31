// The Jury coordinator's page (IOL Board, 21 Dec 2026): which countries have registered, the contest languages each has
// chosen, and any accessibility requirements for the contests; and each team's Team Leader with their WhatsApp phone, to
// reach the team (the user, 22 Dec 2026). Nothing else about the people.
import { useMemo, useState } from 'react'
import { Download } from 'lucide-react'
import { FilterField, Note, Panel, Problem, TableWrap, day, human, paymentLabel, useLoad } from './common'

type Contestant = { id: string; displayName: string; examLanguage: string | null; accessNeeds: boolean | null; accessNotes: string | null }
type ContestTeam = { id: string; name: string; code: string; contestLanguage: string | null; teamLeader: { name: string; phone: string | null } | null; contestants: Contestant[] }
type ContestCountry = {
  id: string; countryTerritory: string; registrationStatus: string; paymentStatus: string; submittedAt: string | null
  teams: ContestTeam[]; unassigned: Contestant[]
}


function ContestantList({ people }: { people: Contestant[] }) {
  if (!people.length) return <span className="reg-muted">None entered yet</span>
  return (
    <ul className="reg-contest-people">
      {people.map((m) => (
        <li key={m.id}>
          <strong>{m.displayName}</strong> · {m.examLanguage ?? <span className="reg-muted">language not chosen</span>}
          {m.accessNeeds === true && <small className="reg-contest-access">Accessibility: {m.accessNotes || 'details not given yet'}</small>}
          {m.accessNeeds === null && <small>Accessibility: not answered yet</small>}
        </li>
      ))}
    </ul>
  )
}

export default function Contest() {
  const { data, error } = useLoad<{ countries: ContestCountry[] }>('/api/admin/contest')
  const [search, setSearch] = useState('')
  const [onlyAccess, setOnlyAccess] = useState(false)
  const countries = useMemo(() => data?.countries ?? [], [data])
  const everyone = countries.flatMap((c) => [...c.teams.flatMap((t) => t.contestants), ...c.unassigned])
  const withNeeds = everyone.filter((m) => m.accessNeeds === true).length
  const languages = new Set([...countries.flatMap((c) => c.teams.map((t) => t.contestLanguage)), ...everyone.map((m) => m.examLanguage)].filter(Boolean))
  const term = search.trim().toLowerCase()
  const needs = (c: ContestCountry) => [...c.teams.flatMap((t) => t.contestants), ...c.unassigned].some((m) => m.accessNeeds === true)
  const rows = countries.filter((c) => (!term || c.countryTerritory.toLowerCase().includes(term)) && (!onlyAccess || needs(c)))

  return (
    <Panel id="contest" title="Contest" intro="Every country that has signed up, the contest languages it has chosen, its contestants’ accessibility requirements for the individual and team contests, and each team’s Team Leader with their WhatsApp phone.">
      {data && <ul className="reg-stage-legend">
        <li>Countries signed up <strong>{countries.length}</strong></li>
        <li>Submitted <strong>{countries.filter((c) => c.registrationStatus === 'submitted').length}</strong></li>
        <li>Languages chosen <strong>{languages.size}</strong></li>
        <li>Contestants with accessibility requirements <strong>{withNeeds}</strong></li>
      </ul>}
      <div className="reg-filter-bar">
        <FilterField id="contest-search" label="Country">
          <input id="contest-search" className="reg-control reg-control-compact" type="search" value={search} onChange={(e) => setSearch(e.target.value)} />
        </FilterField>
        <label className="reg-check reg-filter-check"><input type="checkbox" checked={onlyAccess} onChange={(e) => setOnlyAccess(e.target.checked)} /><span>Only countries with accessibility requirements</span></label>
      </div>
      <Problem message={error} />
      {data && (rows.length === 0 ? <Note>{countries.length ? 'No countries match.' : 'No country has signed up yet.'}</Note> : (
        <TableWrap label="Contest">
          <thead><tr><th scope="col">Country</th><th scope="col">Registration</th><th scope="col">Team and team contest language</th><th scope="col">Team Leader and phone</th><th scope="col">Contestants and individual contest languages</th></tr></thead>
          <tbody>{rows.flatMap((c) => {
            const teams = c.teams.length ? c.teams : [null]
            return teams.map((t, i) => (
              <tr key={`${c.id}-${t?.id ?? 'none'}`}>
                {i === 0 && <th scope="row" rowSpan={teams.length}>{c.countryTerritory}</th>}
                {i === 0 && <td rowSpan={teams.length}>{human(c.registrationStatus)}{c.submittedAt && <small>{day(c.submittedAt)}</small>}<small>Payment: {paymentLabel(c.paymentStatus).toLowerCase()}</small></td>}
                <td>{t ? <>{t.name}<small>{t.contestLanguage ?? 'Language not chosen yet'}</small></> : <span className="reg-muted">No team yet</span>}</td>
                <td className="reg-contact">{!t?.teamLeader ? <span className="reg-muted">Not added yet</span> : <>
                  <strong>{t.teamLeader.name}</strong>
                  {t.teamLeader.phone ? <small><a href={`https://wa.me/${t.teamLeader.phone.replace(/\D/g, '')}`} target="_blank" rel="noreferrer">{t.teamLeader.phone}</a></small> : <small>No phone yet</small>}
                </>}</td>
                <td><ContestantList people={t ? [...t.contestants, ...(i === 0 ? c.unassigned : [])] : c.unassigned} /></td>
              </tr>
            ))
          })}</tbody>
        </TableWrap>
      ))}
      <div className="reg-staff-downloads">
        <a className="reg-btn reg-btn-secondary" href="/api/admin/exports/contest" download><Download size={16} aria-hidden="true" />Download the contest overview (CSV)</a>
        <a className="reg-btn reg-btn-secondary" href="/api/admin/exports/contestants" download><Download size={16} aria-hidden="true" />Download every contestant (CSV)</a>
      </div>
    </Panel>
  )
}
