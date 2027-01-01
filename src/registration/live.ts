// Converts API data into the portal's records and fields, and form data back into API payloads.
import type { Attachment, DelegationData, Member, MemberRole, Team, TravelRecord } from './api'
import { contestLanguages, type Field, type PortalRecord } from './portalData'
import { longDate } from './ui'

// The size chart sits in the options themselves ("M · chest 90 cm"), so nobody has to read it off a hint.
const shirtChest: Record<string, number> = { XS: 80, S: 85, M: 90, L: 95, XL: 100, '2XL': 106, '3XL': 112 }
const shirtLabels = Object.fromEntries(Object.entries(shirtChest).map(([size, cm]) => [size, `${size} · chest ${cm} cm`]))
const shirtHelp = 'Each size shows its chest measurement.'

export const roleToLabel: Record<MemberRole, string> = { contestant: 'Contestant', observer: 'Observer', team_leader: 'Team Leader', jury: 'Jury member', volunteer: 'Volunteer' }
const labelToRole: Record<string, MemberRole> = { Contestant: 'contestant', Observer: 'observer', 'Team Leader': 'team_leader' }
/** The role chosen in a person's Role field, if it is one of the roles that can be chosen there. */
export const roleFromLabel = (label: string): MemberRole | undefined => labelToRole[label]


/** `hasDiet` is the Yes/No question before the diet list; it has no column of its own (People, 17 Dec 2026). */
type MemberFieldDef = Field & { key: keyof Member | 'hasDiet'; roles?: MemberRole[] }

/** The contest accessibility question, word for word from RegSy (IOL Board, 21 Dec 2026), and its details box. */
export const ACCESS_ANSWER = 'Does the student have any accessibility requirements for the individual or team contests?'
export const ACCESS_DETAILS = 'Contest accessibility requirements'

/** The IOL Board's rooming wording (16 Nov 2026), shown under Gender for room allocation since 21 Dec 2026. */
const genderHelp = 'We are committed to ensuring that all participants, including trans and non-binary contestants, feel safe, comfortable, and welcome in their accommodation arrangements. Therefore, if any of the participants has specific justifiable accommodation requests or access requirements, please outline them in Review and requests. This may include, but is not limited to:'
const genderHelpList = [
  'requests to share a room with a specific contestant from the same country/territory whom they know well,',
  'requests to avoid sharing a room with contestants from another country/territory whom they do not know,',
  'preferences regarding sharing a room with contestants of their gender assigned at birth,',
  'requests for a single room or any alternative accommodation arrangements that would support their wellbeing.',
]
/** The same wording where the form is about one person: a jury member or a volunteer, or a jury member's observer (1 Jan 2027). */
const genderHelpForOne = (self: boolean) => ({
  help: `We are committed to ensuring that all participants, including trans and non-binary participants, feel safe, comfortable, and welcome in their accommodation arrangements. If ${self ? 'you have' : 'your observer has'} specific justifiable accommodation requests or access requirements, please outline them in Review and requests. This may include, but is not limited to:`,
  helpList: [
    `a request to share a room with someone ${self ? 'you' : 'they'} know well,`,
    `preferences regarding sharing a room with people of ${self ? 'your' : 'their'} gender assigned at birth,`,
    `a request for a single room or any alternative accommodation arrangements that would support ${self ? 'your' : 'their'} wellbeing.`,
  ],
})

