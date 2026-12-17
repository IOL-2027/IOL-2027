// Converts API data into the portal's records and fields, and form data back into API payloads.
import type { Attachment, DelegationData, Member, MemberRole, Team, TravelRecord } from './api'
import { contestLanguages, type Field, type PortalRecord } from './portalData'
import { longDate } from './ui'

// The size chart sits in the options themselves ("M · chest 90 cm"), so nobody has to read it off a hint.
const shirtChest: Record<string, number> = { XS: 80, S: 85, M: 90, L: 95, XL: 100, '2XL': 106, '3XL': 112 }
const shirtLabels = Object.fromEntries(Object.entries(shirtChest).map(([size, cm]) => [size, `${size} · chest ${cm} cm`]))
const shirtHelp = 'Each size shows its chest measurement.'

export const roleToLabel: Record<MemberRole, string> = { contestant: 'Contestant', observer: 'Observer', team_leader: 'Team Leader', jury: 'Jury member', volunteer: 'Volunteer' }
const labelToRole: Record<string, MemberRole> = { Contestant: 'contestant', Observer: 'observer' }


/** `hasDiet` is the Yes/No question before the diet list; it has no column of its own (People, 17 Dec 2026). */
type MemberFieldDef = Field & { key: keyof Member | 'hasDiet'; roles?: MemberRole[] }

/** The one tick of the Thai national field. */
export const THAI_ID = 'I am a Thai national and will use my Thai ID card instead of a passport'

/** The food question, its list and the answer "No" stands for (the server keeps it as a diet of its own). */
export const DIET_ANSWER = 'Special diet or food allergy'
export const DIET_LIST = 'Diet and allergies'
export const NO_DIET = 'No special diet'

/** Every person field, which member column it maps to, and which roles see it. */
const memberFieldDefs: MemberFieldDef[] = [
  // Team Leaders show in the list, greyed out: Team and observers names them and adds them to People (testers'
  // feedback, 14 Dec 2026; meeting of 15 Dec 2026).
  { key: 'role', label: 'Role', value: '', kind: 'select', roles: ['contestant', 'observer'], help: 'Contestant or observer. Team Leaders are named in Team and observers, which adds them to this list.', unavailable: { 'Team Leader': 'named in Team and observers' } },
  { key: 'teamId', label: 'Team assignment', value: '', kind: 'select', roles: ['contestant'], help: 'Each team has four contestants.' },
  { key: 'email', label: 'Email', value: '', kind: 'email', roles: ['observer'], help: 'Receives their own invitation letter and badge notices.' },
  { key: 'displayName', label: 'Display name', value: '', help: 'May appear on the IOL website and in the official programme.' },
  { key: 'badgeName', label: 'Badge name', value: '', help: 'Printed large on the lanyard badge, in Latin letters (or Thai, Chinese, Japanese or Korean). Usually a first or preferred name.' },
  { key: 'officialName', label: 'Official name', value: '', help: 'As it should appear on certificates, in Latin letters (or Thai, Chinese, Japanese or Korean).' },
  // Thai nationals may use their Thai ID card instead (the professor, 30 Nov 2026): the same columns, other labels.
  { key: 'idDocument', label: 'Thai national', value: '', kind: 'checkboxes', optional: true, options: [THAI_ID] },
  { key: 'passportName', label: 'Passport name', value: '', half: true, help: 'Exactly as printed in the passport.', thai: { label: 'Name on Thai ID card', help: 'In English, exactly as printed on the card.' } },
  { key: 'passportNumber', label: 'Passport number', value: '', half: true, thai: { label: 'Thai ID card number', help: 'The 13 digits on the card.' } },
  { key: 'passportNationality', label: 'Passport nationality', value: '', hideWhenThai: true },
  { key: 'dateOfBirth', label: 'Date of birth', value: '', kind: 'date', help: 'Confirms contestant eligibility, and decides which consent form they need: if they are under 18 on 21 July 2027, a parent or guardian signs.' },
  { key: 'examLanguage', label: 'Individual contest language', value: '', kind: 'select', roles: ['contestant'] },
  { key: 'genderForRoomAllocation', label: 'Gender for room allocation', value: '', kind: 'select', help: 'Used only for rooming and safeguarding.' },
  { key: 'tshirtSize', label: 'T-shirt size', value: '', kind: 'select', half: true, optionLabels: shirtLabels, help: shirtHelp },
  { key: 'poloSize', label: 'Polo shirt size', value: '', kind: 'select', half: true, optionLabels: shirtLabels, help: shirtHelp },
  // Needs, not preferences (testers' feedback, 14 Dec 2026; meeting of 15 Dec 2026): religious and vegetarian diets,
  // and food allergies, with a best-effort promise. Yes or No first, so most people answer with one click and the list
  // only opens for those who need it (17 Dec 2026).
  { key: 'hasDiet', label: DIET_ANSWER, value: '', kind: 'radio', options: ['No', 'Yes'], help: 'Religious or vegetarian diets and food allergies only. We will do our best to cater for these needs, but cannot cater for likes and dislikes.' },
  { key: 'diet', label: DIET_LIST, value: '', kind: 'checkboxes', help: 'Tick all that apply.' },
  { key: 'foodAllergyNotes', label: 'Food details', value: '', kind: 'textarea', optional: true, help: 'Opens when you tick an allergy: which foods, and how serious the reaction is.' },
  // Optional, left blank when there is nothing (feedback of 17 Dec 2026): typing "None" was a chore for most people.
  { key: 'medicalAccessibilityNotes', label: 'Medical or accessibility notes', value: '', kind: 'textarea', optional: true, help: 'Conditions, medicines or access needs the organisers should know about. Leave it blank if there are none.' },
  // Name and phone as two fields (meeting of 17 Dec 2026), side by side as a pair.
  { key: 'emergencyContact', label: 'Emergency contact name', value: '', half: true, help: 'Someone we can reach during the event.' },
  { key: 'emergencyContactPhone', label: 'Emergency contact phone', value: '', kind: 'tel', half: true, help: 'With the country code, for example +66 81 234 5678.' },
]

