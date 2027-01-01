// The staff back office: a section list on the left, one section at a time on the right, opening on a home page
// with what is waiting and quick actions. Each role sees only its sections; the API enforces the same rules (docs/ROLES.md).
import { useEffect, useRef, useState, type ComponentType, type ReactNode } from 'react'
import { BarChart3, Banknote, Bus, CalendarClock, CreditCard, Download, FileUser, GalleryHorizontal, Gavel, Globe2, HandHeart, HeartPulse, History, House, IdCardLanyard, Images, Inbox, Languages, ListTodo, Mail, PanelsTopLeft, QrCode, UserCog, Users } from 'lucide-react'
import { portalPath } from '../launch'
import { roleLabel, type Role, type User } from './api'
import Workspace from './Workspace'
import { PageHead, daysBetween } from './ui'
import Accounts from './staff/Accounts'
import Applications from './staff/Applications'
import Badges from './staff/Badges'
import Contest from './staff/Contest'
import { GalleryPanel, SlidesPanel } from './staff/Content'
import Home from './staff/Home'
import Invites from './staff/Invites'
import Overview from './staff/Overview'
import Payments from './staff/Payments'
import PeoplePageEditor, { type PagePerson } from './staff/PeoplePages'
import { Countries, People, Welfare } from './staff/People'
import { Activity, EmailLog, Exports } from './staff/Records'
import SignedUp from './staff/SignedUp'
import { FeeSettingsPanel, InvoiceSettingsPanel } from './staff/Settings'
import { EventSettingsPanel, IncompletePanel, TransportPanel } from './staff/Planning'
import { Panel, Problem, human, useLoad } from './staff/common'

type ParticipantRecord = { displayName: string; countryTerritory: string; teamName: string | null; role: string; badgeStatus: string | null; tshirtSize: string | null; poloSize: string | null; examLanguage: string | null }

function ParticipantPanel() {
  const { data, error } = useLoad<{ member: ParticipantRecord }>('/api/participant/me')
  return (
    <Panel id="me" title="Your details" intro="Your national representative manages these details. Ask them if anything is wrong.">
      <Problem message={error} />
      {data && <dl className="reg-facts">
        {[['Name', data.member.displayName], ['Country', data.member.countryTerritory], ['Team', data.member.teamName ?? 'Not assigned yet'], ['Individual contest language', data.member.examLanguage ?? '—'],
          ['T-shirt / polo', `${data.member.tshirtSize ?? '—'} / ${data.member.poloSize ?? '—'}`], ['QR badge', data.member.badgeStatus ? human(data.member.badgeStatus) : 'Not issued yet']].map(([label, value]) => (
          <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
        ))}
      </dl>}
    </Panel>
  )
}

function CheckinPanel() {
  return (
    <Panel id="checkin" title="Check-in" intro="Scan badges at the arrival desk and event checkpoints. To look someone up by name, use People.">
      <a className="reg-btn reg-btn-primary" href={portalPath('/check-in')}><QrCode size={18} aria-hidden="true" />Open the badge scanner</a>
    </Panel>
  )
}

type SectionDef = { id: string; label: string; group: string; icon: ComponentType<{ size?: number; 'aria-hidden'?: boolean | 'true' }>; roles: Role[] }

