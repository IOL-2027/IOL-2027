// Signing in, creating a country's account (its national representative's) with an invitation code, verifying the email,
// and resetting a password (also how staff set their first password).
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ArrowLeft, ArrowRight, Check, CircleAlert, Info, KeyRound, LogIn, MailCheck, ShieldCheck } from 'lucide-react'
import { api, ApiError, type User } from './api'
import { mail } from './portalData'
import { Alert, TextField, focusFirstError, messageOf } from './ui'

const accountSteps = ['Invitation', 'Account', 'Email code']

function Stepper({ step, onBack }: { step: number; onBack?: (index: number) => void }) {
  return (
    <ol className="reg-stepper" aria-label="Account setup">
      {accountSteps.map((label, index) => {
        const state = index < step ? 'done' : index === step ? 'current' : 'upcoming'
        const marker = <span className="reg-stepper-mark" aria-hidden="true">{state === 'done' ? <Check size={14} strokeWidth={3} /> : index + 1}</span>
        return (
          <li key={label} className={`is-${state}`} aria-current={state === 'current' ? 'step' : undefined}>
            {state === 'done' && onBack
              ? <button type="button" onClick={() => onBack(index)}>{marker}<span className="reg-stepper-label">{label}</span><span className="reg-visually-hidden"> (completed, go back)</span></button>
              : <span className="reg-stepper-static">{marker}<span className="reg-stepper-label">{label}</span></span>}
          </li>
        )
      })}
    </ol>
  )
}

function useStepFocus(step: number | string) {
  const headingRef = useRef<HTMLHeadingElement>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const mounted = useRef(false)
  useEffect(() => {
    if (!mounted.current) { mounted.current = true; return }
    headingRef.current?.focus({ preventScroll: true })
    const top = rootRef.current?.getBoundingClientRect().top ?? 0
    if (top < 0 || top > window.innerHeight * 0.6) rootRef.current?.scrollIntoView({ block: 'start' })
  }, [step])
  return { headingRef, rootRef }
}

function DevCode({ code }: { code?: string }) {
  return code ? <p className="reg-devcode" role="status"><Info size={18} aria-hidden="true" /><span>Test server: email sending is switched off, so here is your code: <strong>{code}</strong></span></p> : null
}

function SignIn({ onSignedIn, onForgot, notice, staff }: { onSignedIn: (user: User) => void; onForgot: (email: string) => void; notice?: string; staff: boolean }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const formRef = useRef<HTMLFormElement>(null)
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    setBusy(true); setError('')
    try {
      const result = await api<{ user: User }>('/api/auth/login', { method: 'POST', body: { email: data.get('email'), password: data.get('password') } })
      onSignedIn(result.user)
    } catch (e) {
      setError(messageOf(e))
    } finally {
      setBusy(false)
    }
  }
  const forgot = () => onForgot(String(new FormData(formRef.current!).get('email') ?? '').trim())
  return (
    <form ref={formRef} className="reg-account-card" onSubmit={submit} noValidate>
      <h2>Sign in</h2>
      <p className="reg-lede">{staff ? 'For the IOL 2027 organising team.' : 'Started already? Sign in with the email you used. Everything you saved is still there.'}</p>
      {notice && <p className="reg-aside"><Info size={18} aria-hidden="true" />{notice}</p>}
      {error && <Alert>{error}</Alert>}
      {/* The organising team's shared accounts have a username, such as finance, and no mailbox (1 Jan 2027). */}
      {staff ? <TextField name="email" label="Username or email address" autoComplete="username" autoCapitalize="none" spellCheck={false} required />
        : <TextField name="email" label="Email address" type="email" autoComplete="username" required />}
      <TextField name="password" label="Password" type="password" autoComplete="current-password" required />
      <div className="reg-account-actions">
        <button type="submit" className="reg-btn reg-btn-primary" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'} <ArrowRight size={18} aria-hidden="true" /></button>
        <button type="button" className="reg-btn-link" onClick={forgot}><KeyRound size={16} aria-hidden="true" />Forgot your password?</button>
      </div>
      {staff && <p className="reg-reassure"><Info size={18} aria-hidden="true" /><span>New account with your own email address? Choose “Forgot your password?” and use the code from your setup email.</span></p>}
    </form>
  )
}