/** Whose record this is: the account holder's own (a jury member or volunteer), or someone in the delegation. */
const isSelf = (role: MemberRole) => role === 'jury' || role === 'volunteer'
const languageHelp = (data: DelegationData, what: string) => (data.event.languagesLocked
  ? `Contest languages could be changed until ${longDate(data.event.languageLock)}. To change it now, email the organisers.`
  : `${what} You can change it until ${longDate(data.event.languageLock)}.`)

function memberDefs(role: MemberRole, data: DelegationData) {
  const country = (data.delegation.kind ?? 'country') === 'country'
  return memberFieldDefs
    // The role of a Team Leader (named in Team and observers), a jury member's or volunteer's own record, and a jury
    // member's observer is fixed; so is the observer's team, which Team and observers sets.
    .filter((def) => (!def.roles || def.roles.includes(role)) && !(def.key === 'role' && (!country || role === 'team_leader' || isSelf(role))))
    .map((def): MemberFieldDef => {
      if (def.key === 'examLanguage') return { ...def, disabled: data.event.languagesLocked, help: languageHelp(data, 'The language of their individual contest paper. Not in the list? Email the organisers.') }
      if (def.key === 'diet') return { ...def, options: data.options.diets.filter((d) => d !== NO_DIET) }
      if (def.key === 'dateOfBirth' && role !== 'contestant') return { ...def, help: undefined }
      return def
    })
}