// Super admins see every section; `roles` lists who else does.
const sectionDefs: SectionDef[] = [
  { id: 'home', label: 'Home', group: 'Registration', icon: House, roles: ['registration_admin', 'finance_admin', 'checkin_staff', 'welfare_staff', 'viewer'] },
  { id: 'overview', label: 'Statistics', group: 'Registration', icon: BarChart3, roles: ['registration_admin', 'finance_admin', 'viewer'] },
  { id: 'countries', label: 'Countries', group: 'Registration', icon: Globe2, roles: ['registration_admin', 'finance_admin', 'welfare_staff'] },
  { id: 'people', label: 'People', group: 'Registration', icon: Users, roles: ['registration_admin', 'finance_admin', 'checkin_staff'] },
  { id: 'incomplete', label: 'Incomplete', group: 'Registration', icon: ListTodo, roles: ['registration_admin', 'viewer'] },
  { id: 'transport', label: 'Transport', group: 'Registration', icon: Bus, roles: ['registration_admin', 'welfare_staff', 'viewer'] },
  // The Jury coordinator's own page (IOL Board, 21 Dec 2026): countries, contest languages and accessibility requirements.
  { id: 'contest', label: 'Contest', group: 'Registration', icon: Languages, roles: ['jury_coordinator', 'registration_admin'] },
  // The jury and their observers, for the Jury coordinator too (meeting of 22 Dec 2026).
  { id: 'jury', label: 'Jury', group: 'Registration', icon: Gavel, roles: ['jury_coordinator', 'registration_admin'] },
  // Those who signed up with the volunteers' code (1 Jan 2027), and the website's volunteer form (meeting of 24 Dec 2026).
  { id: 'volunteers', label: 'Volunteers', group: 'Registration', icon: HandHeart, roles: ['registration_admin'] },
  { id: 'applications', label: 'Volunteer applications', group: 'Registration', icon: FileUser, roles: ['registration_admin'] },
  { id: 'invites', label: 'Invitation codes', group: 'Registration', icon: Mail, roles: ['registration_admin'] },
  { id: 'badges', label: 'Badges', group: 'Registration', icon: IdCardLanyard, roles: ['registration_admin'] },
  { id: 'welfare', label: 'Welfare', group: 'Registration', icon: HeartPulse, roles: ['welfare_staff'] },
  { id: 'checkin', label: 'Check-in', group: 'Registration', icon: QrCode, roles: ['checkin_staff'] },
  { id: 'payments', label: 'Payments', group: 'Finance', icon: CreditCard, roles: ['finance_admin', 'registration_admin'] },
  { id: 'fees', label: 'Fees and invoice', group: 'Finance', icon: Banknote, roles: ['finance_admin', 'registration_admin'] },
  { id: 'slides', label: 'Homepage slides', group: 'Website', icon: GalleryHorizontal, roles: ['content_editor'] },
  { id: 'gallery', label: 'Gallery', group: 'Website', icon: Images, roles: ['content_editor'] },
  // The website's pages of people, filled from the registrations (1 Jan 2027).
  { id: 'jury-page', label: 'Jury page', group: 'Website', icon: PanelsTopLeft, roles: ['content_editor', 'registration_admin', 'jury_coordinator'] },
  { id: 'volunteers-page', label: 'Volunteers page', group: 'Website', icon: PanelsTopLeft, roles: ['content_editor', 'registration_admin'] },
  { id: 'exports', label: 'Exports', group: 'Records', icon: Download, roles: ['registration_admin', 'finance_admin', 'checkin_staff', 'welfare_staff', 'viewer', 'content_editor', 'jury_coordinator'] },
  { id: 'activity', label: 'Activity log', group: 'Records', icon: History, roles: ['registration_admin'] },
  { id: 'email', label: 'Email log', group: 'Records', icon: Inbox, roles: ['registration_admin'] },
  { id: 'event', label: 'Dates and notices', group: 'Settings', icon: CalendarClock, roles: ['registration_admin'] },
  { id: 'accounts', label: 'Accounts', group: 'Settings', icon: UserCog, roles: [] },
]