/** The age rules (IOL Board, 21 Dec 2026), as on the server (server/lib.js ageProblem). */
const ARRIVAL_DAY = '2027-07-21'
const INDIVIDUAL_CONTEST_DAY = '2027-07-23'
const yearsOn = (dateOfBirth: string, day: string) => {
  const [by, bm, bd] = dateOfBirth.slice(0, 10).split('-').map(Number)
  const [y, m, d] = day.split('-').map(Number)
  return y - by - (m < bm || (m === bm && d < bd) ? 1 : 0)
}
/** Roles held by adults only (the jury too, 28 Dec 2026), as on the server: 20 or over on arrival, and always consent Form A. */
export const adultRoles: Partial<Record<MemberRole, string>> = { team_leader: 'Team Leaders', volunteer: 'Volunteers', jury: 'Jury members' }
/** What is wrong with a date of birth for this role, if anything. */
export function ageProblem(role: MemberRole, dateOfBirth?: string | null) {
  if (!dateOfBirth) return null
  const onArrival = yearsOn(dateOfBirth, ARRIVAL_DAY)
  if (role === 'contestant' && yearsOn(dateOfBirth, INDIVIDUAL_CONTEST_DAY) >= 20) return 'Contestants must be under 20 on 23 July 2027, the day of the individual contest.'
  const who = adultRoles[role]
  if (who && onArrival < 20 && onArrival >= 8) return `${who} must be adults under Thai law: 20 or over on 21 July 2027, the arrival day.`
  if (onArrival < 8) return 'This date of birth makes them younger than 8 on 21 July 2027.'
  return null
}
/** The dates of birth a role can have, for the calendar: contestants under 20 on 23 July 2027, adults 20 or over on 21 July 2027. */
const birthRange = (role: MemberRole) => (role === 'contestant' ? { min: '2007-07-24', max: '2019-07-21' }
  : adultRoles[role] ? { min: '1920-01-01', max: '2007-07-21' } : { min: '1920-01-01', max: '2019-07-21' })
const birthHelp: Partial<Record<MemberRole, string>> = {
  contestant: 'Contestants must be under 20 on 23 July 2027, the day of the individual contest. It also decides their consent form: anyone under 20 on 21 July 2027 needs a parent or guardian to sign.',
  team_leader: 'Team Leaders must be adults under Thai law: 20 or over on 21 July 2027, the arrival day.',
  volunteer: 'Volunteers must be adults under Thai law: 20 or over on 21 July 2027, the arrival day.',
  jury: 'Jury members must be adults under Thai law: 20 or over on 21 July 2027, the arrival day.',
}

/** The one tick of the Thai national field. */
export const THAI_ID = 'I am a Thai national and will use my Thai ID card instead of a passport'

/** The food question, its list and the answer "No" stands for (the server keeps it as a diet of its own). */
export const DIET_ANSWER = 'Special diet or food allergy'
export const DIET_LIST = 'Diet and allergies'
export const NO_DIET = 'No special diet'

/** The name every person gives; the display and badge names are the same unless ticked otherwise. */
export const OFFICIAL_NAME = 'Official name'
/** The name of the box under a display or badge name, in the form. */
export const ownNameKey = (label: string) => `${label} is different`

/** Every person field, which member column it maps to, and which roles see it. */
const memberFieldDefs: MemberFieldDef[] = [
  // Team Leaders are added here too, after the payment, as some countries do not know them earlier (IOL Board, 21 Dec
  // 2026); a national representative who leads a team is added from Team and observers.
  { key: 'role', label: 'Role', value: '', kind: 'select', roles: ['contestant', 'observer', 'team_leader'], help: 'Contestant, observer or Team Leader. Each team has one Team Leader.' },
  { key: 'teamId', label: 'Team assignment', value: '', kind: 'select', roles: ['contestant', 'team_leader'], help: 'Each team has four contestants.' },
  // No email for observers (IOL Board, 21 Dec 2026): the organisers write to the national representative only.
  // One name to type (meeting of 22 Dec 2026): the official name. The display and badge names copy it, greyed out,
  // unless their box is ticked. "Usually a first or preferred name" went (IOL Board, 21 Dec 2026).
  { key: 'officialName', label: OFFICIAL_NAME, value: '', help: 'As it should appear on certificates, in Latin letters (or Thai, Chinese, Japanese or Korean).' },
  { key: 'displayName', label: 'Display name', value: '', half: true, help: 'May appear on the IOL website and in the official programme.', follows: { field: OFFICIAL_NAME, tick: 'Use a different display name' } },
  { key: 'badgeName', label: 'Badge name', value: '', half: true, help: 'Printed large on the lanyard badge, in Latin letters (or Thai, Chinese, Japanese or Korean).', follows: { field: OFFICIAL_NAME, tick: 'Use a different badge name' } },
  // Thai nationals may use their Thai ID card instead (the professor, 30 Nov 2026): the same columns, other labels.
  { key: 'idDocument', label: 'Thai national', value: '', kind: 'checkboxes', optional: true, options: [THAI_ID] },
  // Before the number, which is checked against it; chosen from a list (the user, 22 Dec 2026).
  { key: 'passportNationality', label: 'Nationality (country)', value: '', kind: 'nationality', hideWhenThai: true, help: 'The country that issued the passport.' },
  { key: 'passportName', label: 'Passport name', value: '', half: true, help: 'Exactly as printed in the passport.', thai: { label: 'Name on Thai ID card', help: 'In English, exactly as printed on the card.' } },
  { key: 'passportNumber', label: 'Passport number', value: '', kind: 'id-number', half: true, help: 'Letters and digits, as printed.', thai: { label: 'Thai ID card number', help: 'The 13 digits on the card.' } },
  { key: 'dateOfBirth', label: 'Date of birth', value: '', kind: 'date' },
  // The phone for the IOL 2027 WhatsApp groups (IOL Board, 21 Dec 2026): everyone but contestants.
  { key: 'mobileWhatsapp', label: 'Phone (WhatsApp)', value: '', kind: 'tel', roles: ['team_leader', 'observer', 'jury', 'volunteer'], help: 'Choose the country, then enter the number. Used to add them to the IOL 2027 WhatsApp groups.' },
  { key: 'examLanguage', label: 'Individual contest language', value: '', kind: 'select', roles: ['contestant'] },
  // Right after the language, as in RegSy (IOL Board, 21 Dec 2026): Yes or No, then what they need.
  { key: 'contestAccessNeeds', label: ACCESS_ANSWER, value: '', kind: 'radio', options: ['No', 'Yes'], roles: ['contestant'] },
  { key: 'contestAccessNotes', label: ACCESS_DETAILS, value: '', kind: 'textarea', roles: ['contestant'], help: 'What the student needs during the contests.' },
  { key: 'genderForRoomAllocation', label: 'Gender for room allocation', value: '', kind: 'select', help: genderHelp, helpList: genderHelpList },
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
  // No emergency contact (IOL Board, 21 Dec 2026): everyone's at IOL is their Team Leader.
]