/** A shared staff account: a username on its own, or one of the long names these accounts had before 1 Jan 2027. */
const sharedAccount = (typed: string) => /^[a-z]+$/i.test(typed) || /@(iol2027(-dev)?\.web\.app|iol2027\.ioling\.org)$/i.test(typed)

function ResetPassword({ initialEmail, onDone, onBack, haveCode = false, staff = false }: { initialEmail: string; onDone: (user: User) => void; onBack: () => void; haveCode?: boolean; staff?: boolean }) {
  const [step, setStep] = useState<'email' | 'code'>(haveCode ? 'code' : 'email')
  const [email, setEmail] = useState(initialEmail)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [status, setStatus] = useState('')
  const [code, setCode] = useState<string>()
  const [busy, setBusy] = useState(false)
  const formRef = useRef<HTMLFormElement>(null)
  const { headingRef, rootRef } = useStepFocus(step)

  const request = async (address: string) => {
    const result = await api<{ developmentCode?: string }>('/api/auth/password-reset/request', { method: 'POST', body: { email: address } })
    setCode(result.developmentCode)
    setStatus(`If an account exists for ${address}, a 6-digit code is on its way. It expires in 30 minutes.`)
  }

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const address = String(data.get('email') ?? '').trim()
    const found: Record<string, string> = {}
    if (staff && sharedAccount(address)) found.email = `“${address}” is a shared account with no mailbox, so no code can be sent to it. Its password is in the document for that role.`
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) found.email = 'Enter the email address you sign in with.'
    if (step === 'code') {
      if (!/^\d{6}$/.test(String(data.get('code') ?? '').trim())) found.code = 'Enter the 6 digits from the email.'
      if (String(data.get('password') ?? '').length < 12) found.password = 'Use at least 12 characters.'
      else if (data.get('password') !== data.get('password2')) found.password2 = 'The passwords do not match. Type the same new password in both boxes.'
    }
    setErrors(found)
    if (Object.keys(found).length) { focusFirstError(formRef.current); return }
    setBusy(true)
    try {
      if (step === 'email') {
        await request(address)
        setEmail(address); setStep('code')
      } else {
        const result = await api<{ user: User }>('/api/auth/password-reset/confirm', {
          method: 'POST', body: { email: address, code: String(data.get('code')).trim(), password: String(data.get('password')) },
        })
        onDone(result.user)
      }
    } catch (e) {
      setErrors({ [step === 'email' ? 'email' : 'code']: messageOf(e) })
      focusFirstError(formRef.current)
    } finally {
      setBusy(false)
    }
  }

  const resend = async () => {
    setErrors({}); setStatus('')
    try { await request(email) } catch (e) { setErrors({ code: messageOf(e) }) }
  }

  return (
    <div ref={rootRef}>
      <form ref={formRef} className="reg-account-card" onSubmit={submit} noValidate key={step}>
        {step === 'email' ? <>
          <h2 ref={headingRef} tabIndex={-1}>Reset your password</h2>
          <p className="reg-lede">Enter the email address you sign in with. We will send you a 6-digit code so you can choose a new password.</p>
          {staff && <p className="reg-aside"><Info size={18} aria-hidden="true" /><span>This is for accounts with an email address of your own. The shared accounts, such as finance, have no mailbox: their password is in the document for each role. If you do not have it, write to <a href="mailto:iol2027.th@gmail.com">iol2027.th@gmail.com</a>.</span></p>}
          <TextField name="email" label="Email address" type="email" autoComplete="email" defaultValue={email} error={errors.email} />
          <div className="reg-account-actions">
            <button type="submit" className="reg-btn reg-btn-primary" disabled={busy}>{busy ? 'Sending…' : 'Send a code'} <ArrowRight size={18} aria-hidden="true" /></button>
            <button type="button" className="reg-btn-link" onClick={() => { setErrors({}); setStep('code') }}>I already have a code</button>
          </div>
        </> : <>
          <h2 ref={headingRef} tabIndex={-1}>Choose a new password</h2>
          <p className="reg-lede">Enter the code from the email and a new password. You will be signed out everywhere else, so only you stay signed in.</p>
          <DevCode code={code} />
          <TextField name="email" label="Email address" type="email" autoComplete="email" defaultValue={email} error={errors.email} />
          <TextField name="code" label="Code from the email" inputMode="numeric" autoComplete="one-time-code" maxLength={6} className="reg-control reg-control-otp" error={errors.code} />
          <TextField name="password" label="New password" hint="At least 12 characters." type="password" autoComplete="new-password" error={errors.password} />
          <TextField name="password2" label="Confirm new password" type="password" autoComplete="new-password" error={errors.password2} />
          <p className="reg-reassure"><MailCheck size={18} aria-hidden="true" /><span>No email? Check spam, or <button type="button" className="reg-inline-btn" onClick={resend}>send a new code</button>.</span></p>
          <p className="reg-status-line" role="status">{status}</p>
          <div className="reg-account-actions">
            <button type="submit" className="reg-btn reg-btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save password and sign in'} <ArrowRight size={18} aria-hidden="true" /></button>
          </div>
        </>}
        <p className="reg-reassure"><button type="button" className="reg-btn-link" onClick={onBack}><ArrowLeft size={16} aria-hidden="true" />Back to sign in</button></p>
      </form>
    </div>
  )
}