const readHash = () => window.location.hash.replace(/^#/, '')

/** The next milestone, counted in Bangkok days, for the corner of the back-office header. */
function milestone() {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' })
  const days = (iso: string) => daysBetween(today, iso)
  if (today < '2027-01-18') return { count: days('2027-01-18'), label: 'until registration opens', date: '18 January 2027' }
  if (today <= '2027-04-30') return { count: days('2027-04-30'), label: 'until the regular rate ends', date: 'Regular rate ends 30 April 2027' }
  if (today < '2027-07-21') return { count: days('2027-07-21'), label: 'until the Olympiad', date: '21–28 July 2027, Bangkok' }
  if (today <= '2027-07-28') return { count: null, label: 'Olympiad week', date: '21–28 July 2027, Bangkok' }
  return { count: null, label: 'IOL 2027 has ended', date: 'Bangkok, 21–28 July 2027' }
}

function Milestone() {
  const m = milestone()
  return (
    <div className="reg-head-count">
      {m.count !== null ? <p><strong>{m.count}</strong> {m.count === 1 ? 'day' : 'days'} {m.label}</p> : <p><strong>{m.label}</strong></p>}
      <small>{m.date}</small>
    </div>
  )
}

export default function StaffHome({ user, onSessionEnd, session }: { user: User; onSessionEnd: () => void; session?: ReactNode }) {
  const role = user.role
  const isSuper = role === 'super_admin'
  const visible = sectionDefs.filter((s) => isSuper || s.roles.includes(role))
  const [active, setActive] = useState(() => (visible.some((s) => s.id === readHash()) ? readHash() : visible[0]?.id))
  const [navOpen, setNavOpen] = useState(false)
  const [openDelegation, setOpenDelegation] = useState<string | null>(null)
  // Whom the Jury page or Volunteers page opens for, from the button beside their name in the lists.
  const [pagePerson, setPagePerson] = useState<PagePerson | null>(null)
  const topRef = useRef<HTMLDivElement>(null)
  const mounted = useRef(false)

  // Each section is a history entry, so the browser's Back button goes to the previous section, and a link to another
  // section (#badges) in the same tab opens it (review of 27 Nov 2026).
  useEffect(() => {
    const follow = () => { const id = readHash(); if (visible.some((s) => s.id === id)) setActive(id) }
    window.addEventListener('hashchange', follow)
    return () => window.removeEventListener('hashchange', follow)
  }, [visible])
  useEffect(() => {
    if (!mounted.current) { mounted.current = true; return }
    if (active && readHash() !== active) window.history.pushState(null, '', `#${active}`)
    document.getElementById(`${active}-title`)?.focus({ preventScroll: true })
    const top = topRef.current?.getBoundingClientRect().top ?? 0
    if (top < 0) topRef.current?.scrollIntoView({ block: 'start' })
  }, [active])

  const head = role === 'participant'
    ? <PageHead title="Your registration" session={session} />
    // The greeting and countdown only on Home; elsewhere a slim header, so the work starts near the top (review of 27 Nov 2026).
    : active === 'home' || !active
      ? <PageHead title={`Hello, ${user.fullName}.`} intro="You see only the tools and data this role needs." session={session} aside={<Milestone />} />
      : <PageHead title="IOL 2027 back office" session={session} compact />
  const page = (body: ReactNode) => <>{head}<div className="reg-shell wrap">{body}</div></>

  if (role === 'participant') return page(<div className="reg-staff"><ParticipantPanel /></div>)

  const canOpen = role === 'registration_admin' || isSuper
  const openCountry = canOpen ? (id: string) => { setOpenDelegation(id); window.scrollTo({ top: 0 }) } : undefined
  if (openDelegation) {
    return <Workspace delegationId={openDelegation} onSessionEnd={onSessionEnd} session={session} staff={{ roleLabel: roleLabel[role], onBack: () => { setOpenDelegation(null); window.scrollTo({ top: 0 }) } }} />
  }

  const go = (id: string, person: PagePerson | null = null) => { setPagePerson(person); setActive(id); setNavOpen(false) }
  const panels: Record<string, () => ReactNode> = {
    home: () => <Home role={role} sections={visible.map((s) => s.id)} onGo={(id) => go(id)} />,
    overview: () => <Overview onGo={visible.some((s) => s.id === 'payments') ? (id) => go(id) : undefined} />,
    countries: () => <Countries onOpen={openCountry} />,
    people: () => <People onOpen={openCountry} />,
    incomplete: () => <IncompletePanel onOpen={openCountry} />,
    transport: () => <TransportPanel canEdit={role === 'registration_admin' || isSuper} />,
    event: () => <EventSettingsPanel canEdit={role === 'registration_admin' || isSuper} />,
    applications: () => <Applications />,
    invites: () => <Invites />,
    badges: () => <Badges />,
    welfare: () => <Welfare />,
    checkin: () => <CheckinPanel />,
    payments: () => <Payments canReview={role === 'finance_admin' || isSuper} />,
    fees: () => <><FeeSettingsPanel canEdit={role === 'finance_admin' || isSuper} /><InvoiceSettingsPanel canEdit={role === 'finance_admin' || isSuper} /></>,
    contest: () => <Contest />,
    jury: () => <SignedUp kind="jury" onOpen={openCountry} onWebsite={(person) => go('jury-page', person)} />,
    volunteers: () => <SignedUp kind="volunteers" onOpen={openCountry} onWebsite={(person) => go('volunteers-page', person)} />,
    exports: () => <Exports />,
    slides: () => <SlidesPanel />,
    gallery: () => <GalleryPanel />,
    'jury-page': () => <PeoplePageEditor page="jury" start={pagePerson} />,
    'volunteers-page': () => <PeoplePageEditor page="volunteers" start={pagePerson} />,
    activity: () => <Activity />,
    email: () => <EmailLog />,
    accounts: () => <Accounts me={user} />,
  }
  const current = visible.find((s) => s.id === active) ?? visible[0]
  if (!current) return page(<div className="reg-staff"><Panel id="none" title="Nothing to show" intro="Your role has no back-office tools yet."><span /></Panel></div>)
  if (visible.length === 1) return page(<div className="reg-staff">{panels[current.id]()}</div>)
  const groups = [...new Set(visible.map((s) => s.group))]

  return page(
    <div className="reg-staff-layout" ref={topRef}>
      <nav className={`reg-rail reg-staff-rail${navOpen ? ' is-open' : ''}`} aria-label="Back office">
        <button type="button" className="reg-rail-toggle" aria-expanded={navOpen} onClick={() => setNavOpen((v) => !v)}>
          <span>Back office</span>
          <strong>{current.label}</strong>
        </button>
        {groups.map((group) => (
          <div key={group} className="reg-staff-group">
            <p className="reg-rail-group" id={`staff-group-${group}`}>{group}</p>
            <ul aria-labelledby={`staff-group-${group}`}>
              {visible.filter((s) => s.group === group).map((s) => {
                const Icon = s.icon
                return (
                  <li key={s.id}>
                    <button type="button" className={`reg-rail-item${s.id === current.id ? ' is-current' : ''}`} aria-current={s.id === current.id ? 'page' : undefined} onClick={() => go(s.id)}>
                      <span className="reg-rail-icon"><Icon size={17} aria-hidden="true" /></span>
                      <span className="reg-rail-text"><span>{s.label}</span></span>
                    </button>
                  </li>
                )
              })}
            </ul>
          </div>
        ))}
      </nav>
      <div className="reg-staff-main" key={current.id}>{panels[current.id]()}</div>
    </div>
  )
}