/** Whose record this is: the account holder's own (a jury member or volunteer), or someone in the delegation. */
export const isSelf = (role: MemberRole) => role === 'jury' || role === 'volunteer'
/** A jury member or a volunteer registering themselves, rather than a country's delegation. */
export const isPersonal = (data: DelegationData) => (data.delegation.kind ?? 'country') !== 'country'
/** Everyone who travels: a jury member, their observer or a volunteer who lives in Thailand comes on their own (1 Jan 2027). */
export const travellers = (data: DelegationData) => data.members.filter((m) => !m.livesInThailand)
/** A volunteer who submitted before they were asked whether they live in Thailand, when flights were optional for them. */
export const tripsNotAsked = (data: DelegationData) => data.delegation.kind === 'volunteer' && data.delegation.registrationStatus !== 'draft' && !data.travelRecords.length
/** One person with an arrival and a departure of their own: who is on a trip is never in question. */
const travelsAlone = (data: DelegationData) => isPersonal(data) && travellers(data).length <= 1
/** Past its closing date, for whoever has it open: the organisers can still change it from the back office. */
export const isClosed = (data: DelegationData, what: 'languages' | 'people' | 'travel') => Boolean(!data.organiser && data.event[`${what}Locked`])
const languageHelp = (data: DelegationData, what: string) => (isClosed(data, 'languages')
  ? `Contest languages could be changed until ${longDate(data.event.languageLock)}. To change it now, email the organisers.`
  : data.event.languagesLocked ? `${what} Closed to countries on ${longDate(data.event.languageLock)}; you can still change it for them.`
  : `${what} You can change it until ${longDate(data.event.languageLock)}.`)

/** The national representative's own Team Leader record, which Team and observers adds and places in a team. */
export const isOwnLeader = (member: Partial<Member> & { role: MemberRole }, data: DelegationData) => member.role === 'team_leader'
  && Boolean(member.email) && member.email!.toLowerCase() === data.delegation.teamLeaderEmail.toLowerCase()