export function personFields(member: Partial<Member> & { role: MemberRole }, data: DelegationData): Field[] {
  return memberDefs(member.role, data).map((def) => {
    const diet = member.diet ?? []
    const hasNeeds = diet.some((d) => d !== NO_DIET)
    let value = def.key === 'hasDiet' ? (!diet.length ? '' : hasNeeds ? 'Yes' : 'No') : String(member[def.key] ?? '')
    if (def.key === 'role') value = roleToLabel[member.role]
    if (def.key === 'teamId') value = data.teams.find((t) => t.id === member.teamId)?.name ?? ''
    if (def.key === 'diet') value = diet.filter((d) => d !== NO_DIET).join(', ')
    if (def.key === 'idDocument') value = member.idDocument === 'thai_id' ? THAI_ID : ''
    const options = def.key === 'teamId' ? data.teams.map((t) => t.name) : def.key === 'role' ? ['Contestant', 'Observer', 'Team Leader']
      : def.key === 'examLanguage' ? languageOptions(value) : def.options
    const { key: _key, roles: _roles, ...field } = def
    // The food details box stays greyed out until "Other" or an allergy is ticked (meeting of 24 Nov 2026), so nothing
    // stray is typed there; Workspace opens it as the boxes are ticked.
    if (def.key === 'foodAllergyNotes') return { ...field, value, options, hidden: !hasNeeds, disabled: !needsFoodDetails(diet) }
    if (def.key === 'diet') return { ...field, value, options, hidden: !hasNeeds }
    return { ...field, value, options }
  })
}

/** Required details that are still empty, as the server checks them (server/lib.js missingMemberDetails). */
export function missingPersonFields(member: Partial<Member> & { role: MemberRole }, data: DelegationData) {
  const gaps = memberDefs(member.role, data)
    .filter((def) => !def.optional && def.key !== 'diet' && def.key !== 'hasDiet' && !(def.hideWhenThai && member.idDocument === 'thai_id') && !String(member[def.key] ?? '').trim())
    .map((def) => (member.idDocument === 'thai_id' && def.thai ? def.thai.label : def.label))
  const diet = member.diet ?? []
  if (!diet.length) gaps.push(DIET_ANSWER)
  else if (needsFoodDetails(diet) && !String(member.foodAllergyNotes ?? '').trim()) gaps.push('Food details')
  return gaps
}

/** The diet a person form gives: "No special diet" for No, what is ticked for Yes, nothing if not answered. */
export function dietOf(form: FormData) {
  const answer = String(form.get(DIET_ANSWER) ?? '')
  return answer === 'No' ? [NO_DIET] : answer === 'Yes' ? form.getAll(DIET_LIST).map(String) : []
}

/** A food allergy needs a few words in Food details ("Other" too, on records from before 14 Dec 2026). */
export const needsFoodDetails = (diet: string[]) => diet.some((d) => d === 'Other' || d.endsWith('allergy'))

/** The contest languages, with a language typed under "Other" before the list grew (14 Dec 2026) kept as a choice. */
export const languageOptions = (value: string) => (value && !contestLanguages.includes(value) ? [value, ...contestLanguages] : contestLanguages)

