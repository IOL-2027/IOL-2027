// The national representative's registration workspace: a step rail on the left and one step at a time on the right. The last
// step, Submit, shows where every step stands and is where the registration is submitted.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent, type ReactNode, type UIEvent } from 'react'
import { ArrowLeft, ArrowRight, BedDouble, Bus, CalendarClock, Check, CheckCheck, CircleAlert, Clock, Copy, Download, FileText, Info, Lock, Mail, Plus, Send, Upload, UserPlus, X } from 'lucide-react'
import { api, ApiError, type DelegationData, type DelegationKind, type EmailsData, type Member, type SentEmail, type TravelRecord } from './api'
import { mail, personFieldGroups, sections, type Field, type PortalRecord, type Section, type SectionId } from './portalData'
import { ConsentStep, consentDone, consentFiles, consentUnanswered, guardianSigns } from './ConsentStep'
import { ReviewSummary } from './ReviewStep'
import { ACCESS_ANSWER, ACCESS_DETAILS, consentFor, DIET_ANSWER, DIET_LIST, dietOf, isClosed, isOwnLeader, listNames, missingPersonFields, missingTripFields, needsFoodDetails, OFFICIAL_NAME, ownFacts, ownNameKey, peopleOnTrip, personFields, roleFromLabel, sameNameAs, tellApart, personPayload, personRecord, photoFor, teamRecord, transferDays, transportChoices, transportLabel, travellers, TRIP_PEOPLE, tripComplete, tripPayload, tripRecord, tripsNotAsked, usualTransport } from './live'
import { DetailsFirst, ObserverCard, RecordTabs, ResidenceCard } from './OnePerson'
import { FeeTable, InvoiceDetails, isPaidFor, SelfSetup, TeamSetup, UnsavedNote, invoiceProblems, readInvoices, usd, type SetupBody } from './SetupForms'
import { openReceipt } from './invoice'
import { PhotoField } from './PhotoField'
import { numberProblem } from './identity'
import { SavePill } from './SavePill'
import { RecordList } from './RecordList'
import { Alert, Card, Chip, EmailName, Facts, FieldControl, Handoff, PageHead, focusFirstError, longDate, messageOf, slug, unsavedWork } from './ui'

// "attention": saved, but something in it is missing since (a person's details, the stay dates), or a proof of payment
// Finance returned.
type StepStatus = 'done' | 'pending' | 'attention' | 'todo' | 'locked' | 'info' | 'waiting' | 'after'
const statusLabel: Record<StepStatus, string> = {
  done: 'Done', pending: 'Awaiting verification', attention: 'Something to finish', todo: 'To do', locked: 'Opens after payment', info: 'Read first', waiting: 'After the steps above', after: 'After you submit',
}
const paymentLabel: Record<string, string> = {
  none: 'Payment: invoice details not saved yet', awaiting_proof: 'Payment: waiting for proof', awaiting_review: 'Payment: awaiting verification',
  approved: 'Payment approved', rejected: 'Payment: proof returned', refunded: 'Payment refunded',
}

// The payment after the proof is in: uploaded, Finance's check, confirmed. Said in words for screen readers.
const progressWords = { done: 'done', current: 'in progress', problem: 'needs your attention', later: 'not yet' } as const
type PayStage = { key: string; state: keyof typeof progressWords; title: string; detail: ReactNode; action?: ReactNode }

function StatusMark({ status, number }: { status: StepStatus; number: number }) {
  if (status === 'done') return <span className="reg-mark is-done" aria-hidden="true"><svg viewBox="0 0 16 16"><path d="M3.5 8.5l3 3 6-7" /></svg></span>
  // Payment with its proof in, waiting for Finance: a clock until Finance confirms it (30 Nov 2026).
  if (status === 'pending') return <span className="reg-mark is-pending" aria-hidden="true"><Clock size={14} strokeWidth={2.4} /></span>
  if (status === 'locked') return <span className="reg-mark is-locked" aria-hidden="true"><Lock size={13} strokeWidth={2.4} /></span>
  if (status === 'info') return <span className="reg-mark is-info" aria-hidden="true"><Info size={13} strokeWidth={2.4} /></span>
  return <span className={`reg-mark is-${status}`} aria-hidden="true">{number}</span>
}

function recordChip(record: PortalRecord) {
  if (record.status === 'complete') return <span className="reg-chip is-ok"><Check size={13} strokeWidth={3} aria-hidden="true" />Complete</span>
  if (record.status === 'later') return <span className="reg-chip is-later"><Clock size={13} aria-hidden="true" />{record.issue ?? 'Later'}</span>
  return <span className="reg-chip is-attention"><CircleAlert size={13} aria-hidden="true" />{record.issue ?? 'Needs attention'}</span>
}

/** Records not saved yet have ids starting "new-": a new person, a new trip, or the empty first trip of a direction. */
const isNew = (id: string) => id.startsWith('new-')
/** A jury member's or volunteer's own details before they are first saved, and their observer's: always there to fill in. */
const OWN_NEW = 'new-self'
const OBSERVER_NEW = 'new-observer'
/** A form's text values (files left out), kept for a record whose changes are not saved yet. */
type Draft = [string, string][]
const formOf = (entries: Draft) => { const form = new FormData(); entries.forEach(([k, v]) => form.append(k, v)); return form }
/**
 * The fields an answer in the same form opens, closes or greys out. This is the only place that decides it: when a form
 * also switched them by hand, the "required" mark drew them again and shut the box just opened (23 Dec 2026).
 */
type Opens = Record<string, Pick<Field, 'hidden' | 'disabled' | 'optional'>>
function opensOf(form: FormData, fields: Field[]): Opens {
  // A question the form does not ask yet (someone just made a contestant) keeps its saved answer.
  const yes = (label: string) => String(form.get(label) ?? fields.find((f) => f.label === label)?.value ?? '') === 'Yes'
  const food = yes(DIET_ANSWER)
  const details = needsFoodDetails(dietOf(form))
  return {
    [DIET_LIST]: { hidden: !food },
    'Food details': { hidden: !food, disabled: !details, optional: !details },
    [ACCESS_DETAILS]: { hidden: !yes(ACCESS_ANSWER) },
  }
}
/** A record's fields as last typed in, before they are saved. */
function withDraft(record: PortalRecord, entries: Draft | undefined, people: boolean): PortalRecord {
  if (!entries) return record
  const form = formOf(entries)
  const opens = opensOf(form, record.fields)
  const fields = record.fields.map((f) => {
    if (opens[f.label]) return { ...f, ...opens[f.label], value: f.kind === 'checkboxes' ? form.getAll(f.label).map(String).join(', ') : form.has(f.label) ? String(form.get(f.label)) : f.value }
    if (f.disabled) return f
    if (f.follows) return form.has(f.label) ? { ...f, value: String(form.get(f.label)), follows: { ...f.follows, own: form.has(ownNameKey(f.label)) } } : f
    if (f.kind === 'checkboxes') return { ...f, value: form.getAll(f.label).map(String).join(', ') }
    if (f.kind === 'radio') return { ...f, value: String(form.get(f.label) ?? f.value) }
    return form.has(f.label) ? { ...f, value: String(form.get(f.label)) } : f
  })
  const name = people ? String(form.get('Display name') ?? '').trim() : ''
  return { ...record, fields, label: name || record.label }
}
/** A save that failed for a reason the person can fix in the form, shown on the field. */
class SaveProblem extends Error { constructor(message: string, readonly field?: string) { super(message) } }
const dayOf = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })
/** A field's name, or what is wrong with a record, inside a sentence. */
const inSentence = (words: string) => (/^(Thai|T-shirt)/.test(words) ? words : words.charAt(0).toLowerCase() + words.slice(1))
/** The step each email is about, for "Since your last visit" and "Emails we sent you" (29 Nov 2026). */
const emailStep: Record<string, SectionId> = {
  payment_proof_received: 'payment', payment_proof_returned: 'payment', payment_confirmed: 'payment', reminder_early_bird: 'payment',
  registration_submitted: 'submit', reminder_registration_end: 'payment', consent_forms: 'consent', consent_forms_again: 'consent',
  badges_issued: 'badges', badges_updated: 'badges', pickup_schedule: 'travel', reminder_travel: 'travel', reminder_people: 'people', reminder_languages: 'teams',
}
// Trips in date and time order; undated ones last, and trips at the same time in the order they were added.
const tripOrder = (t: TravelRecord) => `${t.localDate ?? '9999'}${t.localTime ?? ''}${t.createdAt ?? ''}`
// Room requests go to the welfare team as free text, as the IOL Host's Handbook (6.2.2) asks registration to allow.
const welfareNoteLabel = 'Room requests and anything else the welfare team should know'

/** The step-by-step guide on the website for whoever is registering (src/guides). */
const guideOf: Record<DelegationKind, string> = { country: '/docs/national-representatives', jury: '/docs/jury', volunteer: '/docs/volunteers' }

/**
 * The steps of a jury member or volunteer, who register only themselves. Their own details come first, with their name
 * (and a jury member's observer), then their room, and Payment only when they owe something (an observer or a single
 * room). There is no Teams step. Until 1 Jan 2027 the room came first and asked the name too, so it was typed twice.
 */
const personalSteps: SectionId[] = ['start', 'people', 'setup', 'payment', 'travel', 'welfare', 'consent', 'submit', 'badges']
function personalStep(s: Section, kind: DelegationKind, observer: boolean): Section {
  const jury = kind === 'jury'
  if (s.id === 'start') return { ...s, intro: 'Registration happens in a few short steps. You can stop at any point and come back later.' }
  if (s.id === 'people') return { ...s, title: 'Your details', intro: `Your name, passport (or Thai ID card) and personal details, and your photo.${jury ? ' If you bring an observer, their details go here too.' : ''} Press Save changes to save everything on this page.` }
  if (s.id === 'setup') return { ...s, title: 'Room', intro: `Whether you need a hotel room, and whether you would like one to yourself.${jury ? ' This sets anything you pay, with your observer if you bring one.' : ' Only a single room has a fee.'}` }
  // Someone who lives in Thailand comes on their own, as the organisers meet people at the airport only (1 Jan 2027).
  if (s.id === 'travel') return { ...s, intro: `Whether you live in Thailand. If you do not, your arrival and your departure, added once your flights are booked: both are needed, even if you make your own way to the hotel.${jury ? '' : ' Volunteers are expected before the teams, who arrive on 21 July 2027: the organisers will confirm your day by email.'}` }
  if (s.id === 'welfare') return { ...s, intro: 'Check what the organisers will work from, built from Your details, Room and Travel, and add any requests.' }
  if (s.id === 'consent') return { ...s, title: observer ? s.title : 'Consent form', intro: `A signed form about the photos, videos and personal data of IOL 2027${observer ? ', one for you and one for your observer, then a tick for each answer.' : ', then a tick for your answer.'}` }
  if (s.id === 'submit') return { ...s, intro: 'Where every step stands, and anything still missing. Once the steps above are done, you submit here.' }
  if (s.id === 'badges') {
    return {
      ...s, title: observer ? s.title : 'Badge and check-in', intro: `${observer ? 'You and your observer each get a QR badge of your own.' : 'You get a QR badge of your own.'} Staff scan it on arrival and at event checkpoints.`,
      facts: s.facts?.map((f) => (f.label === 'When badges are issued' ? { label: observer ? f.label : 'When your badge is issued', value: f.value, help: `Registration submitted, any payment confirmed, and your arrival and departure added (or that you live in Thailand). You get an email with ${observer ? 'both badges as PDFs, exactly as they' : 'your badge as a PDF, exactly as it'} will be printed, and ${observer ? 'new ones' : 'a new one'} the next morning whenever a name or QR changes.` } : f)),
    }
  }
  return s
}
/** The steps a registration has. */
function stepsFor(kind: DelegationKind, owes: boolean, observer: boolean) {
  const all: Section[] = kind === 'country' ? sections
    : personalSteps.filter((id) => id !== 'payment' || owes).map((id) => personalStep(sections.find((s) => s.id === id)!, kind, observer))
  const main = all.filter((s) => !s.afterSubmission)
  // "Before you begin" is an introduction, not a step: the numbered steps run from the first step to Submit.
  return { all, main, numbered: main.filter((s) => s.id !== 'start'), after: all.filter((s) => s.afterSubmission), required: all.filter((s) => s.required) }
}
/**
 * Everyone in one order across People, Travel, Review and Consent: team by team (A before B), each Team Leader before
 * the team's contestants; then contestants not in a team yet, and the observers; a jury member before the observer they
 * bring; then as they were added (meeting of 15 Dec 2026).
 */
const roleRank: Record<string, number> = { team_leader: 0, contestant: 1, jury: 2, volunteer: 2, observer: 3 }
const teamRankOf = (data: DelegationData, m: Member) => {
  const i = data.teams.findIndex((t) => t.id === m.teamId)
  return m.role === 'team_leader' || m.role === 'contestant' ? (i < 0 ? 50 : i) : 100
}
function sortMembers(data: DelegationData): DelegationData {
  const members = data.members.map((m, i) => ({ m, i }))
    .sort((a, b) => teamRankOf(data, a.m) - teamRankOf(data, b.m) || (roleRank[a.m.role] ?? 9) - (roleRank[b.m.role] ?? 9) || a.i - b.i)
    .map(({ m }) => m)
  return { ...data, members }
}
/** The People list's headings: the team's name, then "Not in a team yet" and "Observers". */
const peopleInOrder = (data: DelegationData) => data.members.map((member) => {
  const rank = teamRankOf(data, member)
  return { member, group: rank < 50 ? data.teams[rank].name : rank === 50 ? 'Not in a team yet' : member.role === 'observer' ? 'Observers' : undefined }
})
// Something owed: always for a country; for a jury member or volunteer, an amount due (an observer or a single room) or a
// payment already with Finance. An unpaid invoice whose total went back to 0 does not count.
const owesFor = (data: DelegationData) => (data.delegation.kind ?? 'country') === 'country' || data.fees.total > 0
  || data.payments.some((p) => ['awaiting_review', 'approved'].includes(p.status))
/** Parts of a step folded away once they are done with (Payment's parts 1 to 3 once the proof is in), to open again on demand. */
/** A notice the organisers write in Dates and notices: each line a paragraph, lines starting "- " a list. */
function NoticeText({ text }: { text: string }) {
  const blocks: ({ list: false; line: string } | { list: true; items: string[] })[] = []
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line) continue
    const item = /^[-•]\s+(.*)$/.exec(line)
    const last = blocks[blocks.length - 1]
    if (item && last?.list) last.items.push(item[1])
    else if (item) blocks.push({ list: true, items: [item[1]] })
    else blocks.push({ list: false, line })
  }
  return <>{blocks.map((b, i) => (b.list ? <ul key={i} className="reg-notice-list">{b.items.map((t) => <li key={t}>{t}</li>)}</ul> : <p key={i}>{b.line}</p>))}</>
}

function Fold({ folded, summary, children }: { folded: boolean; summary: string; children: ReactNode }) {
  return folded ? <details className="reg-fold"><summary>{summary}</summary><div className="reg-cards">{children}</div></details> : <>{children}</>
}
const kindNoun: Record<DelegationKind, string> = { country: 'National representative', jury: 'Jury member', volunteer: 'Volunteer' }
const sizeOf = (bytes: number) => (bytes >= 1e6 ? `${(bytes / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1e3))} KB`)
/**
 * Someone, or a trip, just taken off the list. `fresh` is one that was never saved, so there is nothing to delete;
 * `open`, `edited` and `draft` are what Undo puts back.
 */
type Removal = { what: 'person' | 'trip'; id: string; name: string; open: boolean; edited: boolean; draft?: Draft; fresh?: 'person' | 'arrival' | 'departure' }
const removalPath = ({ what, id }: Removal) => (what === 'person' ? `/api/registration/members/${id}` : `/api/registration/travel/${id}`)

type StaffView = { roleLabel: string; onBack: () => void }

/**
 * One delegation's registration, step by step. Team Leaders see their own; registration admins open
 * any country's from the back office (staff), and every change is recorded under their name.
 */