function memberDefs(role: MemberRole, data: DelegationData, own = false) {
  const country = (data.delegation.kind ?? 'country') === 'country'
  return memberFieldDefs
    // The role of the national representative's own Team Leader record, of a jury member's or volunteer's own record,
    // and of a jury member's observer is fixed, and so is the team the national representative leads.
    .filter((def) => (!def.roles || def.roles.includes(role)) && !(def.key === 'role' && (!country || own || isSelf(role))) && !(def.key === 'teamId' && own))
    .map((def): MemberFieldDef => {
      if (def.key === 'examLanguage') return { ...def, disabled: isClosed(data, 'languages'), help: languageHelp(data, 'The language of their individual contest paper. Not in the list? Email the organisers.') }
      if (def.key === 'diet') return { ...def, options: data.options.diets.filter((d) => d !== NO_DIET) }
      if (def.key === 'dateOfBirth') return { ...def, ...birthRange(role), half: !country, help: birthHelp[role] ?? (country ? undefined : 'As in the passport, or on the Thai ID card.') }
      if (def.key === 'teamId' && role === 'team_leader') return { ...def, help: 'The team they lead. Each team has one Team Leader.' }
      if (def.key === 'genderForRoomAllocation' && !country) return { ...def, ...genderHelpForOne(isSelf(role)) }
      if (def.key === 'passportNationality') return { ...def, half: !country, home: country ? data.delegation.countryTerritory : undefined }
      if (def.key === 'mobileWhatsapp') return { ...def, home: country ? data.delegation.countryTerritory : undefined, ...(isSelf(role) ? { help: 'Choose the country, then enter the number. Used to add you to the IOL 2027 WhatsApp groups.' } : {}) }
      return def
    })
}

export function personFields(member: Partial<Member> & { role: MemberRole }, data: DelegationData): Field[] {
  const own = isOwnLeader(member, data)
  // Each team has one Team Leader: a team that has one already cannot take another.
  const ledBy = (teamId: string) => data.members.find((m) => m.role === 'team_leader' && m.teamId === teamId && m.id !== member.id)
  const taken = Object.fromEntries(data.teams.filter((t) => ledBy(t.id)).map((t) => [t.name, `led by ${ledBy(t.id)!.displayName}`]))
  const allLed = data.teams.length > 0 && data.teams.every((t) => ledBy(t.id))
  return memberDefs(member.role, data, own).map((def) => {
    const diet = member.diet ?? []
    const hasNeeds = diet.some((d) => d !== NO_DIET)
    let value = def.key === 'hasDiet' ? (!diet.length ? '' : hasNeeds ? 'Yes' : 'No') : String(member[def.key] ?? '')
    if (def.key === 'role') value = roleToLabel[member.role]
    if (def.key === 'teamId') value = data.teams.find((t) => t.id === member.teamId)?.name ?? ''
    if (def.key === 'diet') value = diet.filter((d) => d !== NO_DIET).join(', ')
    if (def.key === 'idDocument') value = member.idDocument === 'thai_id' ? THAI_ID : ''
    if (def.key === 'contestAccessNeeds') value = member.contestAccessNeeds === true ? 'Yes' : member.contestAccessNeeds === false ? 'No' : ''
    const options = def.key === 'teamId' ? data.teams.map((t) => t.name) : def.key === 'role' ? ['Contestant', 'Observer', 'Team Leader']
      : def.key === 'examLanguage' ? languageOptions(value) : def.options
    const { key: _key, roles: _roles, ...field } = def
    // Same as the official name, or, on a record with no official name yet, the same as its display name.
    if (field.follows) {
      const same = member.officialName || member.displayName || ''
      const own = Boolean(value) && value !== same
      return { ...field, value: own ? value : same, follows: { ...field.follows, own } }
    }
    if (def.key === 'role' && allLed && member.role !== 'team_leader') return { ...field, value, options, unavailable: { 'Team Leader': 'each team has its Team Leader' } }
    if (def.key === 'teamId' && member.role === 'team_leader') return { ...field, value, options, unavailable: taken }
    // The food details box stays greyed out until "Other" or an allergy is ticked (meeting of 24 Nov 2026), so nothing
    // stray is typed there; Workspace opens it as the boxes are ticked. With an allergy it is required, not optional.
    if (def.key === 'foodAllergyNotes') return { ...field, value, options, hidden: !hasNeeds, disabled: !needsFoodDetails(diet), optional: !needsFoodDetails(diet) }
    if (def.key === 'diet') return { ...field, value, options, hidden: !hasNeeds }
    if (def.key === 'contestAccessNotes') return { ...field, value, options, hidden: member.contestAccessNeeds !== true }
    return { ...field, value, options }
  })
}