export type InviteKind = 'country' | 'jury' | 'volunteer'
type Invite = { code: string; countryTerritory: string; accreditedOrganisation: string | null; kind?: InviteKind }
type UsedCode = { country: string; accountHint: string | null }
const codePattern = /^IOL2027-[A-Z]{3}-[A-Z0-9]{4}$/i

function SignUp({ onCreated, onSignIn, onForgot, initialCode, onKind }: {
  onCreated: (user: User, developmentCode?: string) => void; onSignIn: () => void; onForgot: () => void; initialCode?: string; onKind?: (kind: InviteKind) => void
}) {
  const [step, setStep] = useState(0)
  const [invite, setInvite] = useState<Invite | null>(null)
  const [used, setUsed] = useState<UsedCode | null>(null)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const formRef = useRef<HTMLFormElement>(null)
  const { headingRef, rootRef } = useStepFocus(used ? 'used' : step)

  /** Checks a code. A used one means the account exists already, so the answer is to sign in, not an error. */
  const checkCode = async (code: string) => {
    try {
      const result = await api<{ invite: Invite }>('/api/registration/invite/verify', { method: 'POST', body: { code } })
      setInvite(result.invite); setStep(1); onKind?.(result.invite.kind ?? 'country')
    } catch (e) {
      if (e instanceof ApiError && e.data?.codeUsed) setUsed({ country: String(e.data.countryTerritory ?? ''), accountHint: (e.data.accountHint as string | null) ?? null })
      else throw e
    }
  }

  // A link from the invitation email carries the code: check it straight away.
  const checkedLink = useRef(false)
  useEffect(() => {
    if (checkedLink.current || !initialCode || !codePattern.test(initialCode)) return
    checkedLink.current = true
    setBusy(true)
    checkCode(initialCode.toUpperCase()).catch((e) => setErrors({ code: messageOf(e) })).finally(() => setBusy(false))
  }, [initialCode])

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const value = (name: string) => String(data.get(name) ?? '').trim()
    const found: Record<string, string> = {}
    if (step === 0 && !codePattern.test(value('code'))) found.code = 'Enter the code in the format IOL2027-ABC-1234. It is in the invitation email from the organisers.'
    if (step === 1) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value('email'))) found.email = 'Enter an email address like name@example.org.'
      if (String(data.get('password') ?? '').length < 12) found.password = 'Use at least 12 characters.'
      else if (data.get('password') !== data.get('password2')) found.password2 = 'The passwords do not match. Type the same password in both boxes.'
    }
    setErrors(found)
    if (Object.keys(found).length) { focusFirstError(formRef.current); return }
    setBusy(true)
    try {
      if (step === 0) {
        await checkCode(value('code'))
      } else if (invite) {
        const result = await api<{ user: User; developmentCode?: string }>('/api/registration/team-leader-account', {
          method: 'POST', body: { inviteCode: invite.code, email: value('email'), password: String(data.get('password')) },
        })
        onCreated(result.user, result.developmentCode)
      }
    } catch (e) {
      setErrors({ [step === 0 ? 'code' : 'email']: messageOf(e) })
      focusFirstError(formRef.current)
    } finally {
      setBusy(false)
    }
  }

  if (used) {
    return (
      <div ref={rootRef} className="reg-account-card reg-used">
        <span className="reg-used-icon" aria-hidden="true"><LogIn size={22} /></span>
        <h2 ref={headingRef} tabIndex={-1}>This code has been used</h2>
        <p className="reg-lede">
          The account for <strong>{used.country}</strong> was created with it{used.accountHint ? <>, using <strong>{used.accountHint}</strong></> : null}.
          Sign in with that account to carry on where you left off. Nothing you saved is lost.
        </p>
        <div className="reg-account-actions">
          <button type="button" className="reg-btn reg-btn-primary" onClick={onSignIn}>Sign in <ArrowRight size={18} aria-hidden="true" /></button>
          <button type="button" className="reg-btn-link" onClick={onForgot}><KeyRound size={16} aria-hidden="true" />Forgot the password?</button>
        </div>
        <p className="reg-reassure"><Info size={18} aria-hidden="true" /><span>Not your account? Someone else in your country may have set it up: ask them, or write to <a href="mailto:iol2027.th@gmail.com">iol2027.th@gmail.com</a>. <button type="button" className="reg-inline-btn" onClick={() => { setUsed(null); setStep(0); setErrors({}) }}>Try another code</button></span></p>
      </div>
    )
  }

  return (
    <div ref={rootRef}>
      <Stepper step={step} onBack={(index) => { setErrors({}); setStep(index); if (index === 0) onKind?.('country') }} />
      <form ref={formRef} className="reg-account-card" onSubmit={submit} noValidate key={step}>
        {step === 0 && <>
          <h2 ref={headingRef} tabIndex={-1}>Enter your invitation code</h2>
          <p className="reg-lede">Each country or territory receives one code by email. It links your account to the right country and team allowance.</p>
          <TextField name="code" label="Invitation code" hint="Example: IOL2027-ABC-1234" error={errors.code} className="reg-control reg-control-code" autoComplete="off" spellCheck={false} defaultValue={invite?.code ?? initialCode} />
          <p className="reg-reassure"><ShieldCheck size={18} aria-hidden="true" />Codes are sent by the organisers: to each country’s official contact, and to invited jury members and volunteers.</p>
          <div className="reg-account-actions"><button type="submit" className="reg-btn reg-btn-primary" disabled={busy}>{busy ? 'Checking…' : 'Check code'} <ArrowRight size={18} aria-hidden="true" /></button></div>
        </>}
        {step === 1 && invite && <>
          {invite.kind && invite.kind !== 'country' ? <>
            <h2 ref={headingRef} tabIndex={-1}>{invite.kind === 'jury' ? 'Create your jury account' : 'Create your volunteer account'}</h2>
            <p className="reg-lede">This account is for you alone: each {invite.kind === 'jury' ? 'jury member' : 'volunteer'} registers with their own email address. Your name comes in the first step.</p>
            <div className="reg-confirmed">
              <Check size={18} strokeWidth={3} aria-hidden="true" />
              <div><strong>{invite.kind === 'jury' ? 'IOL 2027 jury' : 'IOL 2027 volunteers'}</strong><span>set by your invitation code</span></div>
            </div>
          </> : <>
            <h2 ref={headingRef} tabIndex={-1}>Create your country’s account</h2>
            <p className="reg-lede">The national representative uses this account for the whole registration, so use an address your team can rely on. Names come later, in Team and observers.</p>
            <div className="reg-confirmed">
              <Check size={18} strokeWidth={3} aria-hidden="true" />
              <div><strong>{invite.countryTerritory}</strong><span>{invite.accreditedOrganisation ? `${invite.accreditedOrganisation} · ` : ''}set by your invitation code</span></div>
            </div>
          </>}
          <TextField name="email" label="Email address" hint="For signing in and for official notices from the organisers." error={errors.email} type="email" autoComplete="email" />
          <TextField name="password" label="Password" hint="At least 12 characters." error={errors.password} type="password" autoComplete="new-password" />
          <TextField name="password2" label="Confirm password" error={errors.password2} type="password" autoComplete="new-password" />
          <div className="reg-account-actions">
            <button type="submit" className="reg-btn reg-btn-primary" disabled={busy}>{busy ? 'Creating…' : 'Create account'} <ArrowRight size={18} aria-hidden="true" /></button>
            <button type="button" className="reg-btn-link" onClick={() => { setErrors({}); setStep(0); onKind?.('country') }}><ArrowLeft size={16} aria-hidden="true" />Back</button>
          </div>
        </>}
      </form>
    </div>
  )
}