/** "A, B and C", or the first three "and 4 others". */
export const listNames = (names: string[]) => (names.length > 3 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} others`
  : names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0] ?? '')

/** How names are compared to spot someone entered twice: case, spaces and accents aside. */
const nameKey = (name?: string | null) => String(name ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()
/** Others in the delegation with the same display, official or passport name: a warning, not a block, as two people can share a name. */
export const sameNameAs = (member: Partial<Member> & { id?: string }, members: Member[]) => {
  const mine = new Set([member.displayName, member.officialName, member.passportName].map(nameKey).filter(Boolean))
  return members.filter((m) => m.id !== member.id && [m.displayName, m.officialName, m.passportName].map(nameKey).some((k) => k && mine.has(k)))
}

/** The signed guardian consent form for this person, if one was uploaded. */
export const consentFor = (member: Member, attachments: Attachment[]) => attachments.find((a) => a.kind === 'guardian_consent' && a.memberId === member.id)
/** A jury member's or volunteer's photo. */
export const photoFor = (member: Member, attachments: Attachment[]) => attachments.find((a) => a.kind === 'photo' && a.memberId === member.id)

/** Everything still needed for this person: empty details, the consent form when the policy asks for one, a photo. */
export function personGaps(member: Member, data: DelegationData) {
  const gaps = missingPersonFields(member, data)
  if (member.needsGuardianConsent && !consentFor(member, data.attachments)) gaps.push('Guardian consent form')
  if (isSelf(member.role) && !photoFor(member, data.attachments)) gaps.push('Photo')
  return gaps
}

export function personRecord(member: Member, data: DelegationData): PortalRecord {
  const missing = personGaps(member, data)
  const team = data.teams.find((t) => t.id === member.teamId)
  // Team Leaders' and observers' single rooms are chosen in the first step and copied here (the server's
  // syncSingleRooms), so the record shows the answer instead of asking again.
  const setupStep = (data.delegation.kind ?? 'country') === 'country' ? 'Team and observers' : 'Name and room'
  const room = member.role === 'contestant' ? []
    : [{ label: 'Single room', value: member.roomTypePreference === 'single' ? 'Yes' : member.roomTypePreference === 'shared' ? 'No, shares a twin room' : 'Not chosen yet',
      help: member.roomTypePreference ? `Chosen in ${setupStep}. Change it there.` : `Choose it in ${setupStep}.` }]
  const role = member.role === 'team_leader'
    ? [{ label: 'Role', value: `Team Leader${team ? `, ${team.name}` : ''}`, help: 'Team Leaders are named in Team and observers. Change them there.' }]
    : []
  // Same name as someone else here (testers' feedback, 14 Dec 2026): pointed out, not refused.
  const twins = sameNameAs(member, data.members)
  return {
    id: member.id,
    label: member.displayName,
    meta: `${roleToLabel[member.role]}${team && member.role !== 'observer' ? ` · ${team.name}` : ''}`,
    notice: twins.length ? `Same name as ${listNames(twins.map((m) => `${m.displayName} (${roleToLabel[m.role]})`))}. Please check this is not the same person entered twice. If they are two people with the same name, carry on.` : undefined,
    status: missing.length ? 'attention' : 'complete',
    issue: missing.length ? (missing.length === 1 ? `${missing[0]} missing` : `${missing.length} details missing`) : undefined,
    missing,
    facts: [...role, ...room],
    fields: personFields(member, data),
  }
}

/** Reads the person form back into member columns. Empty strings clear a value. */
export function personPayload(form: FormData, role: MemberRole, data: DelegationData) {
  const payload: Record<string, string | string[] | boolean | null> = {}
  for (const def of memberDefs(role, data)) {
    if (def.disabled) continue
    if (def.key === 'hasDiet') continue
    if (def.key === 'diet') { payload.diet = dietOf(form); continue }
    if (def.key === 'idDocument') { payload.idDocument = form.getAll(def.label).length ? 'thai_id' : 'passport'; continue }
    // Food details only go with "Other" or an allergy; with neither, anything left there is cleared.
    if (def.key === 'foodAllergyNotes' && !needsFoodDetails(dietOf(form))) { payload.foodAllergyNotes = null; continue }
    const raw = String(form.get(def.label) ?? '').trim()
    if (def.key === 'role') { if (raw) payload.role = labelToRole[raw] ?? role; continue }
    if (def.key === 'teamId') { payload.teamId = data.teams.find((t) => t.name === raw)?.id ?? null; continue }
    payload[def.key] = raw || null
  }
  return payload
}

export function teamRecord(team: Team, data: DelegationData): PortalRecord {
  const contestants = data.members.filter((m) => m.teamId === team.id && m.role === 'contestant').map((m) => m.badgeName || m.displayName)
  const leader = data.members.find((m) => m.role === 'team_leader' && m.teamId === team.id)
  return {
    id: team.id,
    label: team.name,
    meta: `${contestants.length} of 4 contestants`,
    status: team.contestLanguage ? 'complete' : 'attention',
    issue: team.contestLanguage ? undefined : 'Contest language missing',
    facts: [
      { label: 'Team code', value: team.code },
      { label: 'Team Leader', value: leader?.displayName ?? 'Not named yet', help: leader ? undefined : 'Name them in Team and observers.' },
      { label: 'Contestants', value: contestants.join(', ') || 'None assigned yet', help: contestants.length ? undefined : 'Assign contestants to this team in People.' },
    ],
    fields: [
      { label: 'Team name', value: team.name },
      { label: 'Team contest language', value: team.contestLanguage ?? '', kind: 'select', options: languageOptions(team.contestLanguage ?? ''), disabled: data.event.languagesLocked, help: languageHelp(data, 'One language for the whole team’s paper. Not in the list? Email the organisers.') },
    ],
  }
}

/** How a trip gets to or from the hotel: the organisers' airport transfer, or the person's own way. */
export const transportLabel = (direction: 'arrival' | 'departure') => (direction === 'arrival' ? 'Getting to the hotel' : 'Getting to the airport')
export const transportChoices = {
  arrival: ['Airport pickup by the organisers', 'I will arrange my own transportation to the hotel'],
  departure: ['Drop-off at the airport by the organisers', 'I will arrange my own transportation to the airport'],
}
export const airportLabel = (direction: 'arrival' | 'departure') => (direction === 'arrival' ? 'Arrival airport' : 'Departure airport')

/** The days of the organisers' airport transfers: arrivals on the first hotel night, departures the day after the last (as on the server). */
export const transferDays = (event: { hotelFirstNight: string; hotelLastNight: string }) => {
  const after = new Date(`${event.hotelLastNight}T12:00:00Z`); after.setUTCDate(after.getUTCDate() + 1)
  return { arrival: event.hotelFirstNight, departure: after.toISOString().slice(0, 10) }
}

/** Whether a trip has what it needs: with the organisers' transfer, the airport, flight, date and time; on their own, the date and time. */
export const tripComplete = (trip?: TravelRecord) => Boolean(trip && trip.localDate && trip.localTime
  && (trip.transport === 'own' || (trip.travelPoint && trip.flightServiceNumber)))

/**
 * One arrival or departure. `number` tells several trips in the same direction apart (Arrival 1, Arrival 2), and
 * `mode` is the transport chosen in the open form, which decides whether the airport and flight are asked.
 */
export function tripRecord(direction: 'arrival' | 'departure', trip: TravelRecord | undefined, data: DelegationData, number?: number, mode?: 'organisers' | 'own', id?: string): PortalRecord {
  const selfId = trip?.id ?? id ?? `new-${direction}`
  const { members, event, options } = data
  // The organisers' transfers run on one day each way, at several times (meeting of 15 Dec 2026): choosing the
  // transfer fixes the date, shown greyed out so the day is plain; your own way, any date.
  const transferDay = transferDays(event)[direction]
  const transport = mode ?? trip?.transport ?? 'organisers'
  const chosen = (trip?.memberIds ?? []).map((id) => members.find((m) => m.id === id)?.displayName).filter(Boolean)
  // Each person arrives once and leaves once: anyone already on another trip this way cannot be ticked here.
  const sameWay = data.travelRecords.filter((t) => t.direction === direction && t.id !== selfId).sort((a, b) => `${a.localDate}${a.localTime}${a.createdAt}`.localeCompare(`${b.localDate}${b.localTime}${b.createdAt}`))
  const unavailable: Record<string, string> = {}
  for (const m of members) {
    const other = sameWay.find((t) => t.memberIds.includes(m.id))
    if (other) unavailable[m.displayName] = `On ${direction === 'arrival' ? 'another arrival' : 'another departure'}${other.flightServiceNumber ? ` (${other.flightServiceNumber})` : ''}`
  }
  // Saved with the organisers' transfer before it ran on one day only: to be changed to your own way, or another date.
  const wrongDay = Boolean(trip && trip.transport === 'organisers' && trip.localDate && trip.localDate !== transferDay)
  const complete = tripComplete(trip) && !wrongDay
  const changes = event.travelLocked ? `Closed on ${longDate(event.travelDeadline)}: email the organisers to change a flight` : `Open until ${longDate(event.travelDeadline)}`
  const own = transport === 'own'
  return {
    id: selfId,
    label: `${direction === 'arrival' ? 'Arrival' : 'Departure'}${number ? ` ${number}` : ''}`,
    meta: complete ? `${trip!.transport === 'own' ? 'Own way' : trip!.flightServiceNumber} · ${new Date(`${trip!.localDate}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}` : 'Add after booking',
    status: complete ? 'complete' : 'later',
    issue: wrongDay ? `Transfer runs on ${longDate(transferDay)} only` : trip && !complete ? 'Incomplete' : undefined,
    facts: own ? [{ label: 'Changes', value: changes }] : direction === 'arrival'
      ? [
        { label: 'Meeting point', value: 'Sent after you submit flights' },
        { label: 'Pickup group', value: 'Assigned by the transport team' },
        { label: 'Changes', value: changes },
      ]
      : [
        { label: 'Hotel pickup time', value: 'Sent after departure planning' },
        { label: 'Bus group', value: 'Assigned by the transport team' },
        { label: 'Changes', value: changes },
      ],
    fields: [
      { label: transportLabel(direction), value: transportChoices[direction][own ? 1 : 0], kind: 'radio', options: transportChoices[direction], disabled: event.travelLocked,
        help: direction === 'arrival'
          ? `The organisers meet flights at Suvarnabhumi (BKK) and Don Mueang (DMK) on ${longDate(transferDay)} only, at several times through the day. Arriving on another day? Choose your own way.`
          : `The organisers take everyone to Suvarnabhumi (BKK) and Don Mueang (DMK) on ${longDate(transferDay)} only, at several times through the day. Leaving on another day? Choose your own way.` },
      // The airport and the flight first, then the date and time side by side (UX overhaul, 17 Dec 2026).
      ...(own ? [] : [
        { label: airportLabel(direction), value: trip?.travelPoint && options.airports.includes(trip.travelPoint) ? trip.travelPoint : '', kind: 'select' as const, options: options.airports, disabled: event.travelLocked },
        { label: 'Flight number', value: trip?.flightServiceNumber ?? '', disabled: event.travelLocked, help: 'For example TG 661.' },
      ]),
      { label: 'Date', value: own ? trip?.localDate ?? '' : transferDay, kind: 'date', half: true, min: options.travelWindow.first, max: options.travelWindow.last, disabled: event.travelLocked || !own,
        help: own ? `The day you ${direction === 'arrival' ? 'reach the hotel' : 'leave the hotel'}.` : `Fixed: the organisers’ ${direction === 'arrival' ? 'pickup' : 'drop-off'} runs on this day only.` },
      { label: 'Time', value: trip?.localTime?.slice(0, 5) ?? '', kind: 'time', half: true, disabled: event.travelLocked,
        help: own ? `About when you ${direction === 'arrival' ? 'reach the hotel' : 'leave the hotel'}, Bangkok time.` : `Bangkok local time when the flight ${direction === 'arrival' ? 'lands' : 'leaves'}.` },
      { label: 'People on this trip', value: chosen.join(', '), kind: 'checkboxes', options: members.map((m) => m.displayName), unavailable, disabled: event.travelLocked,
        help: 'Everyone travelling together. Anyone on a different flight goes on a trip of their own.' },
    ],
  }
}

export function tripPayload(form: FormData, direction: 'arrival' | 'departure', members: Member[], event: { hotelFirstNight: string; hotelLastNight: string }) {
  const names = form.getAll('People on this trip').map(String)
  const own = String(form.get(transportLabel(direction)) ?? '') !== transportChoices[direction][0]
  return {
    direction,
    transport: own ? 'own' : 'organisers',
    travelPoint: own ? null : String(form.get(airportLabel(direction)) ?? '') || null,
    flightServiceNumber: own ? (null as string | null) : String(form.get('Flight number') ?? '').trim() || null,
    // With the organisers the date is fixed, and its greyed-out field is not sent.
    localDate: own ? String(form.get('Date') ?? '') || null : transferDays(event)[direction],
    localTime: String(form.get('Time') ?? '') || null,
    peopleIds: members.filter((m) => names.includes(m.displayName)).map((m) => m.id),
  }
}