/** Required details that are still empty, as the server checks them (server/lib.js missingMemberDetails). */
export function missingPersonFields(member: Partial<Member> & { role: MemberRole }, data: DelegationData) {
  const gaps = memberDefs(member.role, data, isOwnLeader(member, data))
    .filter((def) => !def.optional && !def.follows && def.key !== 'diet' && def.key !== 'hasDiet' && def.key !== 'contestAccessNotes' && !(def.hideWhenThai && member.idDocument === 'thai_id') && !String(member[def.key] ?? '').trim())
    .map((def) => (member.idDocument === 'thai_id' && def.thai ? def.thai.label : def.key === 'contestAccessNeeds' ? 'Contest accessibility' : def.label))
  const diet = member.diet ?? []
  if (!diet.length) gaps.push(DIET_ANSWER)
  else if (needsFoodDetails(diet) && !String(member.foodAllergyNotes ?? '').trim()) gaps.push('Food details')
  if (member.role === 'contestant' && member.contestAccessNeeds === true && !String(member.contestAccessNotes ?? '').trim()) gaps.push(ACCESS_DETAILS)
  if (ageProblem(member.role, member.dateOfBirth) && !gaps.includes('Date of birth')) gaps.push('Date of birth')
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

/** A person's name, with what tells them from someone else here of the same name: official name, role and team, or birthday. */
export const tellApart = (member: Member, data: DelegationData) => {
  const twins = data.members.filter((m) => m.id !== member.id && m.displayName === member.displayName)
  if (!twins.length) return member.displayName
  const place = (m: Member) => [roleToLabel[m.role], data.teams.find((t) => t.id === m.teamId)?.name].filter(Boolean).join(', ')
  const born = (m: Member) => (m.dateOfBirth ? `born ${longDate(m.dateOfBirth)}` : '')
  const official = (m: Member) => (m.officialName && m.officialName !== m.displayName ? m.officialName : '')
  const tell = [official, place, born].find((of) => of(member) && twins.every((m) => of(m) !== of(member))) ?? place
  return `${member.displayName} (${tell(member)})`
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

/** Above a jury member's or volunteer's own details: what they register as, and the address they sign in with. */
export const ownFacts = (role: MemberRole, data: DelegationData) => [
  { label: 'Registering as', value: roleToLabel[role] },
  { label: 'Account email', value: data.delegation.teamLeaderEmail },
]

export function personRecord(member: Member, data: DelegationData): PortalRecord {
  const missing = personGaps(member, data)
  const team = data.teams.find((t) => t.id === member.teamId)
  // Team Leaders' and observers' single rooms are chosen in Team and observers and copied here (the server's
  // syncSingleRooms), so the record shows the answer instead of asking again. Someone registering themselves answers in
  // Room, which comes after this page, so nothing is said about it here (the user, 1 Jan 2027).
  // The rooms set the amount paid, so they lock with the proof of payment: from then on only the organisers change them,
  // who read this page too and are not told to email themselves.
  const paid = !data.organiser && data.payments.some((p) => ['awaiting_review', 'approved', 'rejected'].includes(p.status))
  const room = member.role === 'contestant' || isPersonal(data) ? []
    : [{ label: 'Single room', value: member.roomTypePreference === 'single' ? 'Yes' : member.roomTypePreference === 'shared' ? 'No, shares a twin room' : 'Not chosen yet',
      help: !member.roomTypePreference ? 'Choose it in Team and observers.'
        : paid ? 'Chosen in Team and observers, and part of your payment. To change it, email the organisers.' : 'Chosen in Team and observers. Change it there.' }]
  // The national representative's own record: their role and team come from Team and observers.
  const role = isOwnLeader(member, data)
    ? [{ label: 'Role', value: `Team Leader${team ? `, ${team.name}` : ''}`, help: 'You, as chosen in Team and observers. Change it there.' }]
    : []
  // Same name as someone else here (testers' feedback, 14 Dec 2026): pointed out, not refused.
  const twins = sameNameAs(member, data.members)
  // A date of birth saved before the age rules (IOL Board, 21 Dec 2026) that does not meet them.
  const age = ageProblem(member.role, member.dateOfBirth)
  const notices = [
    age && `${age} Please check the date of birth.`,
    twins.length && `Same name as ${listNames(twins.map((m) => `${m.displayName} (${roleToLabel[m.role]})`))}. Please check this is not the same person entered twice. If they are two people with the same name, carry on.`,
  ].filter(Boolean)
  return {
    id: member.id,
    label: member.displayName,
    meta: `${roleToLabel[member.role]}${team && member.role !== 'observer' ? ` · ${team.name}` : ''}`,
    notice: notices.length ? notices.join(' ') : undefined,
    status: missing.length ? 'attention' : 'complete',
    issue: missing.length ? (missing.length === 1 ? `${missing[0]} missing` : `${missing.length} details missing`) : undefined,
    missing,
    facts: isSelf(member.role) ? ownFacts(member.role, data) : role.length || room.length ? [...role, ...room] : undefined,
    fields: personFields(member, data),
  }
}

/** Reads the person form back into member columns. Empty strings clear a value. */
export function personPayload(form: FormData, role: MemberRole, data: DelegationData, own = false) {
  const payload: Record<string, string | string[] | boolean | null> = {}
  for (const def of memberDefs(role, data, own)) {
    if (def.disabled) continue
    if (def.key === 'hasDiet') continue
    if (def.key === 'diet') { payload.diet = dietOf(form); continue }
    if (def.key === 'contestAccessNeeds') { const answer = String(form.get(ACCESS_ANSWER) ?? ''); payload.contestAccessNeeds = answer === 'Yes' ? true : answer === 'No' ? false : null; continue }
    // The details go only with Yes; with No, anything left there is cleared.
    if (def.key === 'contestAccessNotes' && String(form.get(ACCESS_ANSWER) ?? '') !== 'Yes') { payload.contestAccessNotes = null; continue }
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
      { label: 'Team Leader', value: leader?.displayName ?? 'Not added yet', help: leader ? undefined : 'Add them in People.' },
      { label: 'Contestants', value: contestants.join(', ') || 'None assigned yet', help: contestants.length ? undefined : 'Assign contestants to this team in People.' },
    ],
    fields: [
      // The Board's wording (26 Dec 2026).
      { label: 'Team name', value: team.name, help: 'It should be clear from the team name which country the team represents.' },
      { label: 'Team contest language', value: team.contestLanguage ?? '', kind: 'select', options: languageOptions(team.contestLanguage ?? ''), disabled: isClosed(data, 'languages'), help: languageHelp(data, 'One language for the whole team’s paper. Not in the list? Email the organisers.') },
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
/** The boxes that say who is on a trip. */
export const TRIP_PEOPLE = 'People on this trip'
/** How a new trip starts. Volunteers are expected before the organisers' pickup runs, so their arrival is their own way. */
export const usualTransport = (direction: 'arrival' | 'departure', data: DelegationData) => (direction === 'arrival' && data.options.travelWindow.arrivalFirst ? 'own' : 'organisers')

/** The days of the organisers' airport transfers: arrivals on the first hotel night, departures the day after the last (as on the server). */
export const transferDays = (event: { hotelFirstNight: string; hotelLastNight: string }) => {
  const after = new Date(`${event.hotelLastNight}T12:00:00Z`); after.setUTCDate(after.getUTCDate() + 1)
  return { arrival: event.hotelFirstNight, departure: after.toISOString().slice(0, 10) }
}

/** Whether a trip has what it needs: with the organisers' transfer, the airport, flight, date and time; on their own, the date and time. */
export const tripComplete = (trip?: TravelRecord) => Boolean(trip && trip.localDate && trip.localTime
  && (trip.transport === 'own' || (trip.travelPoint && trip.flightServiceNumber)))

/** What a trip still needs, by the names of its fields. */
export const missingTripFields = (direction: 'arrival' | 'departure', trip: Pick<TravelRecord, 'transport' | 'travelPoint' | 'flightServiceNumber' | 'localDate' | 'localTime'>) => [
  trip.transport !== 'own' && !trip.travelPoint && airportLabel(direction),
  trip.transport !== 'own' && !trip.flightServiceNumber && 'Flight number',
  !trip.localDate && 'Date', !trip.localTime && 'Time',
].filter((x): x is string => Boolean(x))

/**
 * One arrival or departure. `number` tells several trips in the same direction apart (Arrival 1, Arrival 2), and
 * `mode` is the transport chosen in the open form, which decides whether the airport and flight are asked.
 */
export function tripRecord(direction: 'arrival' | 'departure', trip: TravelRecord | undefined, data: DelegationData, number?: number, mode?: 'organisers' | 'own', id?: string): PortalRecord {
  const selfId = trip?.id ?? id ?? `new-${direction}`
  const { event, options } = data
  // The organisers' transfers run on one day each way, at several times (meeting of 15 Dec 2026): choosing the
  // transfer fixes the date, shown greyed out so the day is plain; your own way, any date.
  const transferDay = transferDays(event)[direction]
  // Volunteers are expected before the teams (IOL Board, 26 Dec 2026), when there is no airport pickup: an arrival of
  // theirs starts as their own way, and its dates begin earlier.
  const early = direction === 'arrival' ? options.travelWindow.arrivalFirst : undefined
  const window = { first: early ?? options.travelWindow.first, last: options.travelWindow.last }
  const transport = mode ?? trip?.transport ?? usualTransport(direction, data)
  // People are ticked by their record, never by name: two may share one, and a name with a comma in it was read as two
  // people and dropped from the trip (23 Dec 2026).
  const people = travellers(data)
  const nameOf = Object.fromEntries(people.map((m) => [m.id, tellApart(m, data)]))
  // Each person arrives once and leaves once: anyone already on another trip this way cannot be ticked here.
  const sameWay = data.travelRecords.filter((t) => t.direction === direction && t.id !== selfId).sort((a, b) => `${a.localDate}${a.localTime}${a.createdAt}`.localeCompare(`${b.localDate}${b.localTime}${b.createdAt}`))
  const unavailable: Record<string, string> = {}
  for (const m of people) {
    const other = sameWay.find((t) => t.memberIds.includes(m.id))
    if (other) unavailable[m.id] = `On ${direction === 'arrival' ? 'another arrival' : 'another departure'}${other.flightServiceNumber ? ` (${other.flightServiceNumber})` : ''}`
  }
  // A jury member and their observer usually travel together, so a new trip starts with both of them on it.
  const chosen = (trip?.memberIds ?? (isPersonal(data) ? people.map((m) => m.id).filter((id) => !unavailable[id]) : [])).filter((id) => nameOf[id] !== undefined)
  // Saved with the organisers' transfer before it ran on one day only: to be changed to your own way, or another date.
  const wrongDay = Boolean(trip && trip.transport === 'organisers' && trip.localDate && trip.localDate !== transferDay)
  // Saved before travel dates were kept within the Olympiad, 21 to 28 July 2027 (IOL Board, 21 Dec 2026).
  const outside = Boolean(trip?.localDate && (trip.localDate < window.first || trip.localDate > window.last))
  const complete = tripComplete(trip) && !wrongDay && !outside
  const missing = trip && !complete ? missingTripFields(direction, { ...trip, transport }) : []
  const shut = isClosed(data, 'travel')
  const changes = shut ? `Closed on ${longDate(event.travelDeadline)}: email the organisers to change a flight` : event.travelLocked ? `Closed on ${longDate(event.travelDeadline)}, except for the organisers` : `Open until ${longDate(event.travelDeadline)}`
  const own = transport === 'own'
  const emailed = Boolean(data.delegation.pickupEmailedAt && trip?.transport === 'organisers' && (trip.locPickupTime || trip.locTransportGroup))
  const replan = emailed && Boolean(trip?.planOutdated)
  const planned = emailed && !replan ? trip : undefined
  return {
    id: selfId,
    label: `${direction === 'arrival' ? 'Arrival' : 'Departure'}${number ? ` ${number}` : ''}`,
    meta: complete ? `${trip!.transport === 'own' ? 'Own way' : trip!.flightServiceNumber} · ${new Date(`${trip!.localDate}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}` : 'Add after booking',
    status: complete ? 'complete' : 'later',
    issue: wrongDay ? `Transfer runs on ${longDate(transferDay)} only` : outside ? `Date outside ${Number(window.first.slice(8))}–${Number(window.last.slice(8))} July` : trip && !complete ? 'Incomplete' : undefined,
    missing: missing.length ? missing : undefined,
    // The pickup the transport team planned, from the moment it is emailed (1 Jan 2027: it was only in the email before).
    facts: own ? [{ label: 'Changes', value: changes }] : [
      { label: direction === 'arrival' ? 'Pickup time' : 'Bus leaves the hotel', value: planned ? planned.locPickupTime?.slice(0, 5) ?? 'To follow' : 'Emailed once the buses are planned', help: replan ? 'Your flight changed after the pickup was planned. We email you the new time.' : undefined },
      { label: 'Bus', value: planned ? planned.locTransportGroup ?? 'To follow' : 'Assigned by the transport team' },
      { label: 'Meeting point', value: planned ? planned.locMeetingPointNote ?? 'To follow' : 'Emailed with the pickup time' },
      { label: 'Changes', value: changes },
    ],
    fields: [
      { label: transportLabel(direction), value: transportChoices[direction][own ? 1 : 0], kind: 'radio', options: transportChoices[direction], disabled: shut,
        help: direction === 'arrival'
          ? `The organisers meet flights at Suvarnabhumi (BKK) and Don Mueang (DMK) on ${longDate(transferDay)} only, at several times through the day. ${early ? 'Volunteers are expected before that day: to arrive earlier, choose your own way.' : 'Arriving on another day? Choose your own way.'}`
          : `The organisers take everyone to Suvarnabhumi (BKK) and Don Mueang (DMK) on ${longDate(transferDay)} only, at several times through the day. Leaving on another day? Choose your own way.` },
      // The airport and the flight first, then the date and time side by side (UX overhaul, 17 Dec 2026).
      // On your own way they are hidden rather than gone, so changing your mind keeps what was typed.
      ...[
        { label: airportLabel(direction), hidden: own, value: trip?.travelPoint && options.airports.includes(trip.travelPoint) ? trip.travelPoint : '', kind: 'select' as const, options: options.airports, disabled: shut },
        // The flight that lands in or leaves Bangkok (IOL Board, 21 Dec 2026), not an earlier or later connection.
        { label: 'Flight number', hidden: own, value: trip?.flightServiceNumber ?? '', disabled: shut,
          help: direction === 'arrival' ? 'The last leg of the journey: the flight that lands in Bangkok. For example TG 661.' : 'The first leg of the journey: the flight that leaves Bangkok. For example TG 660.' },
      ],
      { label: 'Date', value: own ? trip?.localDate ?? '' : transferDay, kind: 'date', half: true, min: window.first, max: window.last, disabled: shut || !own,
        help: own ? `The day you ${direction === 'arrival' ? 'reach the hotel' : 'leave the hotel'}, from ${Number(window.first.slice(8))} to ${Number(window.last.slice(8))} July 2027.` : `Fixed: the organisers’ ${direction === 'arrival' ? 'pickup' : 'drop-off'} runs on this day only.` },
      { label: 'Time', value: trip?.localTime?.slice(0, 5) ?? '', kind: 'time', half: true, disabled: shut,
        help: own ? `About when you ${direction === 'arrival' ? 'reach the hotel' : 'leave the hotel'}, Bangkok time.` : `Bangkok local time when the flight ${direction === 'arrival' ? 'lands' : 'leaves'}.` },
      ...(travelsAlone(data) ? [] : [{ label: TRIP_PEOPLE, value: chosen.join(','), kind: 'checkboxes' as const, options: people.map((m) => m.id), optionLabels: nameOf, unavailable, disabled: shut,
        help: 'Everyone travelling together. Anyone on a different flight goes on a trip of their own.' }]),
    ],
  }
}

/** Who a trip's form says is on it. Someone on their own is not asked: it is their trip. */
export const peopleOnTrip = (form: FormData, data: DelegationData) => {
  const ids = form.getAll(TRIP_PEOPLE).map(String)
  return travellers(data).filter((m) => travelsAlone(data) || ids.includes(m.id)).map((m) => m.id)
}

export function tripPayload(form: FormData, direction: 'arrival' | 'departure', data: DelegationData) {
  const own = String(form.get(transportLabel(direction)) ?? '') !== transportChoices[direction][0]
  return {
    direction,
    transport: own ? 'own' : 'organisers',
    travelPoint: own ? null : String(form.get(airportLabel(direction)) ?? '') || null,
    flightServiceNumber: own ? (null as string | null) : String(form.get('Flight number') ?? '').trim() || null,
    // With the organisers the date is fixed, and its greyed-out field is not sent.
    localDate: own ? String(form.get('Date') ?? '') || null : transferDays(data.event)[direction],
    localTime: String(form.get('Time') ?? '') || null,
    peopleIds: peopleOnTrip(form, data),
  }
}
