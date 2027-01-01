// The registration portal's sign-in (portal / for national representatives, /staff for organisers), then the representative's
// workspace or the staff back office. Either door signs in any account; the role decides what opens.
import { useCallback, useEffect, useState, type ComponentType, type ReactNode } from 'react'
import { ArrowRight, ArrowUpRight, CalendarDays, ClipboardList, Clock, LifeBuoy, MailQuestion, QrCode, Route, ShieldCheck } from 'lucide-react'
import { portalPath } from '../launch'
import { api, ApiError, type User } from './api'
import { Entry, VerifyEmail, type InviteKind } from './AuthForms'
import StaffHome from './StaffHome'
import Workspace from './Workspace'
import { Alert, PageHead, SessionBar, messageOf } from './ui'
import './registration.css'
import './phone.css'

type Door = 'team' | 'staff'
type PageState =
  | { status: 'loading' }
  | { status: 'unavailable'; message: string }
  | { status: 'ready'; user: User | null }

const heroCopy: Record<Door, { title: ReactNode; lede: string }> = {
  team: {
    title: <>Register your country for <em>IOL&nbsp;2027.</em></>,
    lede: 'One national representative registers the whole delegation: teams, payment, people and travel. Everything you save is kept, so it can be done over several sittings. Invited jury members and volunteers register here too, each with their own code.',
  },
  staff: {
    title: <>The back office for the <em>organising team.</em></>,
    lede: 'Invitation codes, payments, people, welfare and check-in for IOL 2027. Each role sees only what it needs.',
  },
}

// Once a jury or volunteer code is checked, the page speaks to them rather than to a national representative (review of
// 27 Nov 2026).
const personalCopy: Record<'jury' | 'volunteer', { title: ReactNode; lede: string }> = {
  jury: {
    title: <>Register for the <em>IOL&nbsp;2027 jury.</em></>,
    lede: 'Each invited jury member registers on their own, with the code from their invitation: your details, your room, your travel and a consent form. Bringing an observer or asking for a single room has a fee.',
  },
  volunteer: {
    title: <>Register as an <em>IOL&nbsp;2027 volunteer.</em></>,
    lede: 'Each selected volunteer registers on their own, with the code from their invitation: your details, your room, your travel and a consent form. There is nothing to pay unless you ask for a single room.',
  },
}

type GuideItem = {
  icon: ComponentType<{ size?: number; 'aria-hidden'?: boolean | 'true' }>
  title: string; list?: string[]; body: ReactNode; links?: { href: string; label: string; external?: boolean }[]
}

// Kept to three short items each, so the sign-in card stays the first thing people see.
const guides: Record<Door, GuideItem[]> = {
  team: [
    {
      icon: Route, title: 'New to the portal?',
      body: 'The guide shows every step with pictures, from the invitation code to the badges. You can stop at any point and pick up where you left off.',
      links: [{ href: '/docs/national-representatives', label: 'Step-by-step guide', external: true }, { href: '/docs/faq', label: 'Questions and answers', external: true }],
    },
    {
      icon: ClipboardList, title: 'Have these ready',
      list: ['The invitation code from the organisers’ email', 'An email address your team can rely on', 'How many teams (up to two if accredited) and observers'],
      body: 'Payment, passport details and flights come later.',
      links: [{ href: '/registration/fees-deadlines', label: 'Fees and deadlines', external: true }],
    },
    {
      icon: MailQuestion, title: 'No invitation code?',
      body: <>Codes go by email from iol2027.th@gmail.com to the official contact of each accredited country or territory. Check the spam folder, or ask that contact. Still nothing? <a href="mailto:iol2027.th@gmail.com">Write to us</a>.</>,
    },
  ],
  staff: [
    { icon: ShieldCheck, title: 'Each role has its own tools', body: 'Registration, Finance, Welfare, Check-in and Viewer accounts each open what they need, and nothing else. Ask a super admin if you need more.' },
    { icon: QrCode, title: 'Scanning badges?', body: 'Check-in staff scan badges at the arrival desk and at event checkpoints.', links: [{ href: portalPath('/check-in'), label: 'Open the badge scanner' }] },
    { icon: LifeBuoy, title: 'Something not working?', body: <>Write to the registration team at <a href="mailto:iol2027.th@gmail.com">iol2027.th@gmail.com</a>, with a screenshot if you can.</> },
  ],
}

