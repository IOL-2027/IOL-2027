// Review and requests (meetings of 24 and 25 Nov 2026): everything the organisers will work from, built from People and
// Travel so nobody retypes it, laid out to be read at a glance: a row of totals, then rooms, food and health, and
// travel as short tables. Room requests follow, on Workspace. Someone registering themselves reads one list about
// themselves, and a second one about the observer they bring, instead of totals and tables of one row (1 Jan 2027).
import type { ReactNode } from 'react'
import { BedDouble, Check, CircleAlert, Plane, UserRound, Users, Utensils } from 'lucide-react'
import type { DelegationData, Member, TravelRecord } from './api'
import { isPersonal, NO_DIET, tripComplete, tripsNotAsked } from './live'
import { longDate } from './ui'

const nameOf = (m: Member) => m.badgeName || m.displayName
const none = (text?: string | null) => !text || /^(none|no|n\/a|-|no restrictions|no special requirements)\.?$/i.test(text.trim())
const day = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })

function TripTable({ title, trips, data }: { title: string; trips: TravelRecord[]; data: DelegationData }) {
  const sorted = [...trips].sort((a, b) => `${a.localDate ?? '9999'}${a.localTime ?? ''}`.localeCompare(`${b.localDate ?? '9999'}${b.localTime ?? ''}`))
  return (
    <div className="reg-review-trips">
      <h4>{title}</h4>
      {sorted.length ? (
        <table className="reg-review-table">
          <thead><tr><th scope="col">When</th><th scope="col">How</th><th scope="col">Who</th></tr></thead>
          <tbody>
            {sorted.map((t) => {
              const who = t.memberIds.map((id) => data.members.find((m) => m.id === id)).filter((m): m is Member => Boolean(m)).map(nameOf)
              return (
                <tr key={t.id}>
                  <td className="is-when">{t.localDate ? day(t.localDate) : 'Date to come'}{t.localTime && <small>{t.localTime.slice(0, 5)}</small>}</td>
                  <td>{t.transport === 'own' ? 'Own way' : t.flightServiceNumber ?? 'Flight to come'}<small>{t.transport === 'own' ? (t.direction === 'arrival' ? 'to the hotel' : 'to the airport') : t.travelPoint ?? ''}</small></td>
                  <td>{who.length ? <>{who.length} {who.length === 1 ? 'person' : 'people'}<small>{who.join(', ')}</small></> : <span className="reg-muted">Nobody ticked yet</span>}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      ) : <p className="reg-muted">None added yet.</p>}
    </div>
  )
}

/** One line of a person's own list: what it is, the answer, and where it comes from. `gap`: still to be filled in. */
function Row({ label, gap, note, children }: { label: string; gap?: boolean; note?: ReactNode; children: ReactNode }) {
  return <div><dt>{label}</dt><dd className={gap ? 'is-gap' : undefined}>{children}{note && <small>{note}</small>}</dd></div>
}

/** Everything the organisers will work from about one person: their room, food, health and travel. */
function PersonSummary({ member, data, title }: { member: Member; data: DelegationData; title: string }) {
  const { delegation: d, event, feeRules, travelRecords } = data
  const observer = member.role === 'observer'
  const volunteer = d.kind === 'volunteer'
  const roomAnswered = d.completedSteps.includes('setup')
  const noRoom = !observer && d.needsAccommodation === false
  // Room locks with the proof of payment, or on submitting (SelfSetup): from then on only the organisers change it.
  const roomLocked = !data.organiser && (d.registrationStatus !== 'draft' || data.payments.some((p) => ['awaiting_review', 'approved', 'rejected'].includes(p.status)))
  const single = (observer ? d.singleRooms.observers : d.singleRooms.teamLeaders)[0]
  const first = longDate(event.hotelFirstNight)
  const nights = <>From the night of {first} to the night of {longDate(event.hotelLastNight)}. {volunteer ? `The organisers will email you about the nights before ${first}. Later nights are yours to book and pay for.` : `Other nights are ${observer ? 'theirs' : 'yours'} to book and pay for.`}</>
  const diet = member.diet ?? []
  const needs = diet.filter((x) => x !== NO_DIET)
  const trip = (direction: 'arrival' | 'departure') => travelRecords.find((t) => t.direction === direction && t.memberIds.includes(member.id))
  const travelRow = (direction: 'arrival' | 'departure') => {
    const t = trip(direction)
    const label = direction === 'arrival' ? 'Arrival' : 'Departure'
    if (!t) return <Row key={direction} label={label} gap note={`Add it in Travel once it is booked, or tick there that ${observer ? 'they live' : 'you live'} in Thailand.`}>Not added yet</Row>
    const own = t.transport === 'own'
    return (
      <Row key={direction} label={label} gap={!tripComplete(t)} note={own ? (direction === 'arrival' ? 'Own way to the hotel' : 'Own way to the airport') : <>{[t.travelPoint, direction === 'arrival' ? 'pickup by the organisers' : 'drop-off by the organisers'].filter(Boolean).join(', ')}</>}>
        {t.localDate ? day(t.localDate) : 'Date to come'}{t.localTime ? `, ${t.localTime.slice(0, 5)}` : ', time to come'}{!own && ` · ${t.flightServiceNumber ?? 'flight number to come'}`}
      </Row>
    )
  }
  return (
    <section className="reg-review-group" aria-labelledby={`review-${member.id}`}>
      <h3 id={`review-${member.id}`}>{observer ? <Users size={18} aria-hidden="true" /> : <UserRound size={18} aria-hidden="true" />}{title}</h3>
      <dl className="reg-review-rows">
        {!roomAnswered ? <Row label="Hotel room" gap note="Answer it in Room.">Not answered yet</Row>
          : noRoom ? <Row label="Hotel room" note={`You said you do not need one. ${roomLocked ? 'To change it, email the organisers.' : 'Change it in Room.'}`}>No hotel room needed</Row>
          : <Row label="Hotel room" note={nights}>{single ? `A single room, USD ${feeRules.singleRoomFee.toLocaleString('en-US')}` : volunteer ? 'A twin room, shared with another volunteer' : 'A shared twin room'}</Row>}
        <Row label="Food" gap={!diet.length} note={needs.length ? member.foodAllergyNotes?.trim() : undefined}>{needs.length ? needs.join(', ') : diet.length ? NO_DIET : 'Not answered yet'}</Row>
        <Row label="Medical or accessibility">{none(member.medicalAccessibilityNotes) ? 'None' : member.medicalAccessibilityNotes!.trim()}</Row>
        {member.livesInThailand ? <Row label="Travel" note={`No arrival or departure needed: ${observer ? 'they make their' : 'you make your'} own way to the hotel.`}>{observer ? 'Lives in Thailand' : 'You live in Thailand'}</Row>
          : tripsNotAsked(data) ? <Row label="Travel" note="You are coming on your own.">No flights added</Row>
          : [travelRow('arrival'), travelRow('departure')]}
      </dl>
    </section>
  )
}

function OwnSummary({ data }: { data: DelegationData }) {
  const observer = data.members.find((m) => m.role === 'observer')
  const me = data.members.filter((m) => m !== observer)
  return (
    <div className="reg-review">
      <div className={observer ? 'reg-review-two' : undefined}>
        {me.map((m) => <PersonSummary key={m.id} member={m} data={data} title={observer ? 'You' : 'What the organisers will work from'} />)}
        {observer && <PersonSummary member={observer} data={data} title={`Your observer, ${nameOf(observer)}`} />}
      </div>
      <p className="reg-hint reg-review-foot">Built from Your details, Room and Travel: to change something, change it there. Seen only by the organising team, under Thailand’s Personal Data Protection Act (PDPA) and the GDPR; every download is logged. Kept for 5 years after IOL 2027, then securely deleted, as set out on the consent {observer ? 'forms' : 'form'}.</p>
    </div>
  )
}

export function ReviewSummary({ data }: { data: DelegationData }) {
  return isPersonal(data) ? <OwnSummary data={data} /> : <DelegationSummary data={data} />
}

function DelegationSummary({ data }: { data: DelegationData }) {
  const { members, event, feeRules, travelRecords } = data
  const contestants = members.filter((m) => m.role === 'contestant')
  const male = contestants.filter((m) => m.genderForRoomAllocation === 'Male').length
  const female = contestants.filter((m) => m.genderForRoomAllocation === 'Female').length
  const otherGender = contestants.length - male - female
  const singles = members.filter((m) => m.role !== 'contestant' && m.roomTypePreference === 'single').map((m) => m.displayName)
  // A contestant's accessibility requirements for the contests show here too (IOL Board, 21 Dec 2026).
  const contestNeeds = (m: Member) => (m.role === 'contestant' && m.contestAccessNeeds === true ? m.contestAccessNotes?.trim() || 'Yes, details still to give' : '')
  const health = members.filter((m) => (m.diet ?? []).some((x) => x !== NO_DIET) || !none(m.medicalAccessibilityNotes) || contestNeeds(m))
  const on = (dir: 'arrival' | 'departure') => new Set(travelRecords.filter((t) => t.direction === dir).flatMap((t) => t.memberIds))
  const offTrip = members.filter((m) => !on('arrival').has(m.id) || !on('departure').has(m.id)).map(nameOf)
  const roleCount = (role: Member['role'], one: string, many: string) => { const n = members.filter((m) => m.role === role).length; return n ? `${n} ${n === 1 ? one : many}` : null }

  return (
    <div className="reg-review">
      <ul className="reg-review-totals" aria-label="At a glance">
        <li><Users size={18} aria-hidden="true" /><span><strong>{members.length} {members.length === 1 ? 'person' : 'people'}</strong>{[roleCount('team_leader', 'Team Leader', 'Team Leaders'), roleCount('contestant', 'contestant', 'contestants'), roleCount('observer', 'observer', 'observers')].filter(Boolean).join(', ')}</span></li>
        <li><BedDouble size={18} aria-hidden="true" /><span><strong>{singles.length ? `${singles.length} single ${singles.length === 1 ? 'room' : 'rooms'}` : 'No single rooms'}</strong>Everyone else in twin rooms</span></li>
        <li><Utensils size={18} aria-hidden="true" /><span><strong>{health.length ? `${health.length} with food or health needs` : 'No food or health needs'}</strong>Seen only by the organising team</span></li>
        <li className={offTrip.length ? 'is-warn' : 'is-ok'}>{offTrip.length ? <CircleAlert size={18} aria-hidden="true" /> : <Check size={18} strokeWidth={3} aria-hidden="true" />}<span><strong>{offTrip.length ? `${offTrip.length} without both flights` : 'Everyone’s travel is in'}</strong>{offTrip.length ? 'Add them in Travel' : 'An arrival and a departure each'}</span></li>
      </ul>

      <section className="reg-review-group" aria-labelledby="review-rooms-title">
        <h3 id="review-rooms-title"><BedDouble size={18} aria-hidden="true" />Rooms</h3>
        <dl className="reg-review-rows">
          <div><dt>Hotel nights</dt><dd>From the night of {longDate(event.hotelFirstNight)} to the night of {longDate(event.hotelLastNight)}
            <small>Provided by the organisers. Other nights are yours to book and pay for.</small></dd></div>
          <div><dt>Contestants’ rooms</dt><dd>{male} male, {female} female{otherGender ? `, ${otherGender} other or not given` : ''}
            <small>Contestants share twin rooms with someone of the same gender. We will do our best to pair them with a teammate, but this cannot be guaranteed.</small></dd></div>
          <div><dt>Single rooms</dt><dd>{singles.length ? singles.join(', ') : 'None'}
            <small>USD {feeRules.singleRoomFee.toLocaleString('en-US')} each. Chosen in Team and observers.</small></dd></div>
        </dl>
      </section>

      <section className="reg-review-group" aria-labelledby="review-health-title">
        <h3 id="review-health-title"><Utensils size={18} aria-hidden="true" />Food and health</h3>
        {health.length ? (
          <table className="reg-review-table">
            <thead><tr><th scope="col">Person</th><th scope="col">Food</th><th scope="col">Medical or accessibility</th></tr></thead>
            <tbody>
              {health.map((m) => {
                const diet = (m.diet ?? []).filter((x) => x !== NO_DIET)
                return (
                  <tr key={m.id}>
                    <th scope="row">{nameOf(m)}</th>
                    <td>{diet.length ? diet.join(', ') : <span className="reg-muted">No special diet</span>}{m.foodAllergyNotes?.trim() && diet.length > 0 && <small>{m.foodAllergyNotes.trim()}</small>}</td>
                    <td>{none(m.medicalAccessibilityNotes) ? <span className="reg-muted">None</span> : m.medicalAccessibilityNotes!.trim()}{contestNeeds(m) && <small>Contests: {contestNeeds(m)}</small>}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        ) : <p className="reg-review-empty">Nobody has a special diet or a medical or accessibility note.</p>}
        <p className="reg-hint">From each person’s food options and medical or accessibility notes in People, and each contestant’s accessibility requirements for the contests.</p>
      </section>

      <section className="reg-review-group" aria-labelledby="review-travel-title">
        <h3 id="review-travel-title"><Plane size={18} aria-hidden="true" />Travel</h3>
        <TripTable title="Arrivals" trips={travelRecords.filter((t) => t.direction === 'arrival')} data={data} />
        <TripTable title="Departures" trips={travelRecords.filter((t) => t.direction === 'departure')} data={data} />
        {offTrip.length > 0 && <p className="reg-aside reg-aside-warn"><CircleAlert size={18} aria-hidden="true" /><span>Not on an arrival and a departure yet: {offTrip.join(', ')}. Everyone needs both, including those who make their own way. Add them in Travel.</span></p>}
      </section>

      <p className="reg-hint reg-review-foot">Built from People and Travel: to change something, change it there. Seen only by the organising team, under Thailand’s Personal Data Protection Act (PDPA) and the GDPR; every download is logged. Kept for 5 years after IOL 2027, then securely deleted, as set out on the consent forms.</p>
    </div>
  )
}