export default function Workspace({ delegationId, onSessionEnd, onName, staff, session }: {
  delegationId: string; onSessionEnd: () => void; staff?: StaffView; session?: ReactNode
  /** The name of whoever registers, once it is saved or changed, so the page header greets them by it. */
  onName?: (name: string) => void
}) {
  const [data, setData] = useState<DelegationData | null>(null)
  const organiser = Boolean(staff)
  const [loadError, setLoadError] = useState('')
  const [activeId, setActiveId] = useState<SectionId>('start')
  const [selected, setSelected] = useState<Partial<Record<SectionId, string>>>({})
  const [recordOpen, setRecordOpen] = useState(false)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  // The day of the bank transfer, asked with the proof's first files: it sets the fee tier (meeting of 15 Dec 2026).
  const [transferDate, setTransferDate] = useState('')
  const [sectionError, setSectionError] = useState<ReactNode>(null)
  const [savedNote, setSavedNote] = useState('')
  const [busy, setBusy] = useState(false)
  // Said at the top of the step just opened: a step saved (ok), or one left unfinished (warn).
  const [infoNote, setInfoNote] = useState<{ tone: 'ok' | 'warn'; text: string } | null>(null)
  // The transport chosen in each trip form, which decides whether its airport and flight are asked.
  const [tripModes, setTripModes] = useState<Record<string, 'organisers' | 'own'>>({})
  // The role chosen in each open person form, which decides the fields it asks (IOL Board, 21 Dec 2026: an observer
  // was still asked a contest language after the role was changed, until the form was saved).
  const [personRoles, setPersonRoles] = useState<Record<string, Member['role']>>({})
  // The date typed in an open trip, which decides whether the organisers' transfer can be chosen.
  // People, Teams and Travel keep each record's changes until "Save changes" saves the whole step (25 Nov 2026), so
  // records can be filled in any order and several people or trips added before saving. Keys are "step:record id".
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const [edited, setEdited] = useState<string[]>([])
  const [newPeople, setNewPeople] = useState<string[]>([])
  const [newTrips, setNewTrips] = useState<{ id: string; direction: 'arrival' | 'departure' }[]>([])
  const newCount = useRef(0)
  const editorRef = useRef<HTMLFormElement>(null)
  // The two notices ticked on Submit: the royal reception's dress code and protocol, and travel insurance.
  const [acks, setAcks] = useState({ dressCode: false, insurance: false })
  const [navOpen, setNavOpen] = useState(false)
  const [copied, setCopied] = useState('')
  // Proof of payment files chosen but not sent yet: choosing a file no longer sends it straight away (UX overhaul,
  // 17 Dec 2026). They go with "Send proof for verification".
  const [stagedProof, setStagedProof] = useState<File[]>([])
  // The invoice details show as a short summary once saved, and open again with "Change the invoice details".
  const [invoiceOpen, setInvoiceOpen] = useState(false)
  // One action at a time: a second click while the first is still saving does nothing.
  const busyRef = useRef(false)
  // Forms with changes that are not saved yet, by their data-dirty-key: setup, invoice, welfare, record (the person,
  // team or trip being edited) and stay-note. Leaving one of them asks first, and so does closing the tab.
  const [dirty, setDirty] = useState<Record<string, true>>({})
  // A question before something that cannot be taken back: leaving unsaved changes, removing a person or a trip.
  // `save` saves the changes and then goes on; without it the filled button keeps the person here.
  const [ask, setAsk] = useState<{ title: string; text: ReactNode; go: string; onGo: () => void; save?: () => void; stay?: string } | null>(null)
  const askRef = useRef<HTMLDialogElement>(null)
  const stayRef = useRef<HTMLButtonElement>(null)
  const titleRef = useRef<HTMLHeadingElement>(null)
  const panelRef = useRef<HTMLElement>(null)
  const invoiceRef = useRef<HTMLFormElement>(null)
  const firstRender = useRef(true)
  const hasUnsaved = Object.keys(dirty).length > 0

  useEffect(() => {
    if (!hasUnsaved) return
    const warn = (event: BeforeUnloadEvent) => { if (leaving.current) return; event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [hasUnsaved])
  // Where to go once the open form is saved, when that was asked for on leaving it (the user, 22 Dec 2026).
  const exitTo = useRef<(() => void) | null>(null)
  // Set while leaving for another page on purpose, so the browser does not ask again.
  const leaving = useRef(false)
  // The dialog opens on its safe answer: showModal would otherwise focus the first button, which is the risky one.
  useEffect(() => {
    if (!ask || askRef.current?.open) return
    askRef.current?.showModal()
    stayRef.current?.focus()
  }, [ask])
  useEffect(() => {
    unsavedWork.current = hasUnsaved
    return () => { unsavedWork.current = false; unsavedWork.ask = undefined }
  }, [hasUnsaved])

  // The highlight behind the current step slides to the step just opened (UX overhaul, 17 Dec 2026).
  const railRef = useRef<HTMLElement>(null)
  const [glide, setGlide] = useState<{ transform: string; width: number; height: number } | null>(null)
  useLayoutEffect(() => {
    const rail = railRef.current
    if (!rail) return
    const measure = () => {
      const item = rail.querySelector<HTMLElement>('.reg-rail-item.is-current')
      const box = item?.getBoundingClientRect()
      const frame = rail.getBoundingClientRect()
      const next = box && box.height ? { transform: `translate(${box.left - frame.left}px, ${box.top - frame.top}px)`, width: box.width, height: box.height } : null
      setGlide((now) => (now && next && now.transform === next.transform && now.width === next.width && now.height === next.height) || (!now && !next) ? now : next)
    }
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(rail)
    return () => watch.disconnect()
  })

  // Whether everyone who can go on the open trip is ticked: "Tick everyone available" then offers to untick them
  // (feedback of 17 Dec 2026). The boxes are not React state, so this reads them after each render and each change.
  const [allTicked, setAllTicked] = useState(false)
  const everyoneTicked = () => {
    const boxes = [...(editorRef.current?.querySelectorAll<HTMLInputElement>(`input[name="${TRIP_PEOPLE}"]:not(:disabled)`) ?? [])]
    return boxes.length > 0 && boxes.every((box) => box.checked)
  }
  useLayoutEffect(() => { const now = everyoneTicked(); setAllTicked((was) => (was === now ? was : now)) })

  // The emails this registration was sent, and those sent since its own account last opened the portal (29 Nov 2026).
  // The first load takes the news and marks it seen; it then stays on the page until closed.
  const [mailData, setMailData] = useState<EmailsData | null>(null)
  const [news, setNews] = useState<SentEmail[]>([])
  const mailSeen = useRef(false)
  const refreshMail = useCallback(async () => {
    const got = await api<EmailsData>(`/api/registration/delegations/${delegationId}/emails`).catch(() => null)
    if (!got) return
    setMailData(got)
    if (mailSeen.current) return
    mailSeen.current = true
    // The same email twice in a day (the consent forms go again when someone is added) is said once.
    setNews(got.news.filter((e, i) => got.news.findIndex((o) => o.subject === e.subject && dayOf(o.sentAt) === dayOf(e.sentAt)) === i))
    api(`/api/registration/delegations/${delegationId}/emails/seen`, { method: 'POST' }).catch(() => undefined)
  }, [delegationId])
  const load = useCallback(async () => {
    const next = sortMembers(await api<DelegationData>(`/api/registration/delegations/${delegationId}`))
    setData({ ...next, organiser })
    void refreshMail()
    return next
  }, [delegationId, refreshMail, organiser])
  const savedName = data?.delegation.nationalRepresentativeName
  useEffect(() => { if (savedName) onName?.(savedName) }, [savedName, onName])

  // Removing a person or a trip takes them off the list at once, with Undo for a few seconds before they are deleted
  // (UX overhaul, 17 Dec 2026: it used to ask first). Leaving the step, any save, or closing the page deletes them
  // straight away.
  const [removal, setRemoval] = useState<Removal | null>(null)
  // In People, the team chosen in a form and not saved yet, to say at once when that team is full; the required answers
  // still empty in the open form; what its answers open, for as long as that form is on screen (a save leaves it there);
  // and, for the list, who to bring into view and which new record became which.
  const [picks, setPicks] = useState<Record<string, string>>({})
  const [gaps, setGaps] = useState<{ id: string; labels: string[] } | null>(null)
  const [opened, setOpened] = useState<{ form: HTMLFormElement; id: string; opens: Opens } | null>(null)
  const [revealed, setRevealed] = useState<{ id: string; n: number } | null>(null)
  const [savedFrom, setSavedFrom] = useState<Record<string, string>>({})
  const removalRef = useRef<{ item: Removal; timer: number } | null>(null)
  const undoRef = useRef<HTMLButtonElement>(null)
  const scrollTimer = useRef(0)
  const commitRemoval = useCallback(async () => {
    const pending = removalRef.current
    if (!pending) return
    window.clearTimeout(pending.timer)
    removalRef.current = null
    setRemoval(null)
    if (document.activeElement === undoRef.current) titleRef.current?.focus({ preventScroll: true })
    if (pending.item.fresh) return
    try {
      await api(removalPath(pending.item), { method: 'DELETE' })
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) { onSessionEnd(); return }
      setSectionError(`${pending.item.name} could not be removed: ${messageOf(e)}`)
    }
    await load().catch(() => undefined)
  }, [load, onSessionEnd])
  useEffect(() => {
    const flush = () => {
      const pending = removalRef.current
      if (!pending) return
      removalRef.current = null
      window.clearTimeout(pending.timer)
      if (pending.item.fresh) return
      void fetch(removalPath(pending.item), { method: 'DELETE', headers: { 'X-IOL-Request': '1' }, credentials: 'same-origin', keepalive: true }).catch(() => undefined)
    }
    window.addEventListener('pagehide', flush)
    return () => { window.removeEventListener('pagehide', flush); flush() }
  }, [])
  useEffect(() => { if (removal) undoRef.current?.focus() }, [removal])

  // Changes typed in People, Teams or Travel and not saved because the sign-in had ended (after 2 hours without
  // activity) are kept in this tab and put back once the person signs in again (recheck of 1 Dec 2026): they used to
  // be lost.
  const unsavedKey = `iol2027-unsaved-${delegationId}`
  const restoreUnsaved = (personal: boolean): boolean => {
    let kept: { step: SectionId; drafts: Record<string, Draft>; edited: string[]; newPeople: string[]; newTrips: { id: string; direction: 'arrival' | 'departure' }[]; selected?: string } | null = null
    try { kept = JSON.parse(sessionStorage.getItem(unsavedKey) ?? 'null'); sessionStorage.removeItem(unsavedKey) } catch { kept = null }
    if (!kept?.step || !kept.edited?.length) return false
    setActiveId(kept.step); setDrafts(kept.drafts ?? {}); setEdited(kept.edited); setNewPeople(kept.newPeople ?? []); setNewTrips(kept.newTrips ?? [])
    newCount.current = Math.max(0, ...[...(kept.newPeople ?? []), ...(kept.newTrips ?? []).map((t) => t.id)].map((id) => Number(id.split('-').pop()) || 0))
    if (kept.selected) { setSelected({ [kept.step]: kept.selected }); setRecordOpen(!personal) }
    setDirty((now) => ({ ...now, record: true }))
    setInfoNote({ tone: 'warn', text: 'You were signed out before your changes were saved. They are kept here: check them, then press Save changes.' })
    return true
  }

  const keepUnsaved = (step: SectionId, all: Record<string, Draft>, still: string[]) => {
    try { sessionStorage.setItem(unsavedKey, JSON.stringify({ step, drafts: all, edited: still, newPeople, newTrips, selected: selected[step] })) } catch { /* private mode: nothing kept */ }
  }

  // Opens the first unfinished step once the data arrives, unless the person has already picked a step.
  const navigated = useRef(false)
  useEffect(() => {
    let current = true
    load().then((d) => {
      if (!current) return
      const kind = d.delegation.kind ?? 'country'
      if (!navigated.current && restoreUnsaved(kind !== 'country')) { navigated.current = true; return }
      const { all: sections, required } = stepsFor(kind, owesFor(d), d.delegation.numberOfObservers > 0)
      const steps = new Set(d.delegation.completedSteps)
      const paid = d.payments[0] && ['awaiting_review', 'approved'].includes(d.payments[0].status)
      if (navigated.current) return
      // Links in emails open a given step, e.g. the portal address with ?step=travel.
      const requested = new URLSearchParams(window.location.search).get('step')
      if (requested && sections.some((s) => s.id === requested)) { navigated.current = true; setActiveId(requested as SectionId); return }
      // A first visit starts with "Before you begin". Anyone coming back opens the first step still to do, or Submit once
      // there is none; so does a submitted registration, and a link to the old Review step.
      if (d.delegation.registrationStatus !== 'draft' || requested === 'review') setActiveId('submit')
      else if (steps.size) setActiveId(required.find((s) => (s.id === 'payment' ? !paid : !steps.has(s.id) || (s.id === 'people' && kind !== 'country' && !d.members.some((m) => m.role === kind))))?.id ?? 'submit')
    }).catch((e) => { if (!current) return; if (e instanceof ApiError && e.status === 401) onSessionEnd(); else { console.error(e); setLoadError(messageOf(e)) } })
    return () => { current = false }
  }, [load, onSessionEnd])

  useEffect(() => {
    if (firstRender.current) { firstRender.current = false; return }
    // Removing someone closes the record and puts the cursor on Undo; leave it there.
    if (removalRef.current && document.activeElement === undoRef.current) return
    titleRef.current?.focus({ preventScroll: true })
    const top = panelRef.current?.getBoundingClientRect().top ?? 0
    if (top < 100 || top > window.innerHeight * 0.6) panelRef.current?.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  }, [activeId, recordOpen])

  const derived = useMemo(() => {
    if (!data) return null
    const d = data.delegation
    const kind = d.kind ?? 'country'
    const country = kind === 'country'
    const flow = stepsFor(kind, owesFor(data), d.numberOfObservers > 0)
    const steps = new Set(d.completedSteps)
    const payment = data.payments[0]
    const paymentDone = Boolean(payment && ['awaiting_review', 'approved'].includes(payment.status))
    // Once a proof of payment is in (with Finance, confirmed, or returned to be completed), People opens, and Team and
    // observers and the invoice details lock, because they set the amount paid. Submitting still needs a proof
    // Finance has not returned.
    const proofIn = paymentDone || payment?.status === 'rejected'
    // People, and Rooms and welfare, open with the proof, or from the start for a delegation the organisers opened early,
    // and for jury members and volunteers.
    const peopleOpen = proofIn || Boolean(d.peopleOpenEarly) || !country
    const submitted = d.registrationStatus !== 'draft'
    // People holds what Team and observers chose (IOL Board, 16 Nov 2026): four contestants for each team, the Team
    // Leaders named there, and the observers chosen; a jury member's observer. "Add person" stops when all are in.
    // Team Leaders are added in People too, one for each team (IOL Board, 21 Dec 2026).
    const leaderless = country ? data.teams.filter((t) => !data.members.some((m) => m.role === 'team_leader' && m.teamId === t.id)) : []
    const placesLeft = {
      contestant: country ? 4 * d.numberOfTeams - data.members.filter((m) => m.role === 'contestant').length : 0,
      team_leader: leaderless.length,
      observer: d.numberOfObservers - data.members.filter((m) => m.role === 'observer').length,
    }
    // New people fill the places left in order: contestants first, team by team, then Team Leaders, then observers. The
    // Role field changes that.
    const teamCounts = new Map(data.teams.map((t) => [t.id, data.members.filter((m) => m.role === 'contestant' && m.teamId === t.id).length]))
    const freeLeads = [...leaderless]
    // The role each new person will be saved with (a jury member's observer has no Role field to read it from).
    const newRoles: Record<string, Member['role']> = {}
    const newPersonRecords = newPeople.map((id, i): PortalRecord => {
      const role = personRoles[id] ?? (i < placesLeft.contestant ? 'contestant' : i < placesLeft.contestant + placesLeft.team_leader ? 'team_leader' : 'observer')
      newRoles[id] = role
      const team = role === 'contestant' ? data.teams.find((t) => (teamCounts.get(t.id) ?? 0) < 4) : role === 'team_leader' ? freeLeads.shift() : undefined
      if (team && role === 'contestant') teamCounts.set(team.id, (teamCounts.get(team.id) ?? 0) + 1)
      return withDraft({ id, label: 'New person', meta: 'Not saved yet', status: 'attention', issue: 'Not saved yet', group: 'Not saved yet', fields: personFields({ role, teamId: team?.id ?? null }, data) }, drafts[`people:${id}`], true)
    })
    // Someone registering themselves always has their own form open, and their observer's once they say they bring one.
    const own = country ? undefined : data.members.find((m) => m.role === kind)
    const toFillIn = (id: string, role: Member['role'], label: string, given?: string | null): PortalRecord => {
      newRoles[id] = role
      return withDraft({
        id, label, meta: 'To fill in', status: 'later', issue: 'To fill in', facts: role === 'observer' ? undefined : ownFacts(role, data),
        fields: personFields({ role, ...(given ? { officialName: given, displayName: given } : {}) }, data),
      }, drafts[`people:${id}`], true)
    }
    const ownRecords = !country && !own ? [toFillIn(OWN_NEW, kind, d.nationalRepresentativeName || 'About you', d.nationalRepresentativeName)] : []
    const observerRecords = !country && placesLeft.observer > 0 ? [toFillIn(OBSERVER_NEW, 'observer', 'Your observer')] : []
    // The trips as they stand with unsaved changes, so someone ticked on one trip shows as taken on the others.
    const ticked = (key: string, saved: string[]) => {
      const entries = drafts[key]
      return entries ? peopleOnTrip(formOf(entries), data) : saved
    }
    const tripData: DelegationData = { ...data, travelRecords: [
      ...data.travelRecords.map((t) => ({ ...t, memberIds: ticked(`travel:${t.id}`, t.memberIds) })),
      ...newTrips.map((t): TravelRecord => ({ id: t.id, direction: t.direction, memberIds: ticked(`travel:${t.id}`, []), travelPoint: null, flightServiceNumber: null, localDate: null, localTime: null, terminal: null })),
    ] }
    const records: Partial<Record<SectionId, PortalRecord[]>> = {
      teams: data.teams.map((t) => withDraft(teamRecord(t, data), drafts[`teams:${t.id}`], false)),
      // By team, A before B, each with its Team Leader first; then the observers (testers' feedback, 14 Dec 2026, and
      // the meeting of 15 Dec 2026: a Team B leader listed first read as Team B before Team A).
      people: [...ownRecords, ...peopleInOrder(data).map(({ member, group }) => withDraft({ ...personRecord(personRoles[member.id] ? { ...member, role: personRoles[member.id] } : member, data), group: country ? group : undefined }, drafts[`people:${member.id}`], true)), ...newPersonRecords, ...observerRecords],
      // Every arrival and departure saved, by date, then those added and not saved yet; an empty one to fill when a
      // direction has none. None at all when nobody travels: everyone here lives in Thailand, or is still to be added.
      travel: !country && !(own && travellers(data).length) ? [] : (['arrival', 'departure'] as const).flatMap((dir) => {
        const trips = data.travelRecords.filter((t) => t.direction === dir).sort((a, b) => tripOrder(a).localeCompare(tripOrder(b)))
        const added = newTrips.filter((t) => t.direction === dir).map((t) => t.id)
        const fresh = added.length || trips.length ? added : [`new-${dir}`]
        const several = trips.length + fresh.length > 1
        return [
          ...trips.map((t, i) => withDraft(tripRecord(dir, t, tripData, several ? i + 1 : undefined, tripModes[t.id], t.id), drafts[`travel:${t.id}`], false)),
          ...fresh.map((id, j) => withDraft(tripRecord(dir, undefined, tripData, several ? trips.length + j + 1 : undefined, tripModes[id], id), drafts[`travel:${id}`], false)),
        ]
      }),
    }
    return { d, kind, country, own, flow, steps, payment, paymentDone, proofIn, peopleOpen, submitted, records, placesLeft, newRoles }
  }, [data, drafts, newPeople, newTrips, tripModes, personRoles])

  // A step can leave the flow while it is open: Payment, when a jury member or volunteer takes back the single room or
  // the observer. The page then moves to the next step not yet done, rather than showing Payment under another step's
  // title (the professor, 30 Nov 2026).
  useEffect(() => {
    if (!derived || derived.flow.all.some((s) => s.id === activeId)) return
    setActiveId(derived.flow.main.find((s) => s.id !== 'start' && !derived.steps.has(s.id))?.id ?? 'submit')
  }, [derived, activeId])

  // Signing out, and the links out of the portal, ask the same question.
  const guardRef = useRef<(go: () => void) => void>((go) => go())
  useEffect(() => {
    if (!hasUnsaved) return
    unsavedWork.ask = (leave) => guardRef.current(leave)
    const onClick = (event: MouseEvent) => {
      const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[href]') : null
      if (!link || link.target === '_blank' || link.hasAttribute('download') || event.button || event.ctrlKey || event.metaKey || event.shiftKey || !/^https?:$/.test(link.protocol)) return
      if (link.origin === window.location.origin && (link.pathname === window.location.pathname || link.pathname.startsWith('/api/'))) return
      event.preventDefault(); event.stopPropagation()
      guardRef.current(() => { leaving.current = true; window.location.href = link.href })
    }
    document.addEventListener('click', onClick, true)
    return () => document.removeEventListener('click', onClick, true)
  }, [hasUnsaved])

  // The pill with Save shows only while the Save button under the form is off the screen.
  const [barInView, setBarInView] = useState(false)
  const watchSaveBar = useCallback((bar: HTMLDivElement | null) => {
    if (!bar) return
    const watch = new IntersectionObserver((seen) => setBarInView(seen[seen.length - 1].isIntersecting), { rootMargin: '0px 0px -40px' })
    watch.observe(bar)
    return () => { watch.disconnect(); setBarInView(false) }
  }, [])

  if (loadError || !data || !derived) {
    return <>
      <PageHead title={staff ? 'Registration' : 'Your registration'} session={session} />
      <div className="reg-shell wrap">
        {loadError ? <div className="reg-panel"><Alert>{loadError}</Alert></div> : <p className="reg-loading" role="status">{staff ? 'Loading the registration…' : 'Loading your registration…'}</p>}
      </div>
    </>
  }

  const { d, kind, country, own, flow, steps, payment, paymentDone, proofIn, peopleOpen, submitted, records, placesLeft, newRoles } = derived
  const { main, numbered, after, required } = flow
  const sectionList = flow.all
  const ev = data.event
  // A step counts as done once it is saved with Continue, or once everything in it is filled in (review of 27 Nov 2026:
  // a complete step left on "To do" because Continue was not pressed looked broken).
  const onTrip = (dir: 'arrival' | 'departure') => new Set(data.travelRecords.filter((t) => t.direction === dir).flatMap((t) => t.memberIds))
  // Everyone who travels needs an arrival and a departure. A jury member, their observer or a volunteer who lives in
  // Thailand comes on their own and needs neither (1 Jan 2027). Volunteers who submitted before that was asked, when
  // flights were optional for them, are left as they are.
  const riders = travellers(data)
  const askedNothing = tripsNotAsked(data)
  const everyoneOnTrips = askedNothing || riders.every((m) => onTrip('arrival').has(m.id) && onTrip('departure').has(m.id))
  const filledIn = (id: SectionId) => {
    if (id === 'teams') return data.teams.length > 0 && (records.teams ?? []).every((r) => r.status !== 'attention')
    if (id === 'people') return peopleOpen && data.members.length > 0 && placesLeft.contestant <= 0 && placesLeft.observer <= 0
      && (records.people ?? []).every((r) => isNew(r.id) || r.status !== 'attention')
    if (id === 'travel') return data.members.length > 0 && data.travelRecords.every((t) => tripComplete(t)) && everyoneOnTrips
    return false
  }
  // For one person, Your details needs their own record, and Travel an answer: trips, or living in Thailand.
  const answered = (id: SectionId) => country || (id === 'people' ? Boolean(own) : id === 'travel' ? Boolean(own) && everyoneOnTrips : true)
  const baseDone = (id: SectionId) => (id === 'payment' ? paymentDone : id === 'submit' ? submitted : id === 'consent' ? consentDone(data) : answered(id) && (steps.has(id) || filledIn(id)))

  /* still to do, by step ------------------------------------------- */
  // What a step needs beyond being saved: unfinished teams and people, stay dates, observers that match the fees.
  const todo: Partial<Record<SectionId, string[]>> = {}
  const needs = (step: SectionId, item: string) => { (todo[step] ??= []).push(item) }
  // Team and observers asks the national representative's name and whether they lead a team (12 Nov 2026). The other
  // Team Leaders are added in People, after the payment (IOL Board, 21 Dec 2026).
  if (country) {
    if (!d.nationalRepresentativeName) needs('setup', 'Enter the national representative’s name')
    if (d.representativeIsTeamLeader == null) needs('setup', 'Say whether you are also a Team Leader')
    // Each team brings four contestants and its Team Leader (IOL Board, 16 Nov and 21 Dec 2026).
    if (peopleOpen) for (const t of data.teams) {
      if (!data.members.some((m) => m.role === 'team_leader' && m.teamId === t.id)) needs('people', `${t.name}: add its Team Leader`)
      const n = data.members.filter((m) => m.role === 'contestant' && m.teamId === t.id).length
      if (n !== 4) needs('people', `${t.name}: ${n} of 4 contestants`)
    }
  }
  for (const id of ['teams', 'people'] as const) {
    (records[id] ?? []).filter((r) => r.status === 'attention' && !isNew(r.id)).forEach((r) => needs(id, r.id === own?.id ? r.issue ?? 'Something is missing' : `${r.label}: ${r.issue?.toLowerCase()}`))
  }
  // The steps by the names this registration shows: a jury member's are Your details and Room.
  const setupTitle = sectionList.find((s) => s.id === 'setup')?.title ?? 'Team and observers'
  const peopleTitle = sectionList.find((s) => s.id === 'people')?.title ?? 'People'
  const observerRecords = data.members.filter((m) => m.role === 'observer')
  const namedObservers = observerRecords.length
  if (namedObservers !== d.numberOfObservers && !country) {
    needs('people', namedObservers > d.numberOfObservers ? `${observerRecords.map((m) => m.displayName).join(', ')} is here, but “I am bringing an observer” is not ticked` : 'Fill in your observer’s details')
  } else if (namedObservers !== d.numberOfObservers) {
    // More observers in People than chosen (one taken off in the first step after being added, recheck of 30 Nov 2026):
    // remove the extra in People, or, before the proof of payment, choose the observer again. Once the proof is in, an
    // extra observer is removed in People, or added by the organisers.
    const extra = namedObservers > d.numberOfObservers
    const names = observerRecords.map((m) => m.badgeName || m.displayName).join(', ')
    const chosen = `${d.numberOfObservers} ${d.numberOfObservers === 1 ? 'observer' : 'observers'}`
    needs('people', extra && proofIn && !staff
      ? `Observers: ${chosen} paid for, ${namedObservers} in ${peopleTitle} (${names}). Remove the extra one in ${peopleTitle}, or email the organisers to add one`
      : extra
        ? `Observers: ${d.numberOfObservers ? chosen : 'none'} chosen in ${setupTitle}, but ${names} ${namedObservers === 1 ? 'is' : 'are'} in ${peopleTitle}. Remove ${namedObservers - d.numberOfObservers === 1 ? 'the extra one' : 'the extra ones'} in ${peopleTitle}, or choose the observer again in ${setupTitle}`
        : `Observers: ${chosen} chosen in ${setupTitle}, ${namedObservers} in ${peopleTitle} so far`)
  }
  // Everyone on an arrival and a departure, those who make their own way too (meeting of 24 Nov 2026).
  // With no trips at all too, as Submit on the server asks (release check, 29 Nov 2026).
  if (peopleOpen && !askedNothing) {
    for (const m of riders) {
      const gaps = (['arrival', 'departure'] as const).filter((dir) => !onTrip(dir).has(m.id))
      if (!gaps.length) continue
      const name = m.badgeName || m.displayName
      needs('travel', country ? `${name}: not on ${gaps.map((dir) => (dir === 'arrival' ? 'an arrival' : 'a departure')).join(' or ')}`
        : m.role === 'observer' ? `${name}: an arrival and a departure, or that they live in Thailand`
        : gaps.length === 2 ? 'Your arrival and departure, or that you live in Thailand' : `Your ${gaps[0]}`)
    }
  }
  // Consent forms: the signed forms uploaded and a tick for each person.
  if (peopleOpen && data.members.length) {
    const unanswered = consentUnanswered(data)
    const alone = !country && data.members.length === 1
    if (unanswered.length) needs('consent', alone ? 'Tick your answer' : `Tick the answer for ${unanswered.length === data.members.length ? 'each person' : unanswered.map((m) => m.badgeName || m.displayName).join(', ')}`)
    if (!consentFiles(data).length) needs('consent', alone ? 'Upload your signed form' : 'Upload the signed forms')
  }
  // Travel, Review and requests and Consent forms are built on People, so they are done only once People is complete
  // (audit of 30 Nov 2026: with two of eleven people entered, all three showed Done and flipped back as people were added).
  const peopleComplete = peopleOpen && baseDone('people') && !todo.people?.length
  const builtOnPeople = (id: SectionId) => id === 'travel' || id === 'welfare' || id === 'consent'
  const isDone = (id: SectionId) => baseDone(id) && (!builtOnPeople(id) || peopleComplete)
  const doneCount = required.filter((s) => isDone(s.id)).length
  const allRequiredDone = doneCount === required.length
  const ready = !submitted && allRequiredDone && !Object.values(todo).some((items) => items?.length)

  const statusOf = (s: Section): StepStatus => {
    // Before you begin is a guide, not a task: it keeps its information mark, so it never looks finished (30 Nov 2026).
    if (s.id === 'start') return 'info'
    // People, and the steps built from it (Review and requests, Consent forms), open once the proof of payment is uploaded.
    if ((s.id === 'people' || s.id === 'welfare' || s.id === 'consent') && !peopleOpen) return 'locked'
    if (s.id === 'payment' && payment?.status === 'rejected') return 'attention'
    // The representative's part is done once the proof is in, but the step is not finished until Finance confirms it.
    if (s.id === 'payment' && payment?.status === 'awaiting_review') return 'pending'
    if (isDone(s.id)) return todo[s.id]?.length ? 'attention' : 'done'
    if (s.id === 'submit') return ready ? 'todo' : 'waiting'
    if (s.afterSubmission) return submitted ? 'todo' : 'after'
    return 'todo'
  }
  const section = sectionList.find((s) => s.id === activeId) ?? sectionList[0]
  const status = statusOf(section)
  const locked = status === 'locked'
  // Payment is done on the representative's side once the proof is in; the label says where Finance is with it.
  const stepLabel = (s: Section, st = statusOf(s)) => (s.id === 'payment' && st === 'done' ? 'Confirmed'
    : s.id === 'payment' && st === 'attention' ? 'Proof returned'
    : s.id === 'start' ? (steps.size || submitted ? 'Read any time' : 'Read first')
    : st === 'todo' && builtOnPeople(s.id) && baseDone(s.id) ? `Saved; ${peopleTitle} first`
    : s.id === 'submit' ? (submitted ? 'Submitted' : ready ? 'Ready to submit' : statusLabel.waiting)
    : st === 'attention' ? attentionLabel(s.id, todo[s.id]!)
    : statusLabel[st])
  // What is left, in a few words beside the step (testers' feedback, 14 Dec 2026: "2 things to finish" said nothing).
  // The full list is in the step itself.
  function attentionLabel(id: SectionId, items: string[]): string {
    const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
    if (!country) return items.length === 1 && items[0].length <= 40 ? items[0] : `${items.length === 1 ? 'Something' : `${items.length} things`} to finish: open the step to see`
    if (id === 'people') {
      const unfinished = (records.people ?? []).filter((r) => r.status === 'attention' && !isNew(r.id)).length
      const parts = [
        placesLeft.contestant > 0 && count(placesLeft.contestant, 'contestant', 'contestants'),
        placesLeft.observer > 0 && count(placesLeft.observer, 'observer', 'observers'),
      ].filter(Boolean)
      const add = parts.length ? `${parts.join(' and ')} to add` : ''
      const finish = unfinished ? `${count(unfinished, 'person', 'people')} to finish` : ''
      if (add || finish) return [add, finish].filter(Boolean).join('; ')
    }
    if (id === 'teams') return `${count(items.length, 'contest language', 'contest languages')} to choose`
    if (id === 'travel') return `${count(items.length, 'person', 'people')} not on a flight yet`
    if (id === 'consent') return items.map((item) => (item.startsWith('Upload') ? 'forms to upload' : 'answers to tick')).join(', ').replace(/^./, (c) => c.toUpperCase())
    return items.length === 1 && items[0].length <= 40 ? items[0] : `${items.length} things to fix: open the step to see them`
  }
  // A step that can be worked on and still needs something: not saved yet, or saved and missing something since.
  const needsWork = (s: Section) => s.required && statusOf(s) !== 'locked' && (!isDone(s.id) || Boolean(todo[s.id]?.length))
  const firstOpenStep = ready || submitted ? undefined : main.find(needsWork)
  const stepNumber = (s: Section) => numbered.findIndex((x) => x.id === s.id) + 1
  // The date beside each step that closes (IOL Board, 16 Nov 2026), as a date rather than days left.
  // The step's own header also gives the last day of the regular rate (meeting of 24 Nov 2026); the system does not close
  // on that day, but it is the date countries are asked to keep to.
  const deadlineOf = (id: SectionId, full = false): string | null => (
    // A jury member's or volunteer's observer and single room have no early bird rate: only a date to pay by.
    id === 'payment' && (!payment || payment.status === 'awaiting_proof') ? (!country ? `Due by ${longDate(data.fees.dueDate)}`
      : data.fees.tier === 'early_bird' ? `Early bird rate until ${longDate(ev.earlyBirdEnds)}${full ? `; regular rate until ${longDate(ev.registrationEnds)}, the last day to transfer` : ''}`
      : `Last day to transfer: ${longDate(ev.registrationEnds)}`)
    : id === 'teams' ? (ev.languagesLocked ? `Languages closed on ${longDate(ev.languageLock)}` : `Languages can change until ${longDate(ev.languageLock)}`)
    : id === 'people' ? (ev.peopleLocked ? `Closed on ${longDate(ev.peopleDeadline)}` : `By ${longDate(ev.peopleDeadline)}`)
    : id === 'travel' ? (ev.travelLocked ? `Closed on ${longDate(ev.travelDeadline)}` : `Flights until ${longDate(ev.travelDeadline)}`)
    : null)
  // Under "Early bird rate until" in the step list, the last day of the regular rate too (25 Nov 2026).
  const regularRateLine = (id: SectionId) => (id === 'payment' && country && data.fees.tier === 'early_bird' && (!payment || payment.status === 'awaiting_proof')
    ? `Regular rate until ${longDate(ev.registrationEnds)}` : null)
  const stepsDone = numbered.filter((s) => statusOf(s) === 'done').length
  // Steps begun and not finished show as in progress, and count half on the progress bar (UX overhaul, 17 Dec 2026).
  const begun = (id: SectionId) => (id === 'setup' ? (country ? Boolean(d.nationalRepresentativeName) || data.members.some((m) => m.role === 'team_leader') : d.needsAccommodation != null)
    : id === 'payment' ? Boolean(payment)
    : id === 'teams' ? data.teams.some((t) => t.contestLanguage)
    : id === 'people' ? Boolean(own) || data.members.some((m) => m.role === 'contestant' || m.role === 'observer')
    : id === 'travel' ? data.travelRecords.length > 0
    : id === 'welfare' ? steps.has('welfare') || Boolean(d.welfareNote)
    : id === 'consent' ? consentFiles(data).length > 0
    : false)
  const inProgress = submitted ? 0 : numbered.filter((s) => { const st = statusOf(s); return st === 'attention' || st === 'pending' || (st === 'todo' && begun(s.id)) }).length
  const submitSection = sectionList.find((s) => s.id === 'submit')
  const headNext = firstOpenStep && firstOpenStep.id !== activeId ? firstOpenStep : ready ? submitSection : undefined
  const kicker = section.afterSubmission ? 'After you submit' : section.id === 'start' ? 'Start here' : `Step ${stepNumber(section)} of ${numbered.length}`
  // Steps can be done in any order, so after one comes the next one along that still needs something, and once there is
  // none, Submit, which shows anything left from earlier.
  const nextOf = (id: SectionId) => main.slice(main.findIndex((s) => s.id === id) + 1).find(needsWork)?.id ?? 'submit'

  /* unsaved changes ------------------------------------------------ */
  const markDirty = (key: string) => setDirty((now) => (now[key] ? now : { ...now, [key]: true }))
  const trackChange = (event: ChangeEvent<HTMLElement>) => {
    const target = event.target as HTMLElement
    if (target instanceof HTMLInputElement && target.type === 'file') return
    const key = target.closest<HTMLElement>('[data-dirty-key]')?.dataset.dirtyKey
    if (key) markDirty(key)
    // Ticking Thai national asks for the Thai ID card instead of the passport.
    if (target instanceof HTMLInputElement && target.name === 'Thai national' && target.form) {
      target.form.classList.toggle('reg-thai-id', target.checked)
    }
    // Food: No unticks the list. What each answer opens or closes is worked out in opensOf.
    if (target instanceof HTMLInputElement && target.name === DIET_ANSWER && target.value === 'No' && target.form) {
      target.form.querySelectorAll<HTMLInputElement>(`input[name="${DIET_LIST}"]`).forEach((b) => { b.checked = false })
    }
  }
  const clean = (...keys: string[]) => setDirty((now) => {
    const next = { ...now }
    for (const key of keys) delete next[key]
    return next
  })
  /** Runs `go` straight away, or asks first when any of `keys` (every form, by default) has unsaved changes. */
  const guard = (go: () => void, keys = Object.keys(dirty)) => {
    const pending = keys.filter((key) => dirty[key])
    if (!pending.length) { go(); return }
    const form = pending.length === 1 ? panelRef.current?.querySelector<HTMLFormElement>(`form[data-dirty-key="${pending[0]}"]`) : null
    setAsk({
      title: form ? 'Save your changes?' : 'Exit without saving?', go: 'Exit without saving',
      text: <>Your changes to {pending.map((key) => unsavedNames[key] ?? key).join(' and ')} are not saved yet. If you exit without saving, they will be lost.</>,
      onGo: () => { clean(...pending); go() },
      // Proof of payment files are sent, not saved, so they keep the person here instead.
      save: form ? () => saveAndExit(pending[0], form, go) : undefined,
    })
  }
  guardRef.current = (go) => guard(go)
  /** Saves the open form as its own button would, then goes where the person was going. Stays if something is wrong. */
  const saveAndExit = (key: string, form: HTMLFormElement, onward: () => void) => {
    if (key === 'record') { void run(async () => { if (await saveAll()) { setDirty({}); onward() } }); return }
    exitTo.current = onward
    form.requestSubmit()
    // Nothing is being saved: the form found something to fill in, and shows it.
    if (!busyRef.current) exitTo.current = null
  }

  const go = (id: SectionId) => {
    // Saved on the way out: go where the person was going, not to the next step.
    const onward = exitTo.current
    if (onward) { exitTo.current = null; setDirty({}); onward(); return }
    void commitRemoval()
    navigated.current = true
    setActiveId(id); setNavOpen(false); setRecordOpen(false)
    setFieldErrors({}); setSectionError(null); setSavedNote(''); setInfoNote(null)
    setDrafts({}); setEdited([]); setNewPeople([]); setNewTrips([]); setTripModes({}); setPersonRoles({}); setPicks({}); setGaps(null)
  }
  const open = (id: SectionId) => guard(() => go(id))

  /** Runs a server action, reloads, and turns failures into a visible message. */
  const run = async (work: () => Promise<void>) => {
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true); setSectionError(null); setInfoNote(null)
    try {
      await commitRemoval()
      await work()
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) { onSessionEnd(); return }
      setSectionError(e instanceof ApiError && e.missing?.length ? <>Still needed: {e.missing.join(', ')}.</> : messageOf(e))
    } finally {
      busyRef.current = false
      exitTo.current = null
      setBusy(false)
    }
  }
  const patchDelegation = (body: Record<string, unknown>) => api(`/api/registration/delegations/${d.id}`, { method: 'PATCH', body })
  const finishStep = async (id: SectionId, extra: Record<string, unknown> = {}) => {
    await patchDelegation({ ...extra, completedSteps: [...new Set([...d.completedSteps, id])] })
    const fresh = await load()
    // The step is saved, so nothing on it is left unsaved (an open record was asked about before finishing).
    setDirty({})
    // A jury member who brings an observer, or anyone who has just asked for a single room, has a Payment step next.
    go(id === 'setup' && !country && owesFor(fresh) && !paymentDone ? 'payment' : nextOf(id))
    const finished = sectionList.find((s) => s.id === id)
    if (finished?.required) setInfoNote({ tone: 'ok', text: `“${finished.title}” is saved.` })
  }
  /** Moves on from a step that is not finished; it stays on the to-do list, and the next step says so. */
  const moveOn = (text: string) => {
    go(nextOf(activeId))
    setInfoNote({ tone: 'warn', text })
  }

  /* records ------------------------------------------------------- */
  const sectionRecords = records[activeId] ?? []
  const currentRecord = sectionRecords.find((r) => r.id === selected[activeId]) ?? sectionRecords[0]
  const keyOf = (id: string) => `${activeId}:${id}`
  const sectionEdited = edited.filter((k) => k.startsWith(`${activeId}:`))
  /**
   * Keeps what is typed in the open record, so moving to another one loses nothing. Returns every unsaved change, with
   * the open record as it stands when `whole` asks for it (a photo added before the details are saved).
   */
  const snapshot = (whole = false): Record<string, Draft> => {
    const form = editorRef.current
    if (!form || !currentRecord || (!whole && !edited.includes(keyOf(currentRecord.id)))) return drafts
    const entries = [...new FormData(form).entries()].filter((entry): entry is [string, string] => typeof entry[1] === 'string')
    const next = { ...drafts, [keyOf(currentRecord.id)]: entries }
    setDrafts(next)
    return next
  }
  const touch = (id: string) => { setSectionError(null); const key = keyOf(id); setEdited((e) => (e.includes(key) ? e : [...e, key])); markDirty('record') }
  /** Brings a record into view in the list (a person just added or saved). */
  const reveal = (id: string) => setRevealed((now) => ({ id, n: (now?.n ?? 0) + 1 }))
  // On a phone a country's list and the open record take turns on the screen; one person's form is always there, under
  // the buttons that choose it.
  const openRecord = () => setRecordOpen(country)
  const chooseRecord = (id: string) => {
    snapshot()
    setSelected((s) => ({ ...s, [activeId]: id }))
    openRecord(); setFieldErrors({}); setSavedNote('')
  }
  /** The next form of one person's step, from the end of this one: back up to the buttons, with the focus on its own. */
  const followOn = (id: string) => {
    chooseRecord(id)
    window.setTimeout(() => {
      const tab = panelRef.current?.querySelector<HTMLElement>('.reg-record-tab.is-current')
      tab?.focus({ preventScroll: true })
      tab?.closest('.reg-records')?.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
    }, 0)
  }

  /**
   * The display and badge names copy the official name as it is typed, unless their box is ticked (meeting of 22 Dec
   * 2026). On a new person the passport name does too, until someone edits it.
   */
  const followOfficialName = (form: HTMLFormElement, target: HTMLInputElement, fresh: boolean) => {
    const input = (name: string) => { const el = form.elements.namedItem(name); return el instanceof HTMLInputElement ? el : null }
    const passport = input('Passport name')
    if (target.name === OFFICIAL_NAME) {
      for (const el of [input('Display name'), input('Badge name')]) if (el?.readOnly) el.value = target.value
      if (fresh && passport && (!passport.value || passport.dataset.copied === 'yes')) { passport.value = target.value; passport.dataset.copied = 'yes' }
    } else if (target === passport) passport.dataset.copied = 'no'
  }
  /** Who is ticked on a trip, with unsaved changes. */
  const idsOn = (tripId: string) => {
    const draft = drafts[keyOf(tripId)]
    if (tripId === currentRecord?.id && editorRef.current) return new FormData(editorRef.current).getAll(TRIP_PEOPLE).map(String)
    if (draft) return formOf(draft).getAll(TRIP_PEOPLE).map(String)
    return data.travelRecords.find((t) => t.id === tripId)?.memberIds ?? []
  }
  /** Ticks the people on the open trip who match (everyone free, or those on a given arrival); people on another trip stay as they are. */
  const tickPeople = (tripId: string, match: (memberId: string) => boolean) => {
    const boxes = editorRef.current?.querySelectorAll<HTMLInputElement>(`input[name="${TRIP_PEOPLE}"]`) ?? []
    boxes.forEach((box) => { if (!box.disabled) box.checked = match(box.value) })
    touch(tripId)
    setAllTicked(everyoneTicked())
  }

  /** The role and team everyone in People would have if saved now, with what is typed and not saved yet. */
  const placesNow = () => (records.people ?? []).map((r) => {
    const field = (label: string) => r.fields.find((f) => f.label === label)?.value
    const saved = data.members.find((m) => m.id === r.id)
    return { id: r.id, role: personRoles[r.id] ?? roleFromLabel(field('Role') ?? '') ?? saved?.role ?? newRoles[r.id], team: picks[r.id] ?? field('Team assignment') ?? '' }
  })
  /**
   * Why this person cannot have the role or team chosen for them: the places are taken (the user, 22 Dec 2026: picking
   * a full team said nothing until Save). Someone moving out in the same save makes room.
   */
  const placeProblem = (id: string): { field: string; text: string } | null => {
    if (!country) return null
    const people = placesNow()
    const me = people.find((p) => p.id === id)
    if (!me) return null
    const saved = data.members.find((m) => m.id === id)
    const others = people.filter((p) => p.id !== id && p.role === me.role)
    const free = staff ? ' As an organiser, you can still save this.' : ''
    if (me.role === 'observer' && saved?.role !== 'observer' && others.length >= d.numberOfObservers) {
      return { field: 'Role', text: `${d.numberOfObservers === 0 ? `No observers were chosen in ${setupTitle}.` : d.numberOfObservers === 1 ? `You chose one observer in ${setupTitle}, and they are already here.` : `You chose ${d.numberOfObservers} observers in ${setupTitle}, and all are already here.`} To bring another, email the organisers.${free}` }
    }
    if (me.role !== 'contestant') return null
    if (saved?.role !== 'contestant' && others.length >= 4 * d.numberOfTeams) return { field: 'Role', text: `All ${4 * d.numberOfTeams} contestant places are taken${d.numberOfTeams > 1 ? ': each team has four' : ''}. Choose another role, or remove a contestant first.${free}` }
    const stays = saved?.role === 'contestant' && data.teams.find((t) => t.id === saved.teamId)?.name === me.team
    if (me.team && !stays && others.filter((p) => p.team === me.team).length >= 4) {
      return { field: 'Team assignment', text: `${me.team} already has its four contestants.${data.teams.length > 1 ? ` Choose the other team, or move someone out of ${me.team} first.` : ''}${free}` }
    }
    return null
  }
  /** The required answers still empty in a record's form, by the names of its fields; none for one not saved yet. */
  const missingIn = (id: string, form: FormData): string[] => {
    if (isNew(id)) return []
    if (activeId === 'teams') return String(form.get('Team contest language') ?? '') || isClosed(data, 'languages') ? [] : ['Team contest language']
    if (activeId === 'travel') {
      const trip = data.travelRecords.find((t) => t.id === id)
      const body = trip && tripPayload(form, trip.direction, data)
      return body ? missingTripFields(trip.direction, { ...body, transport: body.transport as 'own' | 'organisers' }) : []
    }
    const member = data.members.find((m) => m.id === id)
    if (!member) return []
    const role = roleFromLabel(String(form.get('Role') ?? '')) ?? member.role
    return missingPersonFields({ ...member, role, ...personPayload(form, role, data, isOwnLeader(member, data)) } as Member, data)
  }
  /** Reads the open form again after a change, once every control in it has settled. */
  const checkGaps = () => window.setTimeout(() => {
    const form = editorRef.current
    if (!form || !currentRecord) return
    const values = new FormData(form)
    const labels = missingIn(currentRecord.id, values)
    const opens = opensOf(values, currentRecord.fields)
    setGaps((now) => (now?.id === currentRecord.id && now.labels.join() === labels.join() ? now : { id: currentRecord.id, labels }))
    setOpened((now) => (now?.form === form && JSON.stringify(now.opens) === JSON.stringify(opens) ? now : { form, id: currentRecord.id, opens }))
  }, 0)

  /** Saves one record from its form values. Returns the id a new one was given. */
  const saveOne = async (step: SectionId, id: string, form: FormData): Promise<string | undefined> => {
    if (step === 'teams') {
      const name = String(form.get('Team name') ?? '').trim()
      if (!name) throw new SaveProblem('Enter a name for this team.', 'Team name')
      if (data.teams.some((t) => t.id !== id && t.name.toLowerCase() === name.toLowerCase())) throw new SaveProblem('Your other team already has this name. Give each team a name of its own.', 'Team name')
      await api(`/api/registration/teams/${id}`, { method: 'PATCH', body: { name, contestLanguage: String(form.get('Team contest language') ?? '') || null } })
    } else if (step === 'travel') {
      const direction = isNew(id) ? (id.split('-')[1] as 'arrival' | 'departure') : data.travelRecords.find((t) => t.id === id)!.direction
      const body = tripPayload(form, direction, data)
      // A trip added and left empty is dropped rather than saved; the date of the organisers' transfer fills itself in.
      // One person is on theirs from the start, so for them it is empty until something is chosen or typed.
      const untouched = (body.transport === 'organisers' || !body.localDate) && !body.localTime && !body.travelPoint && !body.flightServiceNumber
      if (isNew(id) && untouched && (country ? !body.peopleIds.length : body.transport === usualTransport(direction, data))) return
      if (isNew(id)) return (await api<{ travelRecord: { id: string } }>(`/api/registration/delegations/${d.id}/travel`, { method: 'POST', body })).travelRecord.id
      else await api(`/api/registration/travel/${id}`, { method: 'PATCH', body })
    } else if (step === 'people') {
      const member = data.members.find((m) => m.id === id)
      // The role as chosen in the form decides what is sent: an observer's form has no contest language to send.
      const role = roleFromLabel(String(form.get('Role') ?? '')) ?? member?.role ?? newRoles[id] ?? 'observer'
      const payload = personPayload(form, role, data, member ? isOwnLeader(member, data) : false)
      if (!payload.displayName) throw new SaveProblem(country ? 'Enter a name so we can save this person.' : role === 'observer' ? 'Enter your observer’s name, so their details can be saved.' : 'Enter your name, so your details can be saved.', form.has(ownNameKey('Display name')) ? 'Display name' : OFFICIAL_NAME)
      if (String(payload.badgeName ?? '').length > 60) throw new SaveProblem('A badge holds at most 60 characters. Tick “Use a different badge name” and enter a shorter one.', 'Badge name')
      // The phone field says what is wrong beside the number; here it only stops the save.
      const phone = typeof payload.mobileWhatsapp === 'string' ? (await import('./phone')).savedPhoneProblem(payload.mobileWhatsapp) : null
      if (phone) throw new SaveProblem(phone)
      const thaiId = payload.idDocument === 'thai_id'
      const number = String(payload.passportNumber ?? '')
      const wrong = number !== (member?.passportNumber ?? '') || thaiId !== (member?.idDocument === 'thai_id') ? numberProblem(number, thaiId) : null
      if (wrong) throw new SaveProblem(wrong)
      // A jury member's observer has no Role field, so the role goes with the new person explicitly; without it the
      // server took a contestant, and refused it (the professor, 30 Nov 2026).
      if (isNew(id)) return (await api<{ member: { id: string } }>(`/api/registration/delegations/${d.id}/members`, { method: 'POST', body: { ...payload, role: payload.role ?? role } })).member.id
      else {
        // Only what was changed here is sent (recheck of 1 Dec 2026): a page left open in another tab sent every field
        // and undid what had been saved since it was loaded.
        const norm = (v: unknown) => (Array.isArray(v) ? [...v].map(String).sort() : v === '' || v === undefined ? null : v)
        const before = member as unknown as Record<string, unknown> | undefined
        const changed = Object.fromEntries(Object.entries(payload).filter(([key, value]) => JSON.stringify(norm(value)) !== JSON.stringify(norm(before?.[key]))))
        if (Object.keys(changed).length) await api(`/api/registration/members/${id}`, { method: 'PATCH', body: changed })
      }
    }
    return undefined
  }
  /**
   * Contestants changing places between full teams: neither team has room until the other's has left, so everyone who
   * moves first leaves their team. Returns who left which team, to put back anyone whose own save then fails.
   */
  const makeRoom = async (all: Record<string, Draft>, ids: string[]) => {
    const inTeam = (teamId: string) => data.members.filter((m) => m.role === 'contestant' && m.teamId === teamId).length
    const moves = ids.flatMap((id) => {
      const member = data.members.find((m) => m.id === id)
      if (member?.role !== 'contestant' || !member.teamId) return []
      const form = formOf(all[`people:${id}`] ?? [])
      const role = roleFromLabel(String(form.get('Role') ?? '')) ?? member.role
      const to = role === 'contestant' ? data.teams.find((t) => t.name === String(form.get('Team assignment') ?? ''))?.id : undefined
      return to === member.teamId ? [] : [{ id, from: member.teamId, to }]
    })
    if (!moves.some((m) => m.to && inTeam(m.to) >= 4)) return []
    for (const m of moves) await api(`/api/registration/members/${m.id}`, { method: 'PATCH', body: { teamId: null } })
    return moves
  }
  /**
   * Saves every change in this step: records already saved first (so a person taken off one trip is free for another),
   * then new ones. Stops at the first problem, opens that record and says what to fix; whatever saved stays saved.
   * Returns the fresh data, or null if something could not be saved.
   */
  const saveAll = async (whole = false): Promise<DelegationData | null> => {
    const all = snapshot(whole)
    const step = activeId
    const keys = [...new Set([...Object.keys(all), ...edited])].filter((k) => k.startsWith(`${step}:`))
      .sort((a, b) => Number(isNew(a.slice(step.length + 1))) - Number(isNew(b.slice(step.length + 1))))
    if (!keys.length) return data
    const left = { ...all }
    let stillEdited = [...edited]
    const savedNew: string[] = []
    const savedAs: Record<string, string> = {}
    let done = 0
    let problem: { id: string; message: string; field?: string } | null = null
    let moved: Awaited<ReturnType<typeof makeRoom>> = []
    const ids = keys.map((k) => k.slice(step.length + 1))
    if (step === 'people' && !staff) {
      // Said under the field itself too, as soon as it is chosen (placeProblem).
      const clash = ids.map((id) => ({ id, why: placeProblem(id) })).find((x) => x.why)
      if (clash) problem = { id: clash.id, message: clash.why!.text }
      else {
        try { moved = await makeRoom(all, ids) } catch (e) {
          if (e instanceof ApiError && e.status === 401) { keepUnsaved(step, all, stillEdited); onSessionEnd(); return null }
          throw e
        }
      }
    }
    for (const key of problem ? [] : keys) {
      const id = key.slice(step.length + 1)
      try {
        const given = await saveOne(step, id, formOf(all[key] ?? []))
        if (given) savedAs[id] = given
        moved = moved.filter((m) => m.id !== id)
        delete left[key]
        stillEdited = stillEdited.filter((k) => k !== key)
        if (isNew(id)) savedNew.push(id)
        done++
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) {
          keepUnsaved(step, all, stillEdited)
          onSessionEnd(); return null
        }
        problem = { id, message: e instanceof Error && !(e instanceof ApiError) ? e.message : messageOf(e), field: e instanceof SaveProblem ? e.field : undefined }
        break
      }
    }
    for (const m of moved) await api(`/api/registration/members/${m.id}`, { method: 'PATCH', body: { teamId: m.from } }).catch(() => undefined)
    let fresh: DelegationData
    // The list changes once, with the fresh data, so it can slide from the old order to the new. What saved is taken
    // off the unsaved list even if the data cannot be fetched again, or it would be saved twice.
    try { fresh = await load() } finally {
      setDrafts(left); setEdited(stillEdited)
      setNewPeople((p) => p.filter((id) => !savedNew.includes(id)))
      setNewTrips((t) => t.filter((x) => !savedNew.includes(x.id)))
      setGaps(null)
      if (savedNew.length) {
        setSavedFrom((now) => ({ ...now, ...Object.fromEntries(Object.entries(savedAs).map(([from, to]) => [to, from])) }))
        // Someone new stays open once saved, to carry on with their details.
        setSelected((s) => (savedNew.includes(s[step] ?? '') ? { ...s, [step]: savedAs[s[step]!] } : s))
      }
    }
    if (problem) {
      const failed = problem
      // Someone new is called by the name just typed.
      const typed = step === 'people' ? String(formOf(all[keyOf(failed.id)] ?? []).get(OFFICIAL_NAME) ?? '').trim() : ''
      const name = typed || (failed.id === OWN_NEW ? 'Your details' : sectionRecords.find((r) => r.id === failed.id)?.label ?? 'One record')
      setSelected((s) => ({ ...s, [step]: failed.id })); openRecord()
      setFieldErrors(failed.field ? { [failed.field]: failed.message } : {})
      setSectionError(`${done ? `${done} saved. ` : ''}${name} ${name === 'Your details' ? 'are' : 'is'} not saved yet: ${failed.message}`)
      focusFirstError(panelRef.current)
      return null
    }
    clean('record'); setFieldErrors({}); setTripModes({}); setPersonRoles({}); setPicks({})
    if (currentRecord) reveal(savedAs[currentRecord.id] ?? currentRecord.id)
    setSavedNote(done === 1 ? 'Saved.' : `${done} saved.`)
    // Two people with the same name: saved, and pointed out in case one was entered twice (testers' feedback, 14 Dec 2026).
    if (step === 'people' && fresh) {
      const twins = fresh.members.filter((m) => sameNameAs(m, fresh.members).length)
      if (twins.length) setInfoNote({ tone: 'warn', text: `Saved. Some names appear twice: ${listNames([...new Set(twins.map((m) => m.displayName))])}. Please check nobody was entered twice. Two different people with the same name are fine.` })
    }
    return fresh
  }
  const saveRecords = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    run(async () => { if (await saveAll() && !sectionEdited.length) setSavedNote('Everything is saved.') })
  }

  const addPerson = () => {
    snapshot()
    const id = `new-person-${++newCount.current}`
    setNewPeople((p) => [...p, id])
    setSelected((s) => ({ ...s, people: id }))
    openRecord(); setFieldErrors({}); setSavedNote('')
    touch(id)
    reveal(id)
  }
  const addTrip = (direction: 'arrival' | 'departure') => {
    snapshot()
    // The empty first trip of a direction, if it is still untouched, is the one to fill in.
    const first = !data.travelRecords.some((t) => t.direction === direction) && !newTrips.some((t) => t.direction === direction)
    const id = first && !edited.includes(`travel:new-${direction}`) ? `new-${direction}` : `new-${direction}-${++newCount.current}`
    setNewTrips((t) => [...t, ...(first && id !== `new-${direction}` ? [{ id: `new-${direction}`, direction }] : []), ...(id === `new-${direction}` ? [] : [{ id, direction }])])
    setSelected((s) => ({ ...s, travel: id }))
    openRecord(); setFieldErrors({}); setSavedNote('')
    touch(id)
    reveal(id)
  }
  /**
   * Takes a person or a trip off the list, to be deleted in a few seconds unless Undo is pressed. One never saved goes
   * the same way, so a click on the wrong card can be taken back with everything typed.
   */
  const remove = async (what: 'person' | 'trip', id: string, name: string) => {
    if (busyRef.current) return
    const key = keyOf(id)
    const item: Removal = {
      what, id, name, open: id === currentRecord?.id, edited: edited.includes(key), draft: snapshot()[key],
      fresh: !isNew(id) ? undefined : what === 'person' ? 'person' : newTrips.find((t) => t.id === id)?.direction,
    }
    await commitRemoval()
    setDrafts(({ [key]: _gone, ...rest }) => rest)
    const stillEdited = edited.filter((k) => k !== key)
    setEdited(stillEdited)
    if (!stillEdited.some((k) => k.startsWith(`${activeId}:`))) clean('record')
    // Removing someone else leaves the open record as it is.
    if (item.open) { setSelected((s) => ({ ...s, [activeId]: undefined })); setRecordOpen(false); setFieldErrors({}) }
    setSavedNote(''); setInfoNote(null)
    if (item.fresh) {
      setNewPeople((p) => p.filter((x) => x !== id))
      setNewTrips((t) => t.filter((x) => x.id !== id))
    } else setData((now) => now && (what === 'person'
      ? { ...now, members: now.members.filter((m) => m.id !== id), travelRecords: now.travelRecords.map((t) => ({ ...t, memberIds: t.memberIds.filter((m) => m !== id) })) }
      : { ...now, travelRecords: now.travelRecords.filter((t) => t.id !== id) }))
    removalRef.current = { item, timer: window.setTimeout(() => { void commitRemoval() }, 7000) }
    setRemoval(item)
  }
  const undoRemoval = () => {
    const pending = removalRef.current
    if (!pending) return
    window.clearTimeout(pending.timer)
    removalRef.current = null
    setRemoval(null)
    const { id, fresh, draft, open: wasOpen, edited: wasEdited } = pending.item
    if (wasOpen) { snapshot(); setSelected((s) => ({ ...s, [activeId]: id })) }
    if (fresh === 'person') setNewPeople((p) => [...p, id])
    else if (fresh) setNewTrips((t) => [...t, { id, direction: fresh }])
    if (draft) setDrafts((now) => ({ ...now, [keyOf(id)]: draft }))
    if (wasEdited) touch(id)
    titleRef.current?.focus({ preventScroll: true })
    if (!fresh) void load()
  }
  /** Takes the cursor to a field named under "Still needed". */
  const focusField = (label: string) => {
    const form = editorRef.current
    if (!form) return
    // "Contest accessibility" in the list stands for the long question the field asks.
    const name = label === 'Contest accessibility' ? ACCESS_ANSWER : label
    const target = [...form.querySelectorAll<HTMLInputElement>('input, select, textarea')].find((el) => el.name === name && el.type !== 'hidden')
      ?? form.querySelector<HTMLElement>(`#${CSS.escape(`${activeId}-${currentRecord?.id}-${slug(label)}`)}`)
    target?.scrollIntoView({ block: 'center', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
    target?.focus({ preventScroll: true })
  }

  // Continue saves everything first, then moves on; a step with something unfinished stays on the list.
  const finishRecords = () => run(async () => {
    const fresh = await saveAll()
    if (!fresh) return
    // One person's step is done once it holds what it asks for; until then it stays on the list, which says what.
    const left = country ? undefined : stillToDo(fresh)
    if (left) { moveOn(`“${section.title}” stays on your list until ${left}.`); return }
    const pending = activeId === 'people' ? fresh.members.map((m) => personRecord(m, fresh)).filter((r) => r.status === 'attention')
      : activeId === 'teams' ? fresh.teams.map((t) => teamRecord(t, fresh)).filter((r) => r.status === 'attention') : []
    if (pending.length) {
      moveOn(`${section.title} is not finished yet, so it stays on your list: ${pending.map((r) => `${r.label} (${r.issue?.toLowerCase()})`).join(', ')}.`)
      return
    }
    await finishStep(activeId)
  })

  /** What one person's step still needs before it is done, in words; nothing once it is. */
  const stillToDo = (now: DelegationData): string | undefined => {
    const me = now.members.find((m) => m.role === kind)
    const bringing = now.members.find((m) => m.role === 'observer')
    if (!me) return activeId === 'people' ? 'you fill it in' : 'your details are saved'
    if (activeId === 'people') {
      const missing = [me, bringing].filter((m): m is Member => Boolean(m)).map((m) => ({ m, r: personRecord(m, now) })).filter(({ r }) => r.status === 'attention')
      if (missing.length) return `everything is filled in: ${missing.map(({ m, r }) => `${m === me ? '' : `${r.label}, `}${inSentence(r.issue ?? '')}`).join('; ')}`
      return now.delegation.numberOfObservers > now.members.filter((m) => m.role === 'observer').length ? 'your observer’s details are in' : undefined
    }
    const on = (dir: 'arrival' | 'departure', m: Member) => now.travelRecords.some((t) => t.direction === dir && t.memberIds.includes(m.id))
    const off = askedNothing ? [] : travellers(now).filter((m) => !on('arrival', m) || !on('departure', m))
    if (!off.length) return undefined
    return off.length === 1 && off[0] === me
      ? (on('arrival', me) ? 'your departure is in' : on('departure', me) ? 'your arrival is in' : 'your arrival and departure are in, or you tick that you live in Thailand')
      : `${off.length > 1 ? 'you and your observer each have' : `${off[0].displayName} has`} an arrival and a departure, or live${off.length > 1 ? '' : 's'} in Thailand`
  }

  /* what one person answers with a tick ---------------------------- */
  // Both are saved as they are ticked, and shown ticked at once; if that fails, the page goes back to what is saved.
  const atOnce = (now: (old: DelegationData) => DelegationData, work: () => Promise<void>) => run(async () => {
    setData((old) => old && now(old))
    try { await work() } catch (e) { await load().catch(() => undefined); throw e }
  })
  /** Takes what was typed in these records off the unsaved list: they are about to go. */
  const forget = (gone: (id: string) => boolean) => {
    const going = (key: string) => key.startsWith(`${activeId}:`) && gone(key.slice(activeId.length + 1))
    setDrafts((all) => Object.fromEntries(Object.entries(all).filter(([key]) => !going(key))))
    const still = edited.filter((key) => !going(key))
    setEdited(still)
    if (!still.some((key) => key.startsWith(`${activeId}:`))) clean('record')
  }
  /** "I am bringing an observer", at the top of a jury member's details. It sets a fee, so it locks with the payment. */
  const chooseObserver = (bring: boolean) => {
    const saved = data.members.filter((m) => m.role === 'observer')
    const set = () => atOnce((old) => ({ ...old, delegation: { ...old.delegation, numberOfObservers: bring ? 1 : 0 }, members: bring ? old.members : old.members.filter((m) => m.role !== 'observer') }), async () => {
      if (!bring) {
        forget((id) => id === OBSERVER_NEW || saved.some((m) => m.id === id))
        setSelected((s) => ({ ...s, people: undefined }))
        for (const m of saved) await api(`/api/registration/members/${m.id}`, { method: 'DELETE' })
      }
      // Room asks about the observer's room too, so it is to be looked at again once they come.
      const others = d.completedSteps.filter((s) => s !== 'setup')
      await patchDelegation({ numberOfObservers: bring ? 1 : 0, observerTeams: bring ? [0] : [], completedSteps: bring || d.needsAccommodation == null ? others : [...others, 'setup'] })
      const fresh = await load()
      const [before, after] = [payment, fresh.payments[0]]
      if (before?.status === 'awaiting_proof' && after && Number(before.amountDue) !== Number(after.amountDue)) setInfoNote({ tone: 'warn', text: `Your invoice ${after.invoiceNumber ?? ''} is now for ${usd(Number(after.amountDue))}. Download the new PDF in Payment for whoever pays.` })
    })
    if (bring || (!saved.length && !edited.includes(`people:${OBSERVER_NEW}`))) { void set(); return }
    setAsk({
      title: 'Remove your observer?', go: 'Remove them', stay: 'Keep them', onGo: () => { void set() },
      text: saved.length ? <>{saved.map((m) => m.displayName).join(', ')} and everything entered about them will be deleted, their travel and consent form too.</> : 'What you typed about them is not saved, and will be lost.',
    })
  }
  /** "I currently live in Thailand": nothing else is asked about travel, so trips entered before are removed. */
  const chooseResidence = (member: Member, lives: boolean) => {
    const alone = riders.every((m) => m.id === member.id)
    const trips = data.travelRecords.filter((t) => t.memberIds.includes(member.id))
    const set = () => run(async () => {
      // With an observer still travelling, what is typed in the trips is theirs too: it is saved first.
      if (lives && !alone && sectionEdited.length && !(await saveAll())) return
      setData((old) => old && { ...old, members: old.members.map((m) => (m.id === member.id ? { ...m, livesInThailand: lives } : m)) })
      if (lives && alone) { forget(() => true); setNewTrips([]); setTripModes({}) }
      setSelected((s) => ({ ...s, travel: undefined })); setFieldErrors({})
      try { await api(`/api/registration/members/${member.id}/lives-in-thailand`, { method: 'PUT', body: { livesInThailand: lives } }) } finally { await load() }
      setSavedNote('Saved.')
    })
    if (!lives || !(trips.length || (alone && sectionEdited.length))) { void set(); return }
    const whose = member.role === 'observer' ? `${member.displayName}’s` : 'your'
    setAsk({
      title: member.role === 'observer' ? 'Remove their arrival and departure?' : 'Remove your arrival and departure?', go: 'Remove them', stay: 'Keep them', onGo: () => { void set() },
      text: <>Someone who lives in Thailand makes their own way to the hotel, so {whose} arrival and departure are no longer needed.</>,
    })
  }

  /* setup, payment, welfare --------------------------------------- */
  const saveSetup = (body: SetupBody) => run(() => finishStep('setup', body))

  const saveInvoice = async () => {
    const body = readInvoices(new FormData(invoiceRef.current!))
    const problems = invoiceProblems(body, data.fees.total)
    setFieldErrors(problems)
    if (Object.keys(problems).length) { focusFirstError(panelRef.current); return false }
    await api(`/api/registration/delegations/${d.id}/invoice`, { method: 'PUT', body })
    await load()
    clean('invoice')
    return true
  }
  // The proof is one or more files; each sending adds to it and sends it to Finance again. Files are chosen first, and
  // sent with their own button, which says what sending does (UX overhaul, 17 Dec 2026).
  const stageProof = (files: File[]) => {
    setStagedProof((now) => [...now, ...files.filter((f) => !now.some((x) => x.name === f.name && x.size === f.size))])
    markDirty('proof'); setSavedNote('')
    if (fieldErrors.proof) setFieldErrors(({ proof: _fixed, ...rest }) => rest)
  }
  const unstageProof = (index: number) => {
    const next = stagedProof.filter((_, i) => i !== index)
    setStagedProof(next)
    if (!next.length) clean('proof')
  }
  const uploadProof = (files: File[]) => run(async () => {
    if (!proofFiles.length && !transferDate) {
      setFieldErrors({ proofDate: 'Enter the date of the transfer first, then send the files.' })
      focusFirstError(panelRef.current)
      return
    }
    const form = new FormData()
    if (!proofFiles.length) form.append('transferredOn', transferDate)
    files.forEach((file) => form.append('proof', file))
    await api(`/api/registration/delegations/${d.id}/payment-proof`, { method: 'POST', form })
    await load()
    setStagedProof([]); clean('proof')
    setFieldErrors({})
    setSavedNote(files.length > 1 ? `${files.length} files sent for verification.` : 'Sent for verification.')
  })
  const removeProofFile = (id: string) => run(async () => {
    await api(`/api/registration/attachments/${id}/proof`, { method: 'DELETE' })
    await load()
    setSavedNote('File removed.')
  })
  const savePayment = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (paymentDone) { go(nextOf('payment')); return }
    if (needsSetupFirst) { open('setup'); return }
    run(async () => {
      if ((!payment || dirty.invoice) && !proofIn && !(await saveInvoice())) return
      setInvoiceOpen(false)
      moveOn(payment?.status === 'rejected'
        ? 'Payment stays on your list until you add the files that were requested.'
        : 'Payment stays on your list until you upload the bank’s proof of transfer. Come back to it after you transfer.')
    })
  }

  // Consent forms (meeting of 24 Nov 2026): signed files for the whole registration, and each person's answer.
  const uploadConsentFiles = (files: File[], memberId?: string) => run(async () => {
    // The server takes 10 files in one upload, so a bigger selection goes up 10 at a time. A file uploaded on a
    // person's row is theirs (testers' feedback, 14 Dec 2026).
    for (let i = 0; i < files.length; i += 10) {
      const form = new FormData()
      if (memberId) form.append('memberId', memberId)
      files.slice(i, i + 10).forEach((file) => form.append('files', file))
      await api(`/api/registration/delegations/${d.id}/consent-files`, { method: 'POST', form })
    }
    await load()
    setSavedNote(files.length > 1 ? `${files.length} files uploaded.` : 'File uploaded.')
  })
  const removeConsentFile = (id: string) => run(async () => {
    await api(`/api/registration/attachments/${id}/consent`, { method: 'DELETE' })
    await load()
    setSavedNote('File removed.')
  })
  const emailConsentForms = () => run(async () => {
    const { sent } = await api<{ sent: number }>(`/api/registration/delegations/${d.id}/consent-forms/email`, { method: 'POST' })
    await load()
    setInfoNote({ tone: 'ok', text: `${sent === 1 ? 'The form is' : `${sent} forms are`} on the way to ${d.teamLeaderEmail}.` })
  })
  const saveConsents = (answers: { memberId: string; consents: boolean | null }[]) => run(async () => {
    await api(`/api/registration/delegations/${d.id}/consents`, { method: 'PUT', body: { answers } })
    const fresh = await load()
    clean('consent')
    // As after the other steps, the next page says it is saved, or what is still missing (1 Jan 2027).
    const alone = !country && fresh.members.length === 1
    const left = [
      consentFiles(fresh).length ? '' : alone ? 'your signed form is uploaded' : 'the signed forms are uploaded',
      consentUnanswered(fresh).length ? (alone ? 'your answer is ticked' : 'everyone’s answer is ticked') : '',
    ].filter(Boolean)
    if (left.length) return moveOn(`“${section.title}” stays on your list until ${left.join(' and ')}.`)
    go(nextOf('consent'))
    setInfoNote({ tone: 'ok', text: `“${section.title}” is saved.` })
  })

  const saveWelfare = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const note = String(new FormData(event.currentTarget).get(welfareNoteLabel) ?? '').trim()
    if (peopleComplete) return run(() => finishStep('welfare', { welfareNote: note || null }))
    // With People still being filled in, the summary is not final: the note is saved and the step stays on the list.
    run(async () => {
      await patchDelegation({ welfareNote: note || null }); await load(); setDirty({})
      moveOn(`Your note is saved. Review and requests stays on your list until ${peopleTitle} is complete, so you can check the full summary then.`)
    })
  }

  /** A photo added before the details are saved saves them first, as it is kept with them. Says whether it is saved. */
  const uploadPhoto = async (file: Blob): Promise<boolean> => {
    let saved = false
    await run(async () => {
      const id = own?.id ?? (await saveAll(true))?.members.find((m) => m.role === kind)?.id
      if (!id) return
      const form = new FormData()
      form.append('photo', file, 'photo.jpg')
      await api(`/api/registration/members/${id}/photo`, { method: 'POST', form })
      saved = true
      await load()
      setSavedNote('Photo saved.')
    })
    return saved
  }

  /** A Copy button for something typed into online banking: the payment reference, account number, SWIFT code. */
  const copyButton = (what: string, text: string) => (
    <button type="button" className="reg-copy" onClick={async () => {
      try { await navigator.clipboard.writeText(text); setCopied(what); window.setTimeout(() => setCopied((c) => (c === what ? '' : c)), 1800) } catch { /* clipboard blocked: the text stays visible to copy by hand */ }
    }}><Copy size={14} aria-hidden="true" />{copied === what ? 'Copied' : 'Copy'}<span className="reg-visually-hidden"> {what}</span></button>
  )

  /** Submits the registration. The server checks everything again and lists anything still missing. */
  const submit = () => run(async () => {
    if (!acks.dressCode || !acks.insurance) {
      setSectionError('Tick both boxes above first: the dress code and protocol, and travel insurance.')
      document.getElementById(!acks.dressCode ? 'ack-dress-code' : 'ack-insurance')?.focus()
      return
    }
    await api(`/api/registration/delegations/${d.id}/submit`, { method: 'POST', body: { acknowledgeDressCode: true, acknowledgeInsurance: true } })
    await load()
    setInfoNote({ tone: 'ok', text: 'Your registration has been submitted.' })
    // The button is at the end of the page; the "Submitted" card and what comes next are at the top.
    titleRef.current?.focus({ preventScroll: true })
    panelRef.current?.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  })

  const groupFields = (fields: Field[]) => {
    if (activeId !== 'people') return [{ legend: '', note: undefined as string | undefined, fields }]
    const used = new Set<string>()
    const groups = personFieldGroups.map((g) => {
      const list = g.labels.map((l) => fields.find((f) => f.label === l)).filter((f): f is Field => Boolean(f))
      list.forEach((f) => used.add(f.label))
      const note = country && g.legend === 'Welfare and safety' ? `${g.note} Everyone’s emergency contact at IOL 2027 is their Team Leader.` : g.note
      const has = (label: string) => list.some((f) => f.label === label)
      // Someone registering themselves, and a jury member's observer, have no role to choose.
      // In their wide form the nationality and the date of birth share a row, above the name and number.
      if (!country && has('Date of birth')) list.splice(2, 0, ...list.splice(list.findIndex((f) => f.label === 'Date of birth'), 1))
      const legend = g.legend === 'Contest and stay' && !has('Individual contest language') ? 'Stay' : g.legend === 'Role and names' && !country ? 'Name and contact' : g.legend
      return { legend, note, fields: list }
    }).filter((g) => g.fields.length)
    const rest = fields.filter((f) => !used.has(f.label))
    return rest.length ? [...groups, { legend: 'Other', note: undefined, fields: rest }] : groups
  }

  // The files of the proof, oldest first. Files can be added, and removed (one must stay), until Finance confirms it.
  const proofFiles = !payment ? [] : data.attachments
    .filter((a) => a.kind === 'payment_proof' && (a.paymentId ? a.paymentId === payment.id : a.id === payment.proofAttachmentId))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  const canUpload = Boolean(payment && ['awaiting_proof', 'rejected', 'awaiting_review'].includes(payment.status))
  const canRemoveProof = Boolean(payment && ['rejected', 'awaiting_review'].includes(payment.status)) && proofFiles.length > 1
  const receipt = payment?.status === 'approved' && payment.receiptNumber ? payment : undefined
  const lastProof = proofFiles[proofFiles.length - 1]
  const proofDay = lastProof ? dayOf(lastProof.createdAt) : null
  const reviewDay = payment?.reviewedAt ? dayOf(payment.reviewedAt) : null
  // One PDF per invoice: a split has one for each payer, numbered IOL2027/23-1, -2 and so on.
  const invoiceFiles = !payment ? [] : payment.invoiceSplits?.length
    ? payment.invoiceSplits.map((s, i) => ({ href: `/api/registration/delegations/${d.id}/invoice?part=${i + 1}`, number: `${payment.invoiceNumber}-${i + 1}`, payer: s.recipientName, amount: Number(s.amount) }))
    : [{ href: `/api/registration/delegations/${d.id}/invoice`, number: payment.invoiceNumber ?? '', payer: payment.invoiceRecipientName ?? d.countryTerritory, amount: Number(payment.amountDue) }]
  // The invoice details once saved, shown short (UX overhaul, 17 Dec 2026); "Change the invoice details" opens the form.
  // The invoice waits for the first step, whose answers set the amount (feedback of 17 Dec 2026); the server says so too.
  const needsSetupFirst = !payment && !steps.has('setup') && !staff
  const invoiceSummary = Boolean(payment) && !invoiceOpen && !dirty.invoice && !Object.keys(fieldErrors).some((k) => k.startsWith('invoice'))
  const invoiceFacts = !payment ? [] : payment.invoiceSplits?.length
    ? payment.invoiceSplits.map((s, i) => ({ label: `Invoice ${i + 1}`, value: `${s.recipientName} · ${usd(Number(s.amount))}`, help: [s.recipientTin && `TIN ${s.recipientTin}`, s.recipientAddress].filter(Boolean).join(' · ') || undefined }))
    : [
      { label: 'Made out to', value: payment.invoiceRecipientName ?? d.countryTerritory },
      { label: 'Tax identification number (TIN)', value: payment.invoiceRecipientTin || 'None' },
      { label: 'Address', value: payment.invoiceRecipientAddress || 'None' },
    ]
  const proofChip = payment?.status === 'approved' ? <Chip tone="ok">Approved</Chip>
    : payment?.status === 'awaiting_review' ? <Chip tone="later">Being verified</Chip>
    : payment?.status === 'rejected' ? <Chip tone="attention">Returned</Chip>
    : <Chip tone="later">Not uploaded yet</Chip>
  // Once the proof is in, Payment opens with where the payment is: what happened, what Finance is doing, what comes next.
  const payProgress: { title: string; intro: string; stages: PayStage[] } | null = !payment || !['awaiting_review', 'approved', 'rejected'].includes(payment.status) ? null : {
    title: payment.status === 'approved' ? 'Payment confirmed' : payment.status === 'rejected' ? 'Your proof of payment was returned' : 'Waiting for payment verification',
    intro: payment.status === 'approved' ? 'Thank you. There is nothing more to do in this step.'
      : payment.status === 'rejected' ? 'Add the missing or corrected files in part 4 below, and remove any that were wrong. Everything else you have entered is kept, and the other steps stay open.'
      : 'You do not need to wait for it: carry on with the other steps. We email you as soon as the payment is confirmed.',
    stages: [
      { key: 'uploaded', state: 'done', title: 'Proof uploaded', detail: <>{proofDay ? `On ${proofDay}` : 'Uploaded'}{proofFiles.length === 1 ? <>: {proofFiles[0].originalFilename}</> : proofFiles.length > 1 ? `: ${proofFiles.length} files` : ''}</> },
      payment.status === 'approved' ? { key: 'check', state: 'done', title: 'Payment verified', detail: `Verified against the bank statement${reviewDay ? ` on ${reviewDay}` : ''}.` }
        : payment.status === 'rejected' ? { key: 'check', state: 'problem', title: 'The payment could not be matched', detail: <>Returned{reviewDay ? ` on ${reviewDay}` : ''}{payment.reviewNote ? <>, with this note: “{payment.reviewNote}”</> : '.'}</> }
        : { key: 'check', state: 'current', title: 'Payment verification', detail: 'Your payment is being verified against the bank statement, typically within 5 business days. Please note that international bank transfers may require additional processing time before the funds are received.' },
      payment.status === 'approved'
        ? { key: 'confirmed', state: 'done', title: 'Payment confirmed', detail: `Confirmed${reviewDay ? ` on ${reviewDay}` : ''}. We have emailed you, and your e-receipt is here.`,
          action: receipt && <button type="button" className="reg-btn reg-btn-secondary reg-btn-small" onClick={() => openReceipt({
            person: country ? null : { name: d.nationalRepresentativeName, role: kind === 'jury' ? 'Jury member' : 'Volunteer' },
            organisation: receipt.invoiceRecipientName ?? (country ? d.countryTerritory : d.nationalRepresentativeName), country: d.countryTerritory, recipientAddress: receipt.invoiceRecipientAddress,
            reference: receipt.paymentReference, receiptNumber: receipt.receiptNumber!, amountPaid: Number(receipt.amountDue), currency: receipt.currency,
            tierLabel: !country ? null : receipt.feeTier === 'early_bird' ? 'Early bird' : 'Regular', approvedAt: receipt.reviewedAt,
          })}><Download size={16} aria-hidden="true" />Download the e-receipt</button> }
        : { key: 'confirmed', state: 'later', title: 'Payment confirmed', detail: 'We email you, and your e-receipt appears here.' },
    ],
  }
  const singleRoomsChosen = [...d.singleRooms.teamLeaders, ...d.singleRooms.observers].filter(Boolean).length
  // One person already saved is named; anything else is counted.
  const onlyEdited = sectionEdited.length === 1 && activeId === 'people' ? sectionRecords.find((r) => keyOf(r.id) === sectionEdited[0] && !isNew(r.id)) : undefined
  const editedName = !country ? (activeId === 'people' ? (sectionEdited.every((k) => k === keyOf(own?.id ?? OWN_NEW)) ? 'your details' : sectionEdited.length === 1 ? 'your observer’s details' : 'your details and your observer’s') : 'your travel')
    : onlyEdited?.label ?? `${sectionEdited.length === 1 ? 'one' : sectionEdited.length} ${sectionEdited.length === 1 ? section.records?.noun ?? 'record' : section.records?.plural ?? 'records'}`
  const unsavedNames: Record<string, string> = {
    setup: country ? 'Team and observers' : 'Room', invoice: 'the invoice details', welfare: 'the note for the welfare team', consent: 'the consent answers',
    proof: 'the proof of payment files not sent yet',
    record: editedName,
  }
  // A jury member's or volunteer's own record asks for their photo, from the first visit.
  const photoHere = activeId === 'people' && !country && currentRecord !== undefined && currentRecord.id === (own?.id ?? OWN_NEW)
  const photo = own && photoFor(own, data.attachments)

  /* submit: where every step stands ----------------------------------- */
  const paymentStatus = payment?.status
  // Everyone in People, the Team Leaders named in Team and observers among them.
  const peopleCount = data.members.length
  /** A jury member or volunteer on their own: every text is about one person. */
  const alone = !country && peopleCount < 2
  const peopleToFinish = (records.people ?? []).filter((r) => r.status === 'attention' && !isNew(r.id)).length
  const flightsIn = data.travelRecords.filter((t) => tripComplete(t)).length
  // Who is not on any arrival or departure yet: their badges wait for it.
  const offTrips = (direction: 'arrival' | 'departure') => riders
    .filter((m) => !data.travelRecords.some((t) => t.direction === direction && t.memberIds.includes(m.id)))
    .map((m) => (data.members.some((x) => x.id !== m.id && x.displayName === m.displayName) ? tellApart(m, data) : m.badgeName || m.displayName))
  // Of a jury member and their observer, one on no flight while the other's is entered: said above the form.
  const offTheirTrips = country || riders.length < 2 ? [] : (['arrival', 'departure'] as const)
    .filter((dir) => data.travelRecords.some((t) => t.direction === dir))
    .flatMap((dir) => offTrips(dir).map((name) => `${name} is not on ${dir === 'arrival' ? 'an arrival' : 'a departure'} yet.`))
  const flightsMissing = !askedNothing && (data.travelRecords.some((t) => !tripComplete(t)) || offTrips('arrival').length > 0 || offTrips('departure').length > 0)
  const stays = (single: boolean | undefined) => (single ? 'a single room' : 'a shared room')
  const trackDetail: Record<SectionId, string> = {
    start: '',
    setup: !country ? (steps.has('setup') ? `${d.needsAccommodation === false ? 'No hotel room' : stays(d.singleRooms.teamLeaders[0]).replace('a', 'A')}${d.numberOfObservers ? `; ${stays(d.singleRooms.observers[0])} for your observer` : ''}.` : 'Whether you need a hotel room, and a single one.')
      : steps.has('setup')
      ? `${d.numberOfTeams} ${d.numberOfTeams === 1 ? 'team' : 'teams'}, ${d.numberOfObservers} ${d.numberOfObservers === 1 ? 'observer' : 'observers'}, ${singleRoomsChosen || 'no'} single ${singleRoomsChosen === 1 ? 'room' : 'rooms'}.`
      : 'How many teams and observers, who leads each team, and who would like a single room. This sets your fees.',
    payment: paymentStatus === 'approved' ? `Verified${reviewDay ? ` on ${reviewDay}` : ''}. Your e-receipt is in this step.`
      : paymentStatus === 'awaiting_review' ? `Proof uploaded${proofDay ? ` on ${proofDay}` : ''}. Your payment is being verified against the bank statement, typically within 5 business days.`
      : paymentStatus === 'rejected' ? 'Your proof of payment was returned. Upload a new one.'
      : payment ? 'Invoice details saved. Transfer, then upload the bank’s proof.' : 'Invoice details, the bank transfer, then the proof of transfer.',
    teams: steps.has('teams') ? data.teams.map((t) => `${t.name}: ${t.contestLanguage ?? 'no language yet'}`).join(' · ') : 'Choose each team’s contest language.',
    people: !peopleOpen ? 'Opens once the proof of payment is uploaded.'
      : !country ? (!own ? `Your name, passport details, sizes, food and photo${kind === 'jury' ? ', and whether you bring an observer' : ''}.`
        : todo.people?.length ? 'Started, with something still to fill in.' : peopleCount > 1 ? 'Your details and your observer’s are in.' : 'Your details are in.')
      : `${peopleCount} ${peopleCount === 1 ? 'person' : 'people'} entered${peopleToFinish ? `, ${peopleToFinish} still to finish` : ''}.`,
    welfare: !peopleOpen ? 'Opens with People, once the proof of payment is uploaded.' : isDone('welfare') ? 'Summary checked.' : steps.has('welfare') ? `Checked before ${peopleTitle} was complete: check it again once it is.` : `Check the summary built from ${country ? 'People' : 'Your details, Room'} and Travel, and add any requests.`,
    consent: !peopleOpen ? 'Opens with People, once the proof of payment is uploaded.' : !country && peopleCount < 2 ? (consentDone(data) ? 'Your signed form is uploaded, and your answer ticked.' : 'Your signed form, uploaded, and a tick for your answer.')
      : consentDone(data) ? 'Signed forms uploaded, and everyone’s answer ticked.' : 'A signed form for each person, uploaded, and a tick for each person’s answer.',
    travel: !country ? (!own ? `Whether you live in Thailand; if not, your flights once they are booked, by ${longDate(ev.travelDeadline)}.`
      : !riders.length ? `${peopleCount > 1 ? 'You both live' : 'You live'} in Thailand, so there is nothing to add.`
      : askedNothing ? 'No flights added: you are coming on your own.'
      : everyoneOnTrips ? `Arrival and departure added${flightsMissing ? ', with something still to fill in' : ''}. Changes until ${longDate(ev.travelDeadline)}.`
      : flightsIn ? `Not complete yet: an arrival and a departure are both needed, by ${longDate(ev.travelDeadline)}.`
      : `Whether you live in Thailand; if not, your flights once they are booked, by ${longDate(ev.travelDeadline)}.`)
      : flightsIn ? `${flightsIn} ${flightsIn === 1 ? 'trip' : 'trips'} added${flightsMissing ? ', but not everyone is on an arrival and a departure yet' : ''}. Changes until ${longDate(ev.travelDeadline)}.` : `Flights once they are booked, by ${longDate(ev.travelDeadline)}.`,
    submit: '',
    badges: '',
  }
  type TrackState = StepStatus | 'next'
  type TrackStep = { key: string; title: string; detail: ReactNode; state: TrackState; label: string; to?: SectionId; items?: string[] }
  const trackOf = (s: Section): TrackStep => {
    const st = statusOf(s)
    const state: TrackState = st !== 'locked' && s.id === firstOpenStep?.id ? 'next' : st === 'info' ? 'todo' : st
    // What is still missing shows under People as it is filled in, and under any step saved earlier that has lost
    // something since (a step not started yet already says what it needs).
    const items = st !== 'locked' && (isDone(s.id) || s.id === 'people' || (s.id === 'travel' && !country)) ? todo[s.id] : undefined
    return { key: s.id, title: s.title, detail: trackDetail[s.id], state, label: state === 'next' ? 'Next' : stepLabel(s, st), to: s.id, items }
  }
  // The badges go once the registration is submitted, paid (or nothing owed) and everyone's flights are in (29 Nov 2026).
  const badgesDue = submitted && (!owesFor(data) || paymentStatus === 'approved') && !flightsMissing
  const badgeEmail = mailData?.emails.find((e) => e.purpose === 'badges_issued' || e.purpose === 'badges_updated')
  const badgesSentOn = badgeEmail?.sentAt ?? d.badgesMailed ?? null
  const badgesSent = Boolean(badgesSentOn)
  // What can still change after submitting, and until when (review of 27 Nov 2026: "the change deadline" named no date).
  const [theDetails, theTravel] = country ? ['people’s details', 'flights'] : ['your details', 'your travel']
  const changeUntil = !ev.peopleLocked ? `You can still change ${theDetails} until ${longDate(ev.peopleDeadline)}, and ${theTravel} until ${longDate(ev.travelDeadline)}.`
    : !ev.travelLocked ? `You can still change ${theTravel} until ${longDate(ev.travelDeadline)}.${staff ? '' : ` To change ${theDetails} now, email the organisers.`}`
    : staff ? '' : `To change ${theDetails} or ${theTravel} now, email the organisers.`
  // Submitting is the last step of the registration, done on this page.
  const submitStep: TrackStep = {
    key: 'submit', title: 'Submit registration', state: submitted ? 'done' : ready ? 'next' : 'waiting', label: submitted ? 'Done' : ready ? 'Next' : statusLabel.waiting,
    detail: submitted ? `Submitted${d.submittedAt ? ` on ${dayOf(d.submittedAt)}` : ''}. ${changeUntil}`
      : ready ? 'Everything is in. Submit with the button at the top of this page.' : 'Once the steps above are done, you submit here, on this page.',
  }
  const phases: { title: string; steps: TrackStep[] }[] = [
    { title: 'Your account', steps: [
      { key: 'code', title: 'Invitation code', detail: country ? `Linked this account to ${d.countryTerritory}.` : `Registering as ${kind === 'jury' ? 'a jury member' : 'a volunteer'}.`, state: 'done', label: 'Done' },
      { key: 'account', title: 'Your account', detail: `${d.teamLeaderEmail}, email verified.`, state: 'done', label: 'Done' },
    ] },
    { title: 'Registration', steps: [...numbered.filter((s) => s.id !== 'submit').map(trackOf), submitStep] },
    { title: 'Before the Olympiad', steps: [
      // The organisers email the letters themselves (visa letters are made by hand).
      !alone
        ? { key: 'letters', title: 'Invitation letters', detail: paymentStatus === 'approved' ? 'Your payment is confirmed, so letters for visa applications follow by email.' : 'One for each person, sent once the payment is confirmed.', state: 'after', label: 'Later' }
        : { key: 'letters', title: 'Invitation letter', detail: `For a visa application, if you need one: ${!owesFor(data) ? (submitted ? 'the organisers email it to you.' : 'sent by email after you submit.') : paymentStatus === 'approved' ? 'your payment is confirmed, so it follows by email.' : 'sent by email once the payment is confirmed.'}`, state: 'after', label: 'Later' },
      { key: 'badges', title: alone ? 'QR badge' : 'QR badges', detail: badgesSent ? `Emailed to ${d.teamLeaderEmail}${badgesSentOn ? ` on ${dayOf(badgesSentOn)}` : ''}. Check ${alone ? 'your name on it' : 'each name on them'}.` : badgesDue ? <>Everything is in, so {alone ? 'it is on its' : 'they are on their'} way: <EmailName subject={mail.badges(country, d.countryTerritory)} />.</> : !country ? `Emailed to you as ${alone ? 'a PDF' : 'PDFs'} once you submit${owesFor(data) ? ', the payment is confirmed' : ''} and your travel is in.` : 'Emailed to you as PDFs once the payment is confirmed and everyone’s arrival and departure are in.', state: badgesSent ? 'done' : 'after', label: badgesSent ? 'Sent' : badgesDue ? 'On its way' : 'Later', to: 'badges' },
      { key: 'arrival', title: 'Arrival in Bangkok', detail: `${kind === 'volunteer' ? 'Before the teams, who arrive on 21 July 2027.' : 'From 21 July 2027.'} Badges are scanned at the arrival desk.`, state: 'after', label: 'Later' },
    ] },
  ]

  // The card on Submit: the one thing to do next (at the top), or submitting once everything is in (at the end).
  const nextUp = firstOpenStep ?? numbered[0]
  const nextStep: { tone: 'go' | 'warn' | 'done'; title: string; body: ReactNode; to?: SectionId; cta?: string; submit?: boolean } =
    submitted ? { tone: 'done', title: 'Submitted. Thank you.', ...(flightsMissing ? { to: 'travel' as const, cta: 'Add flight details' } : {}),
      body: <>A confirmation{owesFor(data) ? ' with your invoice' : ''} went to {d.teamLeaderEmail}. {!owesFor(data) || paymentStatus === 'approved' ? '' : paymentStatus === 'rejected' ? 'Your proof of payment was returned: please send a new one in Payment. ' : 'Your payment is verified next. '}{changeUntil}</> }
    : paymentStatus === 'rejected' ? { tone: 'warn', title: 'Action needed: upload a new proof of payment', to: 'payment', cta: 'Go to Payment',
      body: <>Your proof of transfer could not be matched to the payment.{payment?.reviewNote ? <> The note: “{payment.reviewNote}”</> : null}</> }
    : ready ? { tone: 'go', title: 'Everything is in. Submit your registration.', submit: true,
      body: `Read and tick the two notices below, then submit. Anything you want to check first opens from the list of steps. ${changeUntil}` }
    : { tone: 'go', title: `Next: ${nextUp.title}`, to: nextUp.id, cta: `Continue to ${nextUp.title}`,
      body: <>{isDone(nextUp.id) && todo[nextUp.id]?.length ? `${todo[nextUp.id]!.join('; ')}.` : trackDetail[nextUp.id]}{paymentStatus === 'awaiting_review' && <> Your proof of payment is being verified; carry on meanwhile.</>}</> }

  // Registration steps keep the numbers the step rail gives them.
  const trackMark = (step: TrackStep) => step.state === 'done' ? <Check size={15} strokeWidth={3} />
    : step.state === 'pending' ? <Clock size={14} strokeWidth={2.4} />
    : step.state === 'locked' ? <Lock size={14} strokeWidth={2.4} />
    : step.state === 'after' ? <Clock size={14} />
    : stepNumber(sectionList.find((s) => s.id === (step.to ?? step.key)) ?? sectionList[0])

  // Before submitting (IOL Board, 16 Nov 2026): the royal reception's dress code and protocol, and travel insurance. Until the
  // protocol is written, the tick promises to read it when it comes by email (IOL Board, 21 Dec 2026: people do not come
  // back to the portal once registered), rather than to have read it.
  const dressPending = /will be (published|sent)/i.test(ev.dressCode)
  const notices = (
    <Card id="submit-notices" title={submitted ? 'What you confirmed' : 'Before you submit'} intro={submitted ? undefined : 'Please read both and tick each box. Submitting needs both.'}>
      <div className="reg-notices">
        <div className="reg-notice">
          <h4>Royal reception: dress code and protocol</h4>
          <NoticeText text={ev.dressCode} />
          {submitted
            ? <p className="reg-hint"><Check size={14} strokeWidth={3} aria-hidden="true" /> Confirmed{d.dressCodeAcknowledgedAt ? ` on ${dayOf(d.dressCodeAcknowledgedAt)}` : ''}.</p>
            : <label className="reg-check"><input type="checkbox" id="ack-dress-code" checked={acks.dressCode} onChange={(e) => { setAcks((a) => ({ ...a, dressCode: e.target.checked })); setSectionError(null) }} />
              <span>{dressPending
                ? (country ? 'I have read the dress code, will read the protocol when it is sent to me by email, and will make sure everyone in my delegation follows them.' : 'I have read the dress code, will read the protocol when it is sent to me by email, and will follow them.')
                : (country ? 'I have read the dress code and protocol, and will make sure everyone in my delegation follows them.' : 'I have read the dress code and protocol, and will follow them.')}</span></label>}
        </div>
        <div className="reg-notice">
          <h4>Travel insurance</h4>
          <p>We strongly recommend that everyone travels with insurance covering medical treatment and accidents. Each participant is responsible for their own personal accident and medical expenses.</p>
          {submitted
            ? <p className="reg-hint"><Check size={14} strokeWidth={3} aria-hidden="true" /> Confirmed{d.insuranceAcknowledgedAt ? ` on ${dayOf(d.insuranceAcknowledgedAt)}` : ''}.</p>
            : <label className="reg-check"><input type="checkbox" id="ack-insurance" checked={acks.insurance} onChange={(e) => { setAcks((a) => ({ ...a, insurance: e.target.checked })); setSectionError(null) }} />
              <span>{country ? 'I understand that each person in my delegation is responsible for their own accident and medical expenses, and that travel insurance is recommended.' : 'I understand that I am responsible for my own accident and medical expenses, and that travel insurance is recommended.'}</span></label>}
        </div>
      </div>
    </Card>
  )

  // Submit opens with where things stand and, until everything is in, the steps still to finish, each one a link
  // (UX overhaul, 17 Dec 2026). The two notices and the Submit button follow; the whole track is folded below them.
  const blockers = main.filter((s) => s.required && s.id !== 'submit' && (needsWork(s) || statusOf(s) === 'locked'))
  const nextCard = (
    <div className={`reg-home-next is-${nextStep.tone}`}>
      <div>
        {nextStep.tone === 'done' && <span className="reg-home-done" aria-hidden="true"><Check size={26} strokeWidth={3} /></span>}
        <h3>{nextStep.title}</h3>
        <p>{nextStep.body}</p>
        {!submitted && !ready && blockers.length > 0 && (
          <div className="reg-blockers">
            <h4>Still to finish before you submit</h4>
            <ul>
              {blockers.map((s) => {
                // A step whose one missing item is already its label says it once.
                const items = trackOf(s).items?.filter((item) => item !== stepLabel(s))
                return (
                  <li key={s.id}>
                    <button type="button" className="reg-inline-btn" onClick={() => open(s.id)}>{s.title}</button>
                    <span className="reg-blocker-label">{stepLabel(s)}</span>
                    {items && items.length > 0 && <ul>{items.map((item) => <li key={item}>{item}</li>)}</ul>}
                  </li>
                )
              })}
            </ul>
          </div>
        )}
      </div>
      {!nextStep.submit && nextStep.to && <button type="button" className="reg-btn reg-btn-primary" onClick={() => open(nextStep.to!)}>{nextStep.cta} <ArrowRight size={18} aria-hidden="true" /></button>}
    </div>
  )
  const submitBar = !submitted && (
    <div className="reg-submit-bar">
      <button type="button" className="reg-btn reg-btn-primary" disabled={busy || !ready} onClick={submit}>{busy ? 'Submitting…' : 'Submit registration'} <Send size={17} aria-hidden="true" /></button>
      {!ready && <p className="reg-hint">{blockers.length === 1 ? 'Opens once the step above is finished.' : `Opens once the ${blockers.length || ''} steps above are finished.`.replace('  ', ' ')}</p>}
      <Alert>{sectionError}</Alert>
    </div>
  )

  // Who has the ball, outside this page: things you are waiting on (a bank transfer, signatures, flights to book), and
  // things the organisers are doing, with the email that says when it is done (29 Nov 2026).
  const withYou: { key: string; text: ReactNode; to: SectionId }[] = []
  const withUs: { key: string; text: ReactNode; to?: SectionId }[] = []
  if (owesFor(data) && (!payment || payment.status === 'awaiting_proof')) withYou.push({ key: 'transfer', to: 'payment', text: <>The bank transfer{country && data.fees.tier === 'early_bird' ? <> (by {longDate(ev.earlyBirdEnds)} for the early bird rate)</> : <> (by {longDate(country ? ev.registrationEnds : data.fees.dueDate)})</>}, then its proof uploaded in Payment.</> })
  if (payment?.status === 'rejected') withYou.push({ key: 'reproof', to: 'payment', text: 'A new proof of payment: the last one was returned.' })
  if (peopleOpen && consentFiles(data).length === 0 && data.members.length > 0) withYou.push({ key: 'consent', to: 'consent', text: guardianSigns(data) ? 'The signed consent forms (a parent or guardian signs for anyone under 20 on 21 July 2027).' : data.members.length > 1 ? 'The signed consent forms, yours and your observer’s.' : 'Your signed consent form.' })
  if (flightsMissing && data.members.length > 0) withYou.push({ key: 'flights', to: 'travel', text: country ? <>Flights, once booked: everyone on an arrival and a departure by {longDate(ev.travelDeadline)}.</>
    : <>Your flights, once booked: an arrival and a departure by {longDate(ev.travelDeadline)}{submitted ? '' : ', or a tick if you live in Thailand'}.</> })
  if (paymentStatus === 'awaiting_review') withUs.push({ key: 'finance', to: 'payment', text: <>Your proof of payment is being verified{proofDay ? ` (uploaded ${proofDay})` : ''}, typically within 5 business days. Then <EmailName subject={mail.paymentConfirmed} />.</> })
  if (badgesDue && !badgesSent) withUs.push({ key: 'badges', to: 'badges', text: <>Your QR badges are on their way: <EmailName subject={mail.badges(country, d.countryTerritory)} />.</> })
  if (submitted && data.travelRecords.some((t) => t.transport !== 'own') && !mailData?.emails.some((e) => e.purpose === 'pickup_schedule')) withUs.push({ key: 'pickup', to: 'travel', text: <>Airport pickup times, once the organisers plan the buses: <EmailName subject={mail.pickup} />.</> })
  const waitingCard = (withYou.length > 0 || withUs.length > 0) && (
    <section className="reg-card reg-waiting" aria-labelledby="waiting-title">
      <h3 id="waiting-title">Waiting on</h3>
      <div className="reg-waiting-cols">
        {[['With you', withYou], ['With the organisers', withUs]].map(([label, items]) => (items as typeof withUs).length > 0 && (
          <div key={label as string}>
            <h4>{label as string}</h4>
            <ul>{(items as typeof withUs).map((item) => <li key={item.key}>{item.text}{item.to && item.to !== activeId && <> <button type="button" className="reg-inline-btn" onClick={() => open(item.to!)}>Open {sectionList.find((x) => x.id === item.to)?.title}</button></>}</li>)}</ul>
          </div>
        ))}
      </div>
    </section>
  )

  // Every email sent to the registration, newest first: a lost or deleted one can be found again here (29 Nov 2026).
  const sentEmails = mailData?.emails ?? []
  const emailsCard = sentEmails.length > 0 && (
    <details className="reg-card reg-emails">
      <summary><h3>Emails we sent you <span className="reg-muted">({sentEmails.length})</span></h3></summary>
      <p className="reg-hint">From {mail.from}, to {d.teamLeaderEmail}. Not in your inbox? Check the spam folder, and add {mail.from} to your contacts so the next ones arrive.</p>
      <ul>
        {sentEmails.map((e) => {
          const to = emailStep[e.purpose]
          return (
            <li key={e.id}>
              <span className="reg-emails-day">{dayOf(e.sentAt)}</span>
              <span>{e.subject}{e.status === 'failed' ? <strong className="reg-emails-failed"> Could not be delivered: write to {mail.from}.</strong> : null}</span>
              {to && <button type="button" className="reg-inline-btn" onClick={() => open(to)}>{sectionList.find((x) => x.id === to)?.title}</button>}
            </li>
          )
        })}
      </ul>
    </details>
  )

  const overview = (
    <div className="reg-home">
      {nextCard}
      {!submitted && notices}
      {submitBar}
      {waitingCard}

      <details className="reg-fold reg-track-fold">
      <summary>Where every step stands</summary>
      <div className="reg-track">
        {phases.map((phase) => (
            <div className="reg-track-phase" key={phase.title}>
              <h3>{phase.title}</h3>
              <ol>
                {phase.steps.map((step) => (
                  <li key={step.key} className={`is-${step.state}`} aria-current={step.state === 'next' ? 'step' : undefined}>
                    <span className="reg-track-mark" aria-hidden="true">{trackMark(step)}</span>
                    <div className="reg-track-body">
                      <p className="reg-track-title">
                        {step.to && step.state !== 'after' ? <button type="button" onClick={() => open(step.to!)}>{step.title}</button> : <strong>{step.title}</strong>}
                        <span className="reg-track-label">{step.label}</span>
                      </p>
                      <p className="reg-track-detail">{step.detail}</p>
                      {step.items && step.items.length > 0 && (
                        <ul className="reg-track-todo" aria-label={`Still to do in ${step.title}`}>
                          {step.items.map((item) => <li key={item}>{item}</li>)}
                        </ul>
                      )}
                    </div>
                  </li>
                ))}
              </ol>
            </div>
        ))}
      </div>
      </details>

      {submitted && notices}
      {emailsCard}

      <div className="reg-home-foot">
        <dl>
          {country && !paymentDone && <div><dt>Early bird rate</dt><dd>Fees transferred by {longDate(ev.earlyBirdEnds)}</dd></div>}
          {owesFor(data) && !paymentDone && <div><dt>{country ? 'Regular rate ends' : 'Payment due'}</dt><dd>{longDate(country ? ev.registrationEnds : data.fees.dueDate)}</dd></div>}
          {country && <div><dt>Contest languages</dt><dd>Can change until {longDate(ev.languageLock)}</dd></div>}
          <div><dt>{country ? 'People details' : 'Your details'}</dt><dd>By {longDate(ev.peopleDeadline)}</dd></div>
          <div><dt>{country || riders.length ? 'Flights' : 'Travel'}</dt><dd>Add and change until {longDate(ev.travelDeadline)}</dd></div>
          <div className="is-event"><dt>The Olympiad</dt><dd>21–28 July 2027, Bangkok</dd></div>
        </dl>
        <p>Questions about your registration? See the <a href={guideOf[kind]} target="_blank" rel="noreferrer">guide</a>, or write to <a href="mailto:iol2027.th@gmail.com">iol2027.th@gmail.com</a>.</p>
      </div>
    </div>
  )

  const answer = () => {
    const question = ask
    askRef.current?.close()
    question?.onGo()
  }
  // The national representative as a Team Leader comes from Team and observers, and a jury member's or volunteer's own
  // record from the first step: those cannot be removed here.
  const fixedRecord = (id: string) => { const m = data.members.find((x) => x.id === id); return Boolean(m && (isOwnLeader(m, data) || ['jury', 'volunteer'].includes(m.role))) }
  // After the People deadline only the organisers change people (1 Dec 2026), from the back office.
  const peopleClosed = isClosed(data, 'people')
  const travelClosed = isClosed(data, 'travel')
  const closedHere = activeId === 'people' ? peopleClosed : activeId === 'travel' && travelClosed
  // What is left to change after submitting, for the line under the name.
  const canStillChange = [!peopleClosed && (country ? 'people' : 'details'), !travelClosed && 'travel'].filter(Boolean).join(' and ')
  const canAdd = country && !peopleClosed && newPeople.length < placesLeft.contestant + placesLeft.team_leader + placesLeft.observer

  // Quick ways to fill a trip's people, shown under "People on this trip" (feedback of 17 Dec 2026): everyone not
  // already on another trip in the same direction, or, on a departure, the people of one arrival.
  const tripTools = (() => {
    if (!country || activeId !== 'travel' || travelClosed || !currentRecord || data.members.length < 2) return undefined
    const directionOf = (id: string) => (isNew(id) ? newTrips.find((t) => t.id === id)?.direction ?? id.split('-')[1] : data.travelRecords.find((t) => t.id === id)?.direction)
    const departure = directionOf(currentRecord.id) === 'departure'
    const arrivals = (records.travel ?? []).filter((r) => directionOf(r.id) === 'arrival')
    // Small pill buttons, as they act on the boxes below rather than lead somewhere.
    return <>
      {allTicked
        ? <button type="button" className="reg-btn reg-btn-secondary reg-btn-small" onClick={() => tickPeople(currentRecord.id, () => false)}><X size={16} aria-hidden="true" />Untick everyone</button>
        : <button type="button" className="reg-btn reg-btn-secondary reg-btn-small" onClick={() => tickPeople(currentRecord.id, () => true)}><CheckCheck size={16} aria-hidden="true" />Tick everyone available</button>}
      {departure && arrivals.map((a) => (
        <button key={a.id} type="button" className="reg-btn reg-btn-secondary reg-btn-small" onClick={() => tickPeople(currentRecord.id, (memberId) => idsOn(a.id).includes(memberId))}><Copy size={15} aria-hidden="true" />Same as {a.label.toLowerCase()}</button>
      ))}
    </>
  })()
  // Each team has its own colour in the People list, so two teams are told apart at a glance (meeting of 22 Dec 2026).
  const groupTone = (group: string) => { const i = data.teams.findIndex((t) => t.name === group); return i < 0 ? '' : ` is-team-${i + 1}` }
  // Removing is on each card in the list (the user, 22 Dec 2026), for anyone who can be removed: not the national
  // representative's own record, a jury member's or volunteer's, nor anyone after the deadline.
  const removeFor = (record: PortalRecord) => {
    const { id, label } = record
    const what = activeId === 'people' ? 'person' : activeId === 'travel' ? 'trip' : undefined
    if (!what) return undefined
    if (isNew(id) ? !newPeople.includes(id) && !newTrips.some((t) => t.id === id)
      : what === 'person' ? peopleClosed || fixedRecord(id) : travelClosed) return undefined
    return () => { void remove(what, id, label) }
  }
  // The list's scrollbar shows while it scrolls and fades away after (the user, 22 Dec 2026).
  const showScrollbar = (e: UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget
    el.dataset.scrolling = ''
    window.clearTimeout(scrollTimer.current)
    scrollTimer.current = window.setTimeout(() => { delete el.dataset.scrolling }, 900)
  }
  // Fields to mark: a role or team with no place left, and the required answers still empty on someone already saved.
  const openDraft = currentRecord && drafts[keyOf(currentRecord.id)]
  const missingNow = !currentRecord ? [] : gaps?.id === currentRecord.id ? gaps.labels : openDraft ? missingIn(currentRecord.id, formOf(openDraft))
    : activeId === 'teams' ? (currentRecord.status === 'attention' ? ['Team contest language'] : []) : currentRecord.missing ?? []
  const isMissing = (f: Field) => missingNow.some((label) => label === f.label || label === f.thai?.label || (label === 'Contest accessibility' && f.label === ACCESS_ANSWER))
  const noPlace = activeId === 'people' && currentRecord ? placeProblem(currentRecord.id) : null
  // Only for the form it was read from: a record opened again starts from its draft or its saved answers.
  const opensNow = opened && opened.id === currentRecord?.id && opened.form === editorRef.current ? opened.opens : undefined
  const control = (f: Field, tools?: ReactNode) => (
    <FieldControl key={f.label} field={opensNow?.[f.label] ? { ...f, ...opensNow[f.label] } : f} idPrefix={`${activeId}-${currentRecord!.id}`} error={fieldErrors[f.label] ?? (noPlace?.field === f.label ? noPlace.text : undefined)} below={f.label === 'Role' || f.label === 'Team assignment'}
      missing={isMissing(f)} tools={tools} onEdit={() => { touch(currentRecord!.id); checkGaps() }} />
  )
  const unsavedText = sectionEdited.length === 1 || !country || !section.records ? 'Unsaved changes' : `Unsaved changes in ${sectionEdited.length} ${section.records.plural}`
  // One person has no list to choose from: their form has the whole width, with two buttons above it where there are two
  // things to fill in, an arrival and a departure or a jury member and their observer (the user, 1 Jan 2027).
  const tabbed = !country && sectionRecords.length > 1
  const tabOf = (record: PortalRecord) => {
    if (activeId === 'travel') {
      const departure = record.label.startsWith('Departure')
      return { icon: departure ? 'departure' as const : 'arrival' as const, title: record.label, words: record.meta, called: `your ${record.label.toLowerCase()}` }
    }
    const mine = record.id === (own?.id ?? OWN_NEW)
    const named = isNew(record.id) ? '' : record.label
    return { icon: mine ? 'self' as const : 'observer' as const, title: mine ? 'You' : 'Your observer', detail: named, words: record.status === 'complete' ? 'Complete' : record.meta, called: mine ? 'your own details' : 'your observer’s details' }
  }
  const following = !tabbed ? undefined : sectionRecords.slice(sectionRecords.findIndex((r) => r.id === currentRecord?.id) + 1).find((r) => r.status !== 'complete')
  // A country removes a person or a trip with the cross on its card in the list; one person has no list.
  const removeOpen = !country && activeId === 'travel' && currentRecord ? removeFor(currentRecord) : undefined
  const recordForm = currentRecord && (
    <form id="record-form" ref={editorRef} className={`reg-record-editor${currentRecord.fields.some((f) => f.label === 'Thai national' && f.value) ? ' reg-thai-id' : ''}`} onSubmit={saveRecords} noValidate key={currentRecord.id} data-dirty-key="record"
      onChange={(e) => {
        const target = e.target as unknown as HTMLInputElement
        if (target.type === 'file') return
        touch(currentRecord.id)
        checkGaps()
        if (activeId === 'people' && target.name === 'Team assignment') setPicks((p) => ({ ...p, [currentRecord.id]: target.value }))
        if (target.name === TRIP_PEOPLE) setAllTicked(everyoneTicked())
        if (activeId === 'people') followOfficialName(e.currentTarget, target, isNew(currentRecord.id))
        // A new role asks its own questions: the form is drawn again for it, keeping what is typed.
        if (activeId === 'people' && target.name === 'Role' && roleFromLabel(target.value)) {
          snapshot()
          setPersonRoles((r) => ({ ...r, [currentRecord.id]: roleFromLabel(target.value)! }))
        }
        if (activeId === 'travel' && (target.name === transportLabel('arrival') || target.name === transportLabel('departure'))) {
          const own = target.value === transportChoices.arrival[1] || target.value === transportChoices.departure[1]
          setTripModes((m) => ({ ...m, [currentRecord.id]: own ? 'own' : 'organisers' }))
          // The organisers' transfer fixes the date (it runs on one day): the greyed-out field shows that day.
          const dateInput = e.currentTarget.querySelector<HTMLInputElement>('input[name="Date"]')
          // Your own date is yours to give: never the transfer's day by default, and back if you change your mind.
          if (dateInput && !own) dateInput.dataset.own = dateInput.value
          if (dateInput && own) dateInput.value = dateInput.dataset.own ?? data.travelRecords.find((t) => t.id === currentRecord.id)?.localDate ?? ''
          if (dateInput && !own) dateInput.value = transferDays(data.event)[target.name === transportLabel('departure') ? 'departure' : 'arrival']
        }
      }}>
      {country && <button type="button" className="reg-btn-link reg-back-to-list" onClick={() => { snapshot(); setRecordOpen(false) }}><ArrowLeft size={16} aria-hidden="true" />All {section.records?.plural}</button>}
      {/* Under the two buttons, the one pressed is the heading already. */}
      <div className={`reg-editor-head${tabbed ? ' reg-visually-hidden' : ''}`}>
        <h3>{currentRecord.label}</h3>
        {recordChip(currentRecord)}
      </div>
      {currentRecord.missing && currentRecord.missing.length > 0 && (
        <p className="reg-aside reg-aside-warn reg-still"><CircleAlert size={18} aria-hidden="true" /><span><strong>Still needed:</strong> {currentRecord.missing.map((label, i) => (
          <span key={label}>{i > 0 && ', '}{closedHere ? inSentence(label) : <button type="button" className="reg-inline-btn" onClick={() => focusField(label)}>{inSentence(label)}</button>}</span>
        ))}.</span></p>
      )}
      {currentRecord.notice && <p className="reg-aside reg-aside-warn"><CircleAlert size={18} aria-hidden="true" /><span>{currentRecord.notice}</span></p>}
      {currentRecord.facts && <Facts compact items={currentRecord.facts} />}
      {/* Closed: everything can be read, nothing typed only to be refused on saving. */}
      <fieldset className="reg-closable" disabled={closedHere}>
      {groupFields(currentRecord.fields).map((group) => group.legend ? (
        <fieldset className="reg-fieldset" key={group.legend}>
          <legend>{group.legend}</legend>
          {group.note && <p className="reg-hint">{group.note}</p>}
          <div className="reg-grid">{group.fields.map((f) => control(f))}</div>
        </fieldset>
      ) : (
        <div className="reg-grid" key="fields">{group.fields.map((f) => control(f, f.label === TRIP_PEOPLE ? tripTools : undefined))}</div>
      ))}
      {photoHere && (
        <PhotoField key={photo?.id ?? 'none'} busy={busy} current={Boolean(photo)}
          hint={`For the ${kind === 'jury' ? 'Jury' : 'Volunteers'} page of the IOL 2027 website: a clear, recent photo of your face, like a passport photo. JPG, PNG or HEIC (iPhone). Then move and zoom it to fit the frame.`}
          onSave={uploadPhoto} />
      )}
      </fieldset>
      {!country && (following || removeOpen) && (
        <div className="reg-editor-foot">
          {following && <button type="button" className="reg-btn-link" onClick={() => followOn(following.id)}>Next: {tabOf(following).called}<ArrowRight size={16} aria-hidden="true" /></button>}
          {removeOpen && <button type="button" className="reg-btn-link reg-btn-remove" disabled={busy} onClick={removeOpen}>Remove this {currentRecord.label.replace(/ \d+$/, '').toLowerCase()}</button>}
        </div>
      )}
    </form>
  )
  // Said above the form where there is no list to say it in.
  const closedNote = !country && activeId === 'people' && peopleClosed && (
    <p className="reg-aside"><Info size={18} aria-hidden="true" /><span>Details closed on {longDate(ev.peopleDeadline)}. To change them now, email the organisers at <a href="mailto:iol2027.th@gmail.com">iol2027.th@gmail.com</a>.</span></p>
  )
  const recordsCard = section.records && !locked && (!country ? (recordForm && (
    <div className="reg-card reg-records is-single">
      {closedNote}
      {tabbed && <RecordTabs label={activeId === 'travel' ? 'Your arrival and departure' : 'Your details and your observer’s'} records={sectionRecords} currentId={currentRecord?.id} unsaved={(id) => edited.includes(keyOf(id))} tabOf={tabOf} onChoose={chooseRecord} />}
      {activeId === 'travel' && riders.length > 1 && !travelClosed && (
        <p className="reg-hint reg-tab-note">You and your observer are on the same flights unless you say otherwise. On different ones? <button type="button" className="reg-inline-btn" onClick={() => addTrip('arrival')}>Add another arrival</button> or <button type="button" className="reg-inline-btn" onClick={() => addTrip('departure')}>another departure</button>, and tick who is on each.</p>
      )}
      {activeId === 'travel' && offTheirTrips.length > 0 && (
        <p className="reg-aside reg-aside-warn"><CircleAlert size={18} aria-hidden="true" /><span>{offTheirTrips.join(' ')}{!travelClosed && ` Tick them under “${TRIP_PEOPLE}” if they are on that flight, or add another for them.`}</span></p>
      )}
      {recordForm}
    </div>
  )) : (
    <div className={`reg-card reg-records${recordOpen ? ' is-open' : ''}`}>
      <div className="reg-record-list" onScroll={showScrollbar}>
        <div className="reg-record-list-head">
          <h3>{activeId === 'travel' ? 'Flights' : (() => { const n = sectionRecords.filter((r) => !isNew(r.id)).length; return `${n} ${n === 1 ? section.records.noun : section.records.plural}` })()}</h3>
          {activeId === 'people' && canAdd && <button type="button" className="reg-btn-link" onClick={addPerson}><UserPlus size={16} aria-hidden="true" />{country ? 'Add person' : 'Add your observer'}</button>}
        </div>
        {activeId === 'people' && peopleClosed && <p className="reg-hint">Details closed on {longDate(ev.peopleDeadline)}. To change someone’s details now, email the organisers at <a href="mailto:iol2027.th@gmail.com">iol2027.th@gmail.com</a>.</p>}
        {activeId === 'people' && !canAdd && !peopleClosed && kind !== 'volunteer' && <p className="reg-hint">{placesLeft.observer < 0 || placesLeft.contestant < 0
          // More people than chosen: an observer taken off in the first step after being added (recheck of 30 Nov 2026).
          ? <>More people here than chosen in {setupTitle}. Remove the extra one, or change {setupTitle}{proofIn && !staff ? ' (email the organisers, now that the proof of payment is in)' : ''}.</>
          : <>Everyone is in: {country ? `four contestants for each team, the Team Leaders and ${d.numberOfObservers === 1 ? 'the observer' : d.numberOfObservers ? `the ${d.numberOfObservers} observers` : 'no observers'} chosen in ${setupTitle}` : 'you, and your observer if you bring one'}. To add someone, change {setupTitle}{staff ? '.' : ' (before the proof of payment), or email the organisers.'}</>}</p>}
        {activeId === 'people' && canAdd && country && <p className="reg-hint">Still to add: {listNames([placesLeft.team_leader > 0 && `${placesLeft.team_leader} ${placesLeft.team_leader === 1 ? 'Team Leader' : 'Team Leaders'}`, placesLeft.contestant > 0 && `${placesLeft.contestant} ${placesLeft.contestant === 1 ? 'contestant' : 'contestants'}`, placesLeft.observer > 0 && `${placesLeft.observer} ${placesLeft.observer === 1 ? 'observer' : 'observers'}`].filter((x): x is string => Boolean(x)))}.</p>}
        {activeId === 'travel' && <p className="reg-hint">Add each flight once it is booked. People on different flights? Add an arrival or departure for each flight, and tick who is on it.</p>}
        <RecordList key={activeId} records={sectionRecords} currentId={currentRecord?.id} toneOf={groupTone} onChoose={chooseRecord} onRemove={removeFor} busy={busy} reveal={revealed} savedFrom={savedFrom}
          chip={(record) => (edited.includes(keyOf(record.id)) ? <span className="reg-chip is-unsaved">Unsaved</span> : recordChip(record))} />
        {/* After the travel deadline only the organisers change flights: no form to fill in only to be refused. */}
        {activeId === 'travel' && (travelClosed
          ? <p className="reg-hint">Travel closed on {longDate(data.event.travelDeadline)}. To change a flight now, email the organisers at <a href="mailto:iol2027.th@gmail.com">iol2027.th@gmail.com</a>.</p>
          : (
            <div className="reg-record-adds">
              {(['arrival', 'departure'] as const).map((dir) => (
                <button key={dir} type="button" className="reg-btn-link reg-add-link" onClick={() => addTrip(dir)}><Plus size={16} aria-hidden="true" />Add another {dir}</button>
              ))}
            </div>
          ))}
        {activeId === 'travel' && data.travelRecords.length > 0 && data.members.length > 0 && (['arrival', 'departure'] as const).map((dir) => {
          const left = offTrips(dir)
          return left.length ? <p key={dir} className="reg-hint reg-off-trip">Not on {dir === 'arrival' ? 'an arrival' : 'a departure'} yet: {left.join(', ')}.</p> : null
        })}
      </div>

      {recordForm}
    </div>
  ))

  // Under the title, each thing once: a jury member's or volunteer's own name is the title already.
  const name = d.nationalRepresentativeName
  const bringsObserver = d.numberOfObservers > 0
  // The observer sets a fee, so the choice locks with the room's: once the proof of payment is in, or after submitting.
  const observerLock = staff ? undefined : proofIn ? 'your proof of payment has been uploaded' : submitted ? 'your registration has been submitted' : peopleClosed ? `people’s details closed on ${longDate(ev.peopleDeadline)}` : undefined
  const strayObserver = bringsObserver ? undefined : observerRecords[0]
  // Travel, Review and the consent form are made from someone's own details, so those come first.
  const detailsFirst = country || own ? undefined
    : activeId === 'travel' ? 'Your travel is kept with your details, so save those first. Your name is enough to start with.'
    : activeId === 'welfare' ? 'This summary is made from Your details, Room and Travel, so save your details first.'
    : activeId === 'consent' ? 'Your consent form has your name and date of birth on it, so fill in your details first.' : undefined
  const headIntro = [
    !name ? d.teamLeaderEmail : country ? name : '',
    `${kindNoun[kind]}${country && d.representativeIsTeamLeader ? ' and Team Leader' : ''}`,
    staff && name ? d.teamLeaderEmail : '',
  ].filter(Boolean).join(' · ')

  return <>
    <PageHead title={country ? d.countryTerritory : name || (kind === 'jury' ? 'Jury registration' : 'Volunteer registration')} session={session} compact={activeId !== 'start'}
      intro={headIntro}
      aside={
        <div className="reg-head-progress">
          <p><strong>{submitted ? 'Submitted' : `${stepsDone} of ${numbered.length}`}</strong>{submitted ? canStillChange && ` · ${country ? '' : 'your '}${canStillChange} can still change` : ` steps done${inProgress ? ` · ${inProgress} in progress` : ''}`}</p>
          <div className="reg-meter" role="progressbar" aria-label="Registration progress" aria-valuemin={0} aria-valuemax={numbered.length} aria-valuenow={stepsDone}
            aria-valuetext={`${stepsDone} of ${numbered.length} steps done${inProgress ? `, ${inProgress} in progress` : ''}`}>
            <span style={{ width: `${(100 * stepsDone) / numbered.length}%` }} />
            {inProgress > 0 && <span className="is-partial" style={{ width: `${(50 * inProgress) / numbered.length}%` }} />}
          </div>
          {activeId !== 'submit' && headNext && (
            <button type="button" className="reg-head-next" onClick={() => open(headNext.id)}>
              Next: {headNext.id === 'submit' ? 'submit your registration' : headNext.title} <ArrowRight size={15} aria-hidden="true" />
            </button>
          )}
        </div>
      }>
      {(country || d.numberOfObservers > 0 || submitted || owesFor(data)) && <ul className="reg-ws-summary" aria-label="Delegation summary">
        {country && <li>{d.numberOfTeams} {d.numberOfTeams === 1 ? 'team' : 'teams'} · {d.numberOfTeams * 4} contestants</li>}
        {(country || d.numberOfObservers > 0) && <li>{d.numberOfObservers} {d.numberOfObservers === 1 ? 'observer' : 'observers'}</li>}
        {/* Nothing shown when there is nothing to pay (IOL Board, 21 Dec 2026): "Nothing to pay" read oddly to jury members and volunteers. */}
        {(submitted || owesFor(data)) && <li>{submitted ? 'Registration submitted' : paymentLabel[payment?.status ?? 'none']}</li>}
      </ul>}
    </PageHead>
    <div className="reg-shell wrap reg-workspace">
      {staff && (
        <div className="reg-staff-bar">
          <button type="button" className="reg-btn-link" onClick={() => guard(staff.onBack)}><ArrowLeft size={16} aria-hidden="true" />Back to the back office</button>
          <p><Info size={16} aria-hidden="true" />You are working on this registration as {staff.roleLabel}. Changes are saved straight away and recorded under your name.</p>
        </div>
      )}
      <div className="reg-ws-body">
        <nav ref={railRef} className={`reg-rail${navOpen ? ' is-open' : ''}${glide ? ' has-glide' : ''}`} aria-label="Registration steps">
          <button type="button" className="reg-rail-toggle" aria-expanded={navOpen} onClick={() => setNavOpen((v) => !v)}>
            <strong>{kicker}</strong>
            <span>{navOpen ? 'Hide the steps' : 'All steps'}</span>
          </button>
          {glide && <span className="reg-rail-glide" aria-hidden="true" style={glide} />}
          <ol>
            {main.map((s) => {
              const st = statusOf(s)
              return (
                <li key={s.id} className={`is-${st}`}>
                  <button type="button" className={`reg-rail-item is-${st}${s.id === activeId ? ' is-current' : ''}`} aria-current={s.id === activeId ? 'step' : undefined} onClick={() => open(s.id)}>
                    <StatusMark status={st} number={stepNumber(s)} />
                    <span className="reg-rail-text"><span>{s.title}</span><small>{stepLabel(s, st)}</small>{!submitted && st !== 'done' && st !== 'pending' && deadlineOf(s.id) && <small className="reg-rail-deadline"><Clock size={12} aria-hidden="true" />{deadlineOf(s.id)}</small>}{!submitted && st !== 'done' && st !== 'pending' && regularRateLine(s.id) && <small className="reg-rail-deadline"><Clock size={12} aria-hidden="true" />{regularRateLine(s.id)}</small>}</span>
                  </button>
                </li>
              )
            })}
          </ol>
          <p className="reg-rail-group" id="after-group">After you submit</p>
          <ul aria-labelledby="after-group" className="reg-rail-after">
            {after.map((s) => {
              const st = statusOf(s)
              return (
                <li key={s.id}>
                  <button type="button" className={`reg-rail-item is-${st}${s.id === activeId ? ' is-current' : ''}`} aria-current={s.id === activeId ? 'step' : undefined} onClick={() => open(s.id)}>
                    <span className="reg-mark is-after" aria-hidden="true"><Clock size={13} /></span>
                    <span className="reg-rail-text"><span>{s.title}</span><small>{submitted ? 'Available' : statusLabel[st]}</small></span>
                  </button>
                </li>
              )
            })}
          </ul>
        </nav>

        {/* Each step is a heading, then its parts on cards of their own, then the step's own button. */}
        <section className={`reg-step${recordOpen ? ' is-record-open' : ''}`} ref={panelRef} aria-labelledby="reg-panel-title" aria-busy={busy} key={activeId} onChange={trackChange}>
          <header className="reg-panel-head">
            <p className="reg-visually-hidden">{kicker}</p>
            <h2 id="reg-panel-title" ref={titleRef} tabIndex={-1}>{section.title}</h2>
            <p>{section.id === 'submit' && submitted ? 'Your registration has been submitted. Here is where everything stands, and what comes next.'
              : section.id === 'payment' && payment?.status === 'approved' ? 'Your payment is confirmed. Your invoice and e-receipt stay here.'
              : section.id === 'payment' && payment?.status === 'awaiting_review' ? 'Your proof of payment is in. Here is where the payment stands; your invoice and the bank details stay below.'
              : section.intro}</p>
            {deadlineOf(section.id) && <p className="reg-step-deadline"><Clock size={16} aria-hidden="true" />{deadlineOf(section.id, true)}</p>}
          </header>

          {news.length > 0 && (
            <div className="reg-news" role="status">
              <Mail size={18} aria-hidden="true" />
              <div>
                <strong>Since your last visit</strong>
                <ul>
                  {news.map((e) => {
                    const to = emailStep[e.purpose]
                    const target = to && sectionList.find((s) => s.id === to)
                    return (
                      <li key={e.id}>
                        {dayOf(e.sentAt)}: {e.status === 'failed' ? <>our email “{e.subject}” could not be delivered.</> : <>we emailed you “{e.subject}”.</>}
                        {target && to !== activeId && <> <button type="button" className="reg-inline-btn" onClick={() => open(to)}>Open {target.title}</button></>}
                      </li>
                    )
                  })}
                </ul>
              </div>
              <button type="button" className="reg-news-close" aria-label="Close" onClick={() => setNews([])}><X size={18} aria-hidden="true" /></button>
            </div>
          )}

          {infoNote && (
            <p className={`reg-aside reg-step-note ${infoNote.tone === 'ok' ? 'reg-aside-ok' : 'reg-aside-warn'}`} role="status">
              {infoNote.tone === 'ok' ? <Check size={18} strokeWidth={3} aria-hidden="true" /> : <Info size={18} aria-hidden="true" />}{infoNote.text}
            </p>
          )}

          {locked && (
            <Card id="step-locked" title="Opens after the proof of payment"
              intro={`${section.id === 'people' ? 'People opens' : `${section.title} is built from People, which opens`} as soon as you upload the bank’s proof of transfer in Payment, so no registration is completed before its fees are settled.`}>
              <button type="button" className="reg-btn reg-btn-primary" onClick={() => open('payment')}>Go to Payment <ArrowRight size={18} aria-hidden="true" /></button>
            </Card>
          )}

          {activeId === 'start' && <>
            {country ? (
              <Card id="start-steps" title="How registration works" intro="Eight steps, the last of them submitting. Everything you save is kept, so you can stop at any point and come back later, on any device.">
                <p className="reg-hint reg-card-lead">As national representative, you are the organisers’ single contact for your whole delegation, even with two teams, so please pass on to your teams and observers what you read here.</p>
                <ol className="reg-journey">
                  <li><strong>Team and observers.</strong> How many teams, whether each brings an observer, whether you lead one of them, and who would like a single room. This sets your fees.</li>
                  <li><strong>Payment.</strong> Your invoice details, the bank transfer, then the bank’s proof of transfer. Early bird rate until <strong className="reg-date">{longDate(ev.earlyBirdEnds)}</strong>, regular rate until <strong className="reg-date">{longDate(ev.registrationEnds)}</strong>.</li>
                  <li><strong>Teams.</strong> Each team’s contest language, which can change until <strong className="reg-date">{longDate(ev.languageLock)}</strong>.</li>
                  <li><strong>People.</strong> Opens after payment: the Team Leaders, contestants and observers. Fill it in stages, by <strong className="reg-date">{longDate(ev.peopleDeadline)}</strong>.</li>
                  <li><strong>Travel.</strong> Each person’s flights once they are booked, by <strong className="reg-date">{longDate(ev.travelDeadline)}</strong>. Everyone needs an arrival and a departure, including those who make their own way.</li>
                  <li><strong>Review and requests.</strong> Check the summary built from People and Travel, and add any room requests.</li>
                  <li><strong>Consent forms.</strong> A form for each person about photos, videos and personal data, which we email you filled in with their name. <strong>Anyone under 20 on 21 July 2027 needs a parent or guardian to sign</strong>, so allow time to collect the signatures. You upload the signed forms and tick each person’s answer.</li>
                  <li><strong>Submit.</strong> Shows where every step stands. Once the seven above are done, you read the dress code and travel insurance notices and submit here.</li>
                </ol>
                <p className="reg-hint reg-card-foot">Do steps 1 to 7 in whatever order suits you, except that People, and the steps built from it, open after payment. You can still update people and travel after you submit, until the dates above.</p>
                <p className="reg-hint reg-card-foot">The <a href={guideOf[kind]} target="_blank" rel="noreferrer">step-by-step guide</a> explains each page with pictures. There are also <a href="/docs/faq" target="_blank" rel="noreferrer">answers to common questions</a>.</p>
              </Card>
            ) : (
              <Card id="start-steps" title="How registration works" intro="A few steps, the last of them submitting. Everything you save is kept, so you can stop at any point and come back later.">
                <ol className="reg-journey">
                  <li><strong>Your details.</strong> Your name, passport (or Thai ID card) and personal details, and your photo, by <strong className="reg-date">{longDate(ev.peopleDeadline)}</strong>.{kind === 'jury' ? ' You also say here whether you bring an observer.' : ''}</li>
                  <li><strong>Room.</strong> Whether you need a hotel room, and whether you would like one to yourself.</li>
                  {owesFor(data) && <li><strong>Payment.</strong> Only for {kind === 'jury' ? 'an observer or ' : ''}a single room: the invoice, the bank transfer, then the proof.</li>}
                  <li><strong>Travel.</strong> Whether you live in Thailand. If you do not, your arrival and departure once your flights are booked, by <strong className="reg-date">{longDate(ev.travelDeadline)}</strong>.</li>
                  <li><strong>Review and requests.</strong> Check the summary, and add any requests.</li>
                  <li><strong>{sectionList.find((s) => s.id === 'consent')?.title}.</strong> Sign the form about photos, videos and personal data{bringsObserver ? ' (and have your observer sign theirs)' : ''}, upload it and tick your answer.</li>
                  <li><strong>Submit.</strong> Read the dress code and travel insurance notices, then submit.</li>
                </ol>
                <p className="reg-hint reg-card-foot">The <a href={guideOf[kind]} target="_blank" rel="noreferrer">step-by-step guide</a> explains each page with pictures.</p>
              </Card>
            )}
            <div className="reg-panel-actions">
              <Alert>{sectionError}</Alert>
              {/* Someone who went straight to a step has started too, and after submitting there is nothing to start. */}
              {steps.size || submitted
                ? <button type="button" className="reg-btn reg-btn-primary" onClick={() => go(firstOpenStep?.id ?? 'submit')}>{submitted ? 'See where everything stands' : `Continue to ${firstOpenStep?.title ?? 'Submit'}`} <ArrowRight size={18} aria-hidden="true" /></button>
                : <button type="button" className="reg-btn reg-btn-primary" disabled={busy} onClick={() => run(() => finishStep('start'))}>{country ? 'Start with Team and observers' : 'Start with Your details'} <ArrowRight size={18} aria-hidden="true" /></button>}
            </div>
          </>}

          {activeId === 'submit' && overview}

          {activeId === 'setup' && (country
            // The organisers can still change it after the proof, from the back office (the API allows them too).
            ? <TeamSetup key={`${d.numberOfTeams}-${d.numberOfObservers}`} data={data} locked={proofIn && !staff} staff={Boolean(staff)} busy={busy} error={sectionError} dirty={Boolean(dirty.setup)} onTouched={() => markDirty('setup')} onSave={saveSetup} onContinue={() => go(nextOf('setup'))} />
            // After submitting, the room and the observer are locked too: a single room or an observer added then would owe a
            // payment the submitted registration never asked for (recheck of 30 Nov 2026). The organisers can change them.
            : <SelfSetup key={`${d.numberOfObservers}-${d.needsAccommodation}`} data={data} locked={(proofIn || submitted) && !staff} submitted={submitted} busy={busy} error={sectionError} dirty={Boolean(dirty.setup)} onTouched={() => markDirty('setup')} onSave={saveSetup} onContinue={() => go(nextOf('setup'))} />)}

          {detailsFirst && <DetailsFirst text={detailsFirst} onOpen={() => open('people')} />}

          {activeId === 'consent' && !locked && !detailsFirst && (
            <ConsentStep data={data} busy={busy} country={country} error={sectionError}
              onUpload={uploadConsentFiles} onRemove={removeConsentFile} onEmail={emailConsentForms} onSave={saveConsents} />
          )}

          {activeId === 'welfare' && !locked && !detailsFirst && (
            <form onSubmit={saveWelfare} noValidate data-dirty-key="welfare">
              <div className="reg-cards">
                <ReviewSummary data={data} />
                {/* The IOL Board's rooming wording moved to Gender for room allocation in People (IOL Board, 21 Dec 2026), where
                    the gender is chosen; this box is where those requests are written. */}
                <Card id="welfare-requests" title="Requests" intro={country
                  ? 'Any accommodation requests or access requirements for your delegation, such as those listed under Gender for room allocation in People: a room shared with someone they know well, or a single room or other arrangement that would support their wellbeing.'
                  : 'Anything about your room or your stay that the welfare team should know, such as an access need or a room request.'}>
                  <div className="reg-grid">
                    <FieldControl idPrefix="welfare" field={{ label: welfareNoteLabel, value: d.welfareNote ?? '', kind: 'textarea', optional: true, help: 'Leave it blank if there is nothing to add.' }} />
                  </div>
                  <p className="reg-hint reg-card-foot">The organisers will make every reasonable effort to accommodate requests, but cannot guarantee particular arrangements.</p>
                </Card>
              </div>
              <div className="reg-panel-actions">
                <Alert>{sectionError}</Alert>
                <button type="submit" className="reg-btn reg-btn-primary" disabled={busy}>{busy ? 'Saving…' : 'This is correct, continue'} <ArrowRight size={18} aria-hidden="true" /></button>
                <UnsavedNote show={Boolean(dirty.welfare)} />
              </div>
            </form>
          )}

          {activeId === 'payment' && (
            <form ref={invoiceRef} onSubmit={savePayment} noValidate data-dirty-key="invoice">
              <div className="reg-cards">
                {payProgress && (
                  <Card id="pay-status" title={payProgress.title} intro={payProgress.intro}>
                    <ol className="reg-progress">
                      {payProgress.stages.map((stage) => (
                        <li key={stage.key} className={`is-${stage.state}`}>
                          <span className="reg-progress-mark" aria-hidden="true">
                            {stage.state === 'done' ? <Check size={14} strokeWidth={3} /> : stage.state === 'problem' ? <CircleAlert size={15} strokeWidth={2.6} /> : null}
                          </span>
                          <div>
                            <strong>{stage.title}<span className="reg-visually-hidden">: {progressWords[stage.state]}</span></strong>
                            <p>{stage.detail}</p>
                            {stage.action}
                          </div>
                        </li>
                      ))}
                    </ol>
                    {payment?.status === 'awaiting_review' && (
                      <div className="reg-handoff-foot">
                        <p><Mail size={17} aria-hidden="true" /><span>You will get <EmailName subject={mail.paymentConfirmed} />, and this step turns green. Nothing to wait for meanwhile.</span></p>
                        {firstOpenStep && firstOpenStep.id !== 'payment' && <button type="button" className="reg-btn-link" onClick={() => open(firstOpenStep.id)}>Continue to {firstOpenStep.title} <ArrowRight size={16} aria-hidden="true" /></button>}
                      </div>
                    )}
                    {payment?.status === 'rejected' && <p className="reg-hint reg-handoff-foot">We emailed you this too: “{mail.proofReturned}”.</p>}
                  </Card>
                )}

                {payment?.status === 'awaiting_proof' && !dirty.invoice && (
                  <Handoff id="pay-handoff" title="Next: transfer the fees with your bank"
                    who="You and your bank, or whoever pays the invoice. The invoice and the account details are below."
                    when="A transfer from abroad usually takes 1 to 5 business days to arrive. Upload the bank’s proof of transfer as soon as you have it."
                    know={<>{country && data.fees.tier === 'early_bird' ? <>Transfer by {longDate(ev.earlyBirdEnds)} to keep the early bird rate, then upload the proof in part 4 below.</> : <>Upload the proof in part 4 below by {longDate(data.fees.dueDate)}.</>} You get <EmailName subject={mail.proofReceived} /> straight away, and the payment is then verified against the bank statement.</>}
                    meanwhile={<>Your invoice details are saved: you can sign out, and come back to upload the proof. {country ? 'Teams can be done now; People opens once the proof is uploaded.' : 'The other steps can be done now.'}</>}
                    action={<button type="button" className="reg-btn-link" onClick={() => open(nextOf('payment'))}>Continue to {sectionList.find((s) => s.id === nextOf('payment'))?.title} <ArrowRight size={16} aria-hidden="true" /></button>} />
                )}

                <Card id="pay-amount" title={proofIn ? 'Your fees' : 'Amount to transfer'} status={country ? <Chip tone="later">{data.fees.tierLabel} rate</Chip> : undefined}>
                  <FeeTable lines={data.fees.lines} total={data.fees.total} pending={data.fees.observersPending} />
                  {/* Changed by the organisers after the proof: the two amounts are both said, not left to be noticed. */}
                  {payment && (isPaidFor(payment) || payment.status === 'rejected') && Number(payment.amountDue) !== data.fees.total && (
                    <p className="reg-aside reg-aside-warn"><Info size={18} aria-hidden="true" />
                      <span>Your proof of payment was for {usd(Number(payment.amountDue))}. What is registered now comes to {usd(data.fees.total)}, so the organisers will email you about the difference.</span>
                    </p>
                  )}
                  {(payment || !(country && data.fees.tier === 'early_bird')) && <dl className="reg-ref">
                    {!paymentDone && !(country && data.fees.tier === 'early_bird') && <div><dt>{country ? 'Last day to transfer' : 'Due date'}</dt><dd>{longDate(country ? ev.registrationEnds : data.fees.dueDate)}</dd></div>}
                    {payment?.invoiceNumber && <div><dt>Invoice number</dt><dd>{payment.invoiceNumber}</dd></div>}
                    {payment && <div><dt>Payment reference</dt><dd>
                      <span className="reg-code">{payment.paymentReference}</span>
                      {copyButton('payment reference', payment.paymentReference)}
                    </dd></div>}
                  </dl>}
                  <span className="reg-visually-hidden" role="status">{copied ? `${copied} copied` : ''}</span>
                  {country && (!payment || payment.status === 'awaiting_proof') && data.fees.tier === 'early_bird' && (
                    <p className="reg-hint reg-card-foot">The early bird rate goes by the date of your transfer: a transfer made by {longDate(ev.earlyBirdEnds)} keeps it, even if the proof is uploaded later. Fees are in US dollars, so exchange rates do not change the amount.</p>
                  )}
                </Card>

                <Fold folded={proofIn} summary="Invoice details, bank account and transfer rules">
                <Card id="pay-invoice" number={1} done={Boolean(payment) && !dirty.invoice} title="Invoice details" intro="Who the invoice is made out to. Saving them gives you the invoice, and a payment reference to put on the transfer. Invoices cannot be split after you transfer."
                  status={dirty.invoice ? <Chip tone="attention">Unsaved changes</Chip> : payment ? <Chip tone="ok">Saved</Chip> : <Chip tone="later">Not saved yet</Chip>}>
                  {proofIn && <p className="reg-hint reg-card-lead"><Lock size={14} aria-hidden="true" /> Locked, because your proof of payment has been uploaded. To change the invoice details, email the organisers.</p>}
                  {needsSetupFirst ? <>
                    <p className="reg-muted reg-card-empty">The amount depends on your answers in {setupTitle}. Save that step first, then come back for the invoice.</p>
                    <button type="button" className="reg-btn-link" onClick={() => open('setup')}>Go to {setupTitle}<ArrowRight size={16} aria-hidden="true" /></button>
                  </> : invoiceSummary ? <>
                    <Facts compact items={invoiceFacts} />
                    {!proofIn && (
                      <div className="reg-link-row">
                        <button type="button" className="reg-btn-link" onClick={() => { setInvoiceOpen(true); window.requestAnimationFrame(() => document.getElementById('invoice-0-name')?.focus()) }}>Change the invoice details</button>
                        <span className="reg-saved" role="status">{savedNote === 'Invoice details saved.' && <><Check size={15} strokeWidth={3} aria-hidden="true" />{savedNote}</>}</span>
                      </div>
                    )}
                  </> : <>
                    <InvoiceDetails key={payment?.id ?? 'new'} data={data} payment={payment} disabled={proofIn} errors={fieldErrors} onTouched={() => markDirty('invoice')} />
                    {!proofIn && (
                      <div className="reg-card-actions">
                        <button type="button" className="reg-btn reg-btn-secondary" disabled={busy} onClick={() => run(async () => { if (await saveInvoice()) { setSavedNote('Invoice details saved.'); setInvoiceOpen(false) } })}>{busy ? 'Saving…' : 'Save invoice details'}</button>
                        {dirty.invoice ? <UnsavedNote show /> : <span className="reg-saved" role="status">{savedNote && <><Check size={15} strokeWidth={3} aria-hidden="true" />{savedNote}</>}</span>}
                      </div>
                    )}
                  </>}
                </Card>

                <Card id="pay-download" number={2} done={Boolean(payment)} title={invoiceFiles.length > 1 ? 'Download your invoices' : 'Download your invoice'}
                  intro={invoiceFiles.length > 1 ? 'One PDF for each payer, to send to them.' : 'For your records, or for whoever pays.'}
                  status={payment ? undefined : <Chip tone="later">After part 1</Chip>}>
                  {payment ? <>
                    <ul className="reg-files">
                      {invoiceFiles.map((file) => (
                        <li key={file.number}>
                          <FileText size={20} aria-hidden="true" />
                          <span><strong>Invoice {file.number}</strong>{file.payer} · {usd(file.amount)}</span>
                          <a className="reg-btn reg-btn-secondary reg-btn-small" href={file.href} target="_blank" rel="noreferrer"><Download size={16} aria-hidden="true" />PDF<span className="reg-visually-hidden">, invoice {file.number}</span></a>
                        </li>
                      ))}
                    </ul>
                    {dirty.invoice && <p className="reg-hint reg-card-lead">These show the saved details. Save your changes in part 1 to update them.</p>}
                  </> : <p className="reg-muted reg-card-empty">Save the invoice details first.</p>}
                </Card>

                <Card id="pay-transfer" number={3} done={paymentDone} title="Transfer the full amount" intro={country && data.fees.tier === 'early_bird' ? `Make sure the full ${usd(data.fees.total)} arrives in this account. Transfer by ${longDate(ev.earlyBirdEnds)} to keep the early bird rate.` : `Make sure the full ${usd(data.fees.total)} arrives in this account, and upload the proof by ${longDate(data.fees.dueDate)}.`}>
                  {data.bank
                    ? <dl className="reg-ref reg-bank">
                      <div><dt>Beneficiary</dt><dd>{data.bank.beneficiaryName}{data.bank.beneficiaryAddress && <small>{data.bank.beneficiaryAddress}</small>}</dd></div>
                      <div><dt>Bank</dt><dd>{data.bank.bankName}{data.bank.bankAddress && <small>{data.bank.bankAddress}</small>}</dd></div>
                      <div><dt>Account number</dt><dd><span className="reg-inline"><span className="reg-code">{data.bank.accountNumber}</span>{copyButton('account number', data.bank.accountNumber)}</span></dd></div>
                      <div><dt>SWIFT code</dt><dd><span className="reg-inline"><span className="reg-code">{data.bank.swiftCode}</span>{copyButton('SWIFT code', data.bank.swiftCode)}</span></dd></div>
                      {payment && <div><dt>Payment reference</dt><dd><span className="reg-inline"><span className="reg-code">{payment.paymentReference}</span>{copyButton('payment reference ', payment.paymentReference)}</span><small>Put it in the transfer description, so your payment can be matched.</small></dd></div>}
                    </dl>
                    : <p className="reg-aside"><Info size={18} aria-hidden="true" />The account name, number and SWIFT code appear here, and on the invoice, once they are confirmed.</p>}
                  <h4 className="reg-card-subhead">Charges and exchange rates</h4>
                  <ul className="reg-rules">
                    <li><strong>Bank transfer only.</strong> There is no card or online payment. If you cannot pay by bank transfer, email us at <a href="mailto:iol2027.th@gmail.com">iol2027.th@gmail.com</a>.</li>
                    <li><strong>All bank charges are paid by you.</strong> Your bank’s transfer fee, any intermediary (correspondent) bank fees and the receiving bank’s fee for an incoming transfer. Choose <strong>OUR</strong> as the charge option, so none of them is taken from the amount.</li>
                    <li><strong>Currency conversion is paid by you.</strong> If your account is in another currency, the exchange rate and conversion fees are yours. Send enough for the full amount to arrive in US dollars.</li>
                    <li><strong>The full amount must arrive.</strong> Partial payments are not accepted. If less arrives, you will be asked to send the difference before the payment is confirmed.</li>
                  </ul>
                </Card>
                </Fold>

                <Card id="pay-proof" number={4} done={paymentDone} title="Upload the proof of transfer"
                  intro={payment && !proofIn ? `Choose the files, then send them for verification.${country ? ' People opens as soon as they are sent.' : ''}` : undefined} status={proofChip}>
                  {proofFiles.length > 0 && (
                    <ul className="reg-files reg-proof-files" aria-label="Your proof of transfer">
                      {proofFiles.map((file) => (
                        <li key={file.id}>
                          <FileText size={20} aria-hidden="true" />
                          <span><strong>{file.originalFilename}</strong>Uploaded {dayOf(file.createdAt)}{payment?.status === 'approved' ? ' · verified' : ''}</span>
                          {canRemoveProof && (
                            <button type="button" className="reg-btn-link reg-btn-remove" disabled={busy} onClick={() => removeProofFile(file.id)}>
                              Remove<span className="reg-visually-hidden"> {file.originalFilename}</span>
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                  {/* What just happened to these files: sent, or removed (1 Jan 2027). */}
                  <p className="reg-saved reg-files-said" role="status">{proofFiles.length > 0 && /verification|removed/.test(savedNote) && <><Check size={15} strokeWidth={3} aria-hidden="true" />{savedNote}</>}</p>
                  {canUpload && !proofFiles.length && (
                    // An empty dirty key: the date sits inside the invoice form but is not an invoice change, so typing it
                    // must not hold the person on Payment with "Leave without saving?" (UX overhaul, 17 Dec 2026).
                    <div className={`reg-field reg-proof-date${fieldErrors.proofDate ? ' has-error' : ''}`} data-dirty-key="">
                      <label className="reg-label-text" htmlFor="proof-date">Date of the transfer</label>
                      <p className="reg-hint" id="proof-date-hint">The day your bank made the transfer, as on the proof. {country ? `It decides the rate: by ${longDate(ev.earlyBirdEnds)}, the early bird rate. ` : ''}It is checked against the bank statement.</p>
                      {fieldErrors.proofDate && <p className="reg-error" id="proof-date-error"><CircleAlert size={16} aria-hidden="true" />{fieldErrors.proofDate}</p>}
                      <input id="proof-date" type="date" className="reg-control" value={transferDate} max={new Date().toISOString().slice(0, 10)} disabled={busy}
                        aria-describedby={`proof-date-hint${fieldErrors.proofDate ? ' proof-date-error' : ''}`} aria-invalid={fieldErrors.proofDate ? true : undefined}
                        onChange={(e) => { setTransferDate(e.target.value); if (fieldErrors.proofDate) setFieldErrors({}) }} />
                    </div>
                  )}
                  {payment?.transferredOn && <p className="reg-hint">Transferred on {longDate(payment.transferredOn)}.</p>}
                  {canUpload && (
                    <div className={`reg-field reg-field-wide${fieldErrors.proof ? ' has-error' : ''}`}>
                      <span className="reg-label-text" id="proof-label">{proofFiles.length ? 'Add more files' : 'Proof of transfer'}</span>
                      <p className="reg-hint" id="proof-hint">{payment?.status === 'rejected'
                        ? 'Your proof was returned (the reason is at the top of this page). Add the missing or corrected files, then send them for verification again. '
                        : proofFiles.length ? 'A file missing, such as the confirmation of a second transfer? Add it here. ' : 'The bank’s confirmation or a screenshot of the completed transfer. '}
                        You can choose several files at once, one for each transfer for example: PDF, JPG, PNG, WEBP or HEIC, up to 10 MB each.</p>
                      {fieldErrors.proof && <p className="reg-error" id="proof-error"><CircleAlert size={16} aria-hidden="true" />{fieldErrors.proof}</p>}
                      <label className={`reg-dropzone${fieldErrors.proof ? ' has-error' : ''}`}>
                        <input type="file" multiple accept=".pdf,.jpg,.jpeg,.png,.webp,.heic,.heif,application/pdf,image/jpeg,image/png,image/webp,image/heic,image/heif" disabled={busy}
                          aria-labelledby="proof-label" aria-describedby={`proof-hint${fieldErrors.proof ? ' proof-error' : ''}`}
                          onChange={(e) => { const files = [...(e.target.files ?? [])]; if (files.length) stageProof(files); e.target.value = '' }} />
                        <Upload size={22} aria-hidden="true" /><span><strong>{stagedProof.length || proofFiles.length ? 'Choose more files' : 'Choose files'}</strong><span className="reg-drag-hint">or drag them here</span></span>
                      </label>
                    </div>
                  )}
                  {canUpload && stagedProof.length > 0 && (
                    <div className="reg-staged">
                      <ul className="reg-files" aria-label="Files ready to send">
                        {stagedProof.map((file, i) => (
                          <li key={`${file.name}-${file.size}`}>
                            <FileText size={20} aria-hidden="true" />
                            <span><strong>{file.name}</strong>{sizeOf(file.size)} · not sent yet</span>
                            <button type="button" className="reg-btn-link reg-btn-remove" disabled={busy} onClick={() => unstageProof(i)}>Remove<span className="reg-visually-hidden"> {file.name}</span></button>
                          </li>
                        ))}
                      </ul>
                      <div className="reg-card-actions">
                        <button type="button" className="reg-btn reg-btn-primary" disabled={busy} onClick={() => uploadProof(stagedProof)}>
                          {busy ? 'Sending…' : !proofFiles.length ? 'Send proof for verification' : payment?.status === 'rejected' ? 'Send for verification again' : 'Send the added files'} <Send size={17} aria-hidden="true" />
                        </button>
                        <p className="reg-hint">{proofIn ? 'This sends the proof to Finance again, with the added files.'
                          : `Sending it locks ${country ? 'Team and observers' : kind === 'jury' ? 'Room, your observer' : 'Room'} and the invoice details, because they set the amount you pay.`}</p>
                      </div>
                    </div>
                  )}
                  {!payment && <p className="reg-muted reg-card-empty">Save the invoice details first, then upload the proof after you transfer.</p>}
                  {!payProgress && <p className="reg-hint reg-card-foot">After you send it, your payment is verified against the bank statement, typically within 5 business days. We email you once the payment is confirmed, and your e-receipt appears on this page.</p>}
                </Card>
              </div>

              <div className="reg-panel-actions">
                <Alert>{sectionError}</Alert>
                <button type="submit" className={`reg-btn ${payment && !paymentDone && !dirty.invoice ? 'reg-btn-secondary' : 'reg-btn-primary'}`} disabled={busy}>{!paymentDone && (!payment || dirty.invoice) ? 'Save and continue' : 'Continue'} <ArrowRight size={18} aria-hidden="true" /></button>
                {!paymentDone && payment && <span className="reg-muted reg-actions-note">You can upload the proof later, after you transfer.</span>}
              </div>
            </form>
          )}

          {activeId === 'people' && kind === 'jury' && (
            <ObserverCard bringing={bringsObserver} fee={data.feeRules.observerFee === null ? 'a fee still to be confirmed' : usd(data.feeRules.observerFee)} locked={observerLock} onChange={chooseObserver}
              stray={strayObserver && { name: strayObserver.displayName, onRemove: () => chooseObserver(false) }} />
          )}
          {activeId === 'travel' && own && <ResidenceCard data={data} closed={travelClosed} onChange={chooseResidence} />}

          {activeId === 'travel' && !detailsFirst && (
            <Fold folded={data.travelRecords.length > 0} summary={`${kind === 'volunteer' ? 'When to arrive, hotel nights' : 'Hotel nights'}, airport transfers and the flights deadline`}>
            <Card id="travel-info" title={`${kind === 'volunteer' ? 'When to arrive' : 'Hotel nights'}${kind === 'volunteer' ? (riders.length ? ', hotel nights' : ' and hotel nights') : ''}${riders.length || country ? ' and airport transfers' : kind === 'volunteer' ? '' : ' and the opening ceremony'}`}>
              <ul className="reg-info-tiles">
                {/* Volunteers come before the teams (IOL Board, 26 Dec 2026). */}
                {kind === 'volunteer' && <li>
                  <CalendarClock size={20} aria-hidden="true" />
                  <p className="reg-info-label">When to arrive</p>
                  <p className="reg-info-fact">Before the teams, who arrive on 21 July 2027</p>
                  <p>Volunteers are expected earlier than everyone else. The organisers will confirm your day by email. The opening ceremony is on the morning of 22 July.</p>
                </li>}
                <li>
                  <BedDouble size={20} aria-hidden="true" />
                  <p className="reg-info-label">Hotel nights</p>
                  {d.needsAccommodation === false
                    ? <><p className="reg-info-fact">No hotel room</p><p>You said you do not need a hotel room, so none is booked for you.</p></>
                    : <><p className="reg-info-fact">From the night of {longDate(ev.hotelFirstNight)} to the night of {longDate(ev.hotelLastNight)}</p>
                      <p>Check-out is the following morning.</p>
                      {kind === 'volunteer'
                        ? <p>The organisers will email you about the nights before {longDate(ev.hotelFirstNight)}. Leaving later? Please book and pay for those nights yourself: they are outside the official programme and not the organisers’ responsibility.</p>
                        : <p>Arriving earlier or leaving later? Please book and pay for those nights yourself: they are outside the official programme and not the organisers’ responsibility.</p>}</>}
                </li>
                {(country || riders.length > 0) && <li>
                  <Bus size={20} aria-hidden="true" />
                  <p className="reg-info-label">Airport pickup and drop-off</p>
                  {/* The days, from the hotel nights (IOL Board, 21 Dec 2026: "Times to be confirmed" alone did not say when). */}
                  <p className="reg-info-fact">Pickup on {longDate(transferDays(ev).arrival)}, drop-off on {longDate(transferDays(ev).departure)}</p>
                  <p>At Suvarnabhumi (BKK) and Don Mueang (DMK) only. {ev.pickup}</p>
                  <p>Arriving or leaving on another day, or at another airport? Please make your own way to and from the hotel.</p>
                </li>}
                {kind !== 'volunteer' && <li>
                  <CalendarClock size={20} aria-hidden="true" />
                  <p className="reg-info-label">Opening ceremony</p>
                  <p className="reg-info-fact">The morning of 22 July</p>
                  <p>If you arrive after 21 July, you may miss it.</p>
                </li>}
                {(country || riders.length > 0) && <li>
                  <Clock size={20} aria-hidden="true" />
                  <p className="reg-info-label">Flights deadline</p>
                  <p className="reg-info-fact">{ev.travelLocked ? `Closed on ${longDate(ev.travelDeadline)}` : `Until ${longDate(ev.travelDeadline)}`}</p>
                  <p>{ev.travelLocked ? (staff ? 'You can still change a flight for them.' : 'To change a flight now, email the organisers.') : 'Add and change flights until then, so the transport team can plan pickups and buses.'}</p>
                </li>}
              </ul>
            </Card>
            </Fold>
          )}

          {recordsCard}

          {section.records && !locked && !detailsFirst && (
            // Save changes and Continue together, under the form (the user, 22 Dec 2026).
            <div className="reg-panel-actions reg-record-actions" ref={watchSaveBar}>
              <Alert>{sectionError}</Alert>
              {currentRecord && !closedHere && <button type="submit" form="record-form" className="reg-btn reg-btn-primary" disabled={busy}>{busy ? 'Saving…' : sectionEdited.length > 1 ? `Save changes (${sectionEdited.length})` : 'Save changes'}</button>}
              <button type="button" className={`reg-btn ${currentRecord && !closedHere ? 'reg-btn-secondary' : 'reg-btn-primary'}`} disabled={busy} onClick={finishRecords}>Continue <ArrowRight size={18} aria-hidden="true" /></button>
              {sectionEdited.length ? <span className="reg-unsaved-note">{unsavedText}. Press Save changes to save {country || sectionEdited.length > 1 ? 'them all' : 'them'}.</span> : <span className="reg-saved" role="status">{savedNote && <><Check size={15} strokeWidth={3} aria-hidden="true" />{savedNote}</>}</span>}
            </div>
          )}

          {activeId === 'badges' && (
            <Card id="badges-about" title={country || bringsObserver ? 'Your QR badges' : 'Your QR badge'} intro={country || bringsObserver ? 'Emailed to you as PDFs, one for each person, so you can check every name. The organisers print the badges for you.' : 'Emailed to you as a PDF, so you can check your name. The organisers print it for you.'}>
              <Facts items={(section.facts ?? []).map((f) => (badgesSentOn && /issued$/.test(f.label)
                ? { label: 'Emailed', value: `On ${dayOf(badgesSentOn)}`, help: `To ${d.teamLeaderEmail}. Please check ${country || bringsObserver ? 'every name' : 'your name'}. If ${country ? 'a name, team or QR code' : bringsObserver ? 'a name or QR code' : 'your name or QR code'} changes, a new ${country || bringsObserver ? 'set' : 'one'} follows the next morning.` } : f))} />
            </Card>
          )}
        </section>
      </div>
    </div>

    <div className="reg-toasts">
      {removal && (
        <div className="reg-toast" role="status">
          <span>{removal.name} removed.</span>
          <button type="button" ref={undoRef} className="reg-toast-undo" onClick={undoRemoval}>Undo</button>
        </div>
      )}
      {section.records && !locked && (
        <SavePill count={sectionEdited.length} text={unsavedText} error={sectionError} busy={busy} wanted={!barInView && !ask}
          onSave={async () => { let ok = false; await run(async () => { ok = Boolean(await saveAll()) }); return ok }} />
      )}
    </div>

    {/* The safe answer is the filled button on the right, where people click without reading, and has the focus: it
        saves first (the user, 22 Dec 2026). The cross and Escape stay on the page. Leaving without saving is plain red
        text on the left. */}
    <dialog ref={askRef} className="reg-dialog" aria-labelledby="ask-title" aria-describedby="ask-text" onClose={() => setAsk(null)}>
      <button type="button" className="reg-dialog-close" aria-label="Keep editing" onClick={() => askRef.current?.close()}><X size={20} aria-hidden="true" /></button>
      <h2 id="ask-title">{ask?.title}</h2>
      <p id="ask-text">{ask?.text}</p>
      <div className="reg-dialog-actions">
        <button type="button" className="reg-btn reg-btn-danger" onClick={answer}>{ask?.go}</button>
        <button type="button" className="reg-btn reg-btn-primary" ref={stayRef} onClick={() => { const save = ask?.save; askRef.current?.close(); save?.() }}>{ask?.stay ?? (ask?.save ? 'Save and exit' : 'Keep editing')}</button>
      </div>
    </dialog>
  </>
}