function Hero({ door, session, kind = 'country' }: { door: Door; session: ReactNode; kind?: InviteKind }) {
  const copy = door === 'team' && kind !== 'country' ? personalCopy[kind] : heroCopy[door]
  return (
    <header className="reg-hero">
      <div className="wrap">
        <div className="reg-head-top">{session}</div>
        <div className="reg-hero-main">
          <h1>{copy.title}</h1>
          <div className="reg-hero-side">
            <p>{copy.lede}</p>
            {door === 'team' && kind === 'country' && (
              <ul className="reg-hero-meta">
                <li><CalendarDays size={16} aria-hidden="true" />Registration opens 18 January 2027</li>
                <li><Clock size={16} aria-hidden="true" />Early bird rate until 12 March, regular rate until 30 April</li>
              </ul>
            )}
          </div>
        </div>
      </div>
    </header>
  )
}

function personalGuide(kind: 'jury' | 'volunteer'): GuideItem[] {
  const jury = kind === 'jury'
  return [
    {
      icon: ClipboardList, title: 'Have these ready',
      list: ['The invitation code from your email', 'Your own email address', 'Your passport (or Thai ID card) details, and a photo of yourself'],
      body: 'Flights can follow once they are booked. If you live in Thailand, you only say so.',
      links: [{ href: jury ? '/docs/jury' : '/docs/volunteers', label: 'Step-by-step guide', external: true }],
    },
    {
      icon: Route, title: jury ? 'About the jury' : 'About volunteering',
      body: jury ? 'What the jury does at IOL 2027, and who is on it.' : 'What volunteers do at IOL 2027, and how selection works.',
      links: [{ href: jury ? '/people/jury' : '/people/volunteers', label: jury ? 'The jury' : 'Volunteers', external: true }],
    },
    {
      icon: MailQuestion, title: 'No code, or a problem?',
      body: <>Codes go by email from iol2027.th@gmail.com to {jury ? 'invited jury members' : 'selected volunteers'}. Check the spam folder. Still nothing? <a href="mailto:iol2027.th@gmail.com">Write to us</a>.</>,
    },
  ]
}

function Guide({ door, kind = 'country' }: { door: Door; kind?: InviteKind }) {
  const items = door === 'team' && kind !== 'country' ? personalGuide(kind) : guides[door]
  return (
    <aside className="reg-guide" aria-labelledby="reg-guide-title">
      <h2 id="reg-guide-title">{door === 'staff' ? 'Good to know' : 'Before you start'}</h2>
      <ul>
        {items.map((item) => {
          const Icon = item.icon
          return (
            <li key={item.title}>
              <span className="reg-guide-icon"><Icon size={20} aria-hidden="true" /></span>
              <div>
                <h3>{item.title}</h3>
                {item.list && <ul className="reg-guide-list">{item.list.map((line) => <li key={line}>{line}</li>)}</ul>}
                <p>{item.body}</p>
                {item.links?.map((link) => (
                  <a key={link.href} className="reg-guide-link" href={link.href} {...(link.external ? { target: '_blank', rel: 'noreferrer' } : {})}>
                    {link.label}{link.external ? <><ArrowUpRight size={15} aria-hidden="true" /><span className="reg-visually-hidden"> (opens the IOL 2027 website)</span></> : <ArrowRight size={15} aria-hidden="true" />}
                  </a>
                ))}
              </div>
            </li>
          )
        })}
      </ul>
    </aside>
  )
}