/**
 * The last step of the account setup. `fresh` is straight after creating the account, when the code has just been sent;
 * otherwise this is a national representative coming back to an unverified account, so a new code goes out as the page opens.
 */
export function VerifyEmail({ user, developmentCode, fresh, onVerified, onSignOut, onAddressChanged }: {
  user: User; developmentCode?: string; fresh: boolean; onVerified: (user: User) => void; onSignOut: () => void
  /** The page header shows the signed-in address, so it follows a corrected one. */
  onAddressChanged?: (email: string) => void
}) {
  const [address, setAddress] = useState(user.email)
  const [changing, setChanging] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [code, setCode] = useState(developmentCode)
  const [busy, setBusy] = useState(false)
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const otp = String(new FormData(event.currentTarget).get('otp') ?? '').trim()
    if (!/^\d{6}$/.test(otp)) { setError('Enter the 6 digits from the email.'); return }
    setBusy(true); setError('')
    try { onVerified((await api<{ user: User }>('/api/auth/verify-email', { method: 'POST', body: { code: otp } })).user) }
    catch (e) { setError(messageOf(e)) }
    finally { setBusy(false) }
  }
  const resend = async (quiet = false) => {
    setError(''); setStatus('')
    try {
      const result = await api<{ developmentCode?: string }>('/api/auth/verify-email/request', { method: 'POST' })
      if (result.developmentCode) setCode(result.developmentCode)
      if (!quiet) setStatus(`A new code is on its way to ${address}.`)
    } catch (e) {
      // 429: a code went out less than a minute ago and still works.
      if (!(quiet && e instanceof ApiError && e.status === 429)) setError(messageOf(e))
    }
  }
  /** A mistyped address, corrected before it is confirmed; the new code goes to the new address. */
  const changeAddress = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const email = String(new FormData(event.currentTarget).get('new-email') ?? '').trim()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { setError('Enter an email address like name@example.org.'); return }
    setBusy(true); setError(''); setStatus('')
    try {
      const result = await api<{ email: string; developmentCode?: string }>('/api/auth/verify-email/change-address', { method: 'POST', body: { email } })
      setAddress(result.email); setChanging(false); onAddressChanged?.(result.email)
      if (result.developmentCode) setCode(result.developmentCode)
      setStatus(`Changed. A new code is on its way to ${result.email}.`)
    } catch (e) { setError(messageOf(e)) } finally { setBusy(false) }
  }
  const sentOnOpen = useRef(false)
  useEffect(() => {
    if (fresh || sentOnOpen.current) return
    sentOnOpen.current = true
    resend(true)
  }, [fresh])
  if (changing) {
    return (
      <div>
        <Stepper step={2} />
        <form className="reg-account-card" onSubmit={changeAddress} noValidate>
          <h2>Change your email address</h2>
          <p className="reg-lede">Your account and anything you saved stay as they are. We send a new code to the new address.</p>
          <div className={`reg-field${error ? ' has-error' : ''}`}>
            <label htmlFor="acc-new-email">New email address</label>
            {error && <p className="reg-error" id="acc-new-email-error"><CircleAlert size={16} aria-hidden="true" />{error}</p>}
            <input id="acc-new-email" name="new-email" type="email" autoComplete="email" className="reg-control" defaultValue={address} aria-invalid={error ? true : undefined} aria-describedby={error ? 'acc-new-email-error' : undefined} />
          </div>
          <div className="reg-account-actions">
            <button type="submit" className="reg-btn reg-btn-primary" disabled={busy}>{busy ? 'Changing…' : 'Change and send a new code'} <ArrowRight size={18} aria-hidden="true" /></button>
            <button type="button" className="reg-btn-link" onClick={() => { setError(''); setChanging(false) }}><ArrowLeft size={16} aria-hidden="true" />Back</button>
          </div>
        </form>
      </div>
    )
  }
  return (
    <div>
      <Stepper step={2} />
      <form className="reg-account-card" onSubmit={submit} noValidate>
        <h2>{fresh ? 'Check your email' : 'One step left: your email'}</h2>
        <p className="reg-lede">{fresh
          ? <>We sent a 6-digit code to <strong>{address}</strong>. It expires in 30 minutes.</>
          : <>Your account is set up, but the email address still needs verifying. We sent a new 6-digit code to <strong>{address}</strong>.</>}</p>
        <p className="reg-hint reg-verify-from">Look for an email from <strong>{mail.from}</strong>, “{mail.verification}”. Every email about your registration comes from this address, so add it to your contacts.</p>
        <DevCode code={code} />
        <div className={`reg-field${error ? ' has-error' : ''}`}>
          <label htmlFor="acc-otp">Code from the email</label>
          {error && <p className="reg-error" id="acc-otp-error"><CircleAlert size={16} aria-hidden="true" />{error}</p>}
          <input id="acc-otp" name="otp" className="reg-control reg-control-otp" inputMode="numeric" autoComplete="one-time-code" maxLength={6} aria-invalid={error ? true : undefined} aria-describedby={error ? 'acc-otp-error' : undefined} />
        </div>
        <p className="reg-reassure"><MailCheck size={18} aria-hidden="true" />
          <span>No email? Check spam, or <button type="button" className="reg-inline-btn" onClick={() => resend()}>send a new code</button>. Wrong address? <button type="button" className="reg-inline-btn" onClick={() => { setError(''); setChanging(true) }}>Change it</button>. Or <button type="button" className="reg-inline-btn" onClick={onSignOut}>sign out</button>.</span>
        </p>
        <p className="reg-status-line" role="status">{status}</p>
        <div className="reg-account-actions"><button type="submit" className="reg-btn reg-btn-primary" disabled={busy}>{busy ? 'Checking…' : 'Verify and continue'} <ArrowRight size={18} aria-hidden="true" /></button></div>
      </form>
    </div>
  )
}

/**
 * Sign in, or create a country's account with an invitation code, in one card. The organisers' door (allowSignup false)
 * offers only sign-in and password reset. initialCode (from an invitation email link) opens the sign-up with it filled in.
 */
export function Entry({ onSignedIn, onCreated, notice, allowSignup = true, initialCode, onKind }: {
  onSignedIn: (user: User) => void; onCreated: (user: User, code?: string) => void; notice?: string; allowSignup?: boolean; initialCode?: string; onKind?: (kind: InviteKind) => void
}) {
  // A staff account set-up email links here with ?reset=<their address>: straight to choosing a password, the email filled in.
  const [linkEmail] = useState(() => new URLSearchParams(window.location.search).get('reset') ?? '')
  const [mode, setMode] = useState<'signin' | 'signup' | 'reset'>(linkEmail ? 'reset' : allowSignup && initialCode ? 'signup' : 'signin')
  const [resetEmail, setResetEmail] = useState(linkEmail)
  return (
    <div className="reg-account reg-entry">
      {mode !== 'reset' && allowSignup && (
        <div className="reg-switch" role="group" aria-label="How do you want to start?">
          <button type="button" aria-pressed={mode === 'signin'} className={mode === 'signin' ? 'active' : undefined} onClick={() => setMode('signin')}>Sign in</button>
          <button type="button" aria-pressed={mode === 'signup'} className={mode === 'signup' ? 'active' : undefined} onClick={() => setMode('signup')}>I have an invitation code</button>
        </div>
      )}
      {mode === 'signin' && <SignIn staff={!allowSignup} onSignedIn={onSignedIn} notice={notice} onForgot={(email) => { setResetEmail(email); setMode('reset') }} />}
      {mode === 'signup' && <SignUp onCreated={onCreated} initialCode={initialCode} onKind={onKind} onSignIn={() => setMode('signin')} onForgot={() => { setResetEmail(''); setMode('reset') }} />}
      {mode === 'reset' && <ResetPassword initialEmail={resetEmail} haveCode={Boolean(linkEmail) && resetEmail === linkEmail} staff={!allowSignup} onDone={onSignedIn} onBack={() => setMode('signin')} />}
    </div>
  )
}