export default function TeamLeaderPortal({ door = 'team' }: { door?: Door }) {
  const [state, setState] = useState<PageState>({ status: 'loading' })
  const [inviteCode] = useState(() => new URLSearchParams(window.location.search).get('invite') ?? undefined)
  const [devCode, setDevCode] = useState<string>()
  const [fromSignup, setFromSignup] = useState(false)
  const [notice, setNotice] = useState<string>()
  const [kind, setKind] = useState<InviteKind>('country')

  const loadMe = useCallback(async () => {
    try {
      const result = await api<{ user: User | null }>('/api/auth/me')
      setState({ status: 'ready', user: result.user })
    } catch (e) {
      // 503 means this site has no registration server behind it (the public site before go-live).
      setState({ status: 'unavailable', message: e instanceof ApiError && e.status === 503 ? '' : messageOf(e) })
    }
  }, [])
  useEffect(() => { loadMe() }, [loadMe])

  const signOut = useCallback(async () => {
    try { await api('/api/auth/logout', { method: 'POST' }) } catch { /* the session is cleared locally either way */ }
    setDevCode(undefined); setFromSignup(false); setNotice(undefined); setKind('country')
    setState({ status: 'ready', user: null })
    window.scrollTo({ top: 0 })
  }, [])
  const sessionEnded = useCallback(() => {
    setNotice('Your session ended. Please sign in again.')
    setState({ status: 'ready', user: null })
  }, [])

  // The name given in the registration, so "Signed in as" says it from the moment it is saved.
  const named = useCallback((fullName: string) => setState((now) => (now.status === 'ready' && now.user && now.user.fullName !== fullName ? { ...now, user: { ...now.user, fullName } } : now)), [])
  const user = state.status === 'ready' ? state.user : null
  const session = <SessionBar user={user} onSignOut={signOut} />

  if (state.status === 'loading') {
    return (
      <div className="reg-page">
        <header className="reg-head reg-head-loading" />
        <p className="reg-loading" role="status">Loading…</p>
      </div>
    )
  }

  if (user?.emailVerified && user.role === 'team_leader') {
    return (
      <div className="reg-page">
        {user.delegationId
          ? <Workspace delegationId={user.delegationId} onSessionEnd={sessionEnded} onName={named} session={session} />
          : <>
            <PageHead title="Your registration" session={session} />
            <div className="reg-shell wrap"><div className="reg-panel"><Alert>This account is not linked to a delegation. Please contact the organisers.</Alert></div></div>
          </>}
      </div>
    )
  }

  if (user?.emailVerified) return <div className="reg-page"><StaffHome user={user} onSessionEnd={sessionEnded} session={session} /></div>

  // Signed out, or partway through creating the account: the welcome band, the card, and a short guide.
  return (
    <div className="reg-page">
      <Hero door={door} session={session} kind={kind} />
      <div className="reg-landing wrap">
        <div className="reg-landing-main">
          {state.status === 'unavailable' && (
            <div className="reg-account reg-entry"><div className="reg-account-card">
              <h2>Registration opens on 18 January 2027</h2>
              <p className="reg-lede">Accounts are created with the invitation code each country receives by email. Until then, you can read how registration works.</p>
              <div className="reg-account-actions"><a className="reg-btn reg-btn-primary" href="/registration">How registration works <ArrowRight size={18} aria-hidden="true" /></a></div>
              {state.message && <p className="reg-hint">{state.message}</p>}
            </div></div>
          )}
          {state.status === 'ready' && !user && (
            <Entry notice={notice} allowSignup={door === 'team'} initialCode={inviteCode} onKind={setKind} onSignedIn={(u) => { setNotice(undefined); setState({ status: 'ready', user: u }) }}
              onCreated={(u, code) => { setDevCode(code); setFromSignup(true); setState({ status: 'ready', user: u }) }} />
          )}
          {user && !user.emailVerified && (
            <div className="reg-account reg-entry">
              <VerifyEmail user={user} developmentCode={devCode} fresh={fromSignup} onSignOut={signOut}
                onAddressChanged={(email) => setState({ status: 'ready', user: { ...user, email } })}
                onVerified={(u) => { setDevCode(undefined); setState({ status: 'ready', user: u }); window.scrollTo({ top: 0 }) }} />
            </div>
          )}
        </div>
        <Guide door={door} kind={kind} />
      </div>
    </div>
  )
}
