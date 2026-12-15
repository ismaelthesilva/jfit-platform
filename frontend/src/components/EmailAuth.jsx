// JFit Cloud only (GET /api/config → `cloud`): an account starts with a confirmed e-mail, and a
// lost one is recovered with it. One sheet for both: the address, the six-digit code, then either
// a name and a passkey (new) or a passkey for the profile the address already has. The server
// decides everything (api/email/); a self-hosted instance never shows any of this.
import { useEffect, useState } from 'react'
import { useStore, hasData } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { t } from '../lib/i18n.js'
import { getLang } from '../lib/i18n-core.js'
import { emailStart, emailVerify, emailRecover, passkeyRegister, passkeyError, bio } from '../lib/api.js'
import { askAddDeviceData } from '../sheets.jsx'
import { looksLikeEmail } from './PasswordAuth.jsx'
import { Button } from './ui.jsx'

export const cloudOn = config => !!config?.cloud

export function emailError(e) {
  switch (e?.data?.code) {
    case 'email-invalid': return t('That is not an e-mail address.')
    case 'code-invalid': return t('That code is not right.')
    case 'code-expired': return t('That code has expired. Ask for a new one.')
    case 'code-attempts': return t('Too many tries with that code. Ask for a new one.')
    case 'rate-limited': return t('Too many attempts. Try again in {0} s.', e.data.retryAfter || 60)
    case 'email-unavailable': return t('The e-mail could not be sent. Try again later.')
    case 'email-unverified': return t('Your e-mail confirmation ran out. Start again.')
    case 'account-exists': return t('This e-mail already has a profile.')
    case 'disabled': return t('This account has been disabled.')
  }
  return passkeyError(e, t('Registration failed'))
}

const gap = <div style={{ height: 10 }} />

export function EmailAuthSheet({ close, recover = false }) {
  const config = useStore(s => s.config)
  const inviteOnly = !!config?.invite_only
  const [step, setStep] = useState('email')
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [invite, setInvite] = useState('')
  const [proof, setProof] = useState(null)   // { ticket, account, name }
  const [wait, setWait] = useState(0)        // seconds until another code may be asked for
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)

  useEffect(() => {
    if (wait <= 0) return
    const id = setTimeout(() => setWait(w => w - 1), 1000)
    return () => clearTimeout(id)
  }, [wait])

  // One request at a time; a dismissed passkey prompt is not an error.
  const run = async fn => {
    if (busy) return
    setBusy(true); setErr(null)
    try { await fn() }
    catch (e) {
      if (e.name === 'NotAllowedError' || e.name === 'AbortError') return
      if (e.data?.code === 'email-unverified') { setStep('email'); setProof(null) }
      if (e.data?.code === 'rate-limited' && step !== 'done') setWait(Math.min(e.data.retryAfter || 60, 3600))
      setErr(emailError(e))
    } finally { setBusy(false) }
  }

  const send = () => {
    const mail = email.trim()
    if (!looksLikeEmail(mail)) { setErr(t('That is not an e-mail address.')); return }
    run(async () => {
      const r = await emailStart(mail, recover ? 'recover' : 'verify', getLang())
      setCode(''); setStep('code'); setWait(r?.resendAfter || 60)
    })
  }
  const confirm = () => run(async () => {
    const r = await emailVerify(email.trim(), code.trim())
    setProof(r); setStep('done')
  })
  const create = () => {
    const n = name.trim()
    if (!n) { setErr(t('Enter a name')); return }
    if (inviteOnly && !invite.trim()) { setErr(t('An invite code is required')); return }
    run(async () => {
      const u = await passkeyRegister(n, invite.trim(), proof.ticket)
      const st = useStore.getState()
      st.setUser(u); close()
      if (hasData(useStore.getState().S)) { await st.pushState(); useUI.getState().toast(t('Profile created, and this device’s data moved into it')) }
      else { await st.pullState(); useUI.getState().toast(t('Welcome, {0}', u.name)) }
    })
  }
  const addPasskey = () => run(async () => {
    const u = await emailRecover(proof.ticket)
    const st = useStore.getState()
    st.setUser(u, { adopt: true }); close()
    await st.adoptProfile(askAddDeviceData)
    useUI.getState().toast(t('Welcome back, {0}', u.name))
  })
  const submit = fn => ev => { ev.preventDefault(); fn() }
  const problem = err && <div className="small" role="alert" style={{ color: 'var(--red)', margin: '10px 0 0' }}>{err}</div>
  const title = <h3>{recover ? t('Recover your account') : t('Create your profile')}</h3>
  const note = text => <div className="muted small" style={{ marginBottom: 14, lineHeight: 1.5, overflowWrap: 'anywhere' }}>{text}</div>

  if (step === 'email') return <form onSubmit={submit(send)} noValidate>
    {title}
    {note(t('Enter your e-mail. We send you a 6-digit code to confirm it is yours.'))}
    <input className="input" type="email" name="email" autoComplete="email" inputMode="email" autoCapitalize="none" spellCheck={false}
      placeholder={t('E-mail')} aria-label={t('E-mail')} maxLength={254} value={email} onChange={e => setEmail(e.target.value)} />
    {problem}{gap}
    <Button variant="primary" type="submit" disabled={busy || wait > 0}>{wait > 0 ? t('Send a new code in {0} s', wait) : t('Send code')}</Button>
  </form>

  if (step === 'code') return <form onSubmit={submit(confirm)} noValidate>
    {title}
    {note(t('We sent a code to {0}. It works for 10 minutes.', email.trim()))}
    <input className="input" name="code" autoComplete="one-time-code" inputMode="numeric" maxLength={6} placeholder={t('6-digit code')} aria-label={t('6-digit code')}
      value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ''))} style={{ letterSpacing: '.3em', fontWeight: 700, textAlign: 'center' }} />
    {problem}{gap}
    <Button variant="primary" type="submit" disabled={busy || code.length !== 6}>{t('Confirm')}</Button>
    {gap}
    <Button type="button" onClick={send} disabled={busy || wait > 0}>{wait > 0 ? t('Send a new code in {0} s', wait) : t('Send a new code')}</Button>
    {gap}
    <Button type="button" variant="ghost" className="dim" onClick={() => { setStep('email'); setErr(null) }}>{t('Use another e-mail')}</Button>
  </form>

  if (proof.account) return <>
    {title}
    {note(t('This e-mail already has a profile: {0}. Add a passkey for it on this device.', proof.name))}
    {note(t('Adding a passkey here signs you out everywhere else.'))}
    {problem}{gap}
    <Button variant="primary" icon="fingerprint" onClick={addPasskey} disabled={busy}>{t('Create passkey')}</Button>
  </>

  return <form onSubmit={submit(create)} noValidate>
    {title}
    {recover && note(t('No profile uses this e-mail yet. Pick a name to create one.'))}
    {note(t('Pick a name, then confirm with {0}. The passkey lives on your device, so no password needed.', bio()))}
    <input className="input" name="username" autoComplete="username" placeholder={t('Your name')} aria-label={t('Your name')} maxLength={40} value={name} onChange={e => setName(e.target.value)} />
    {inviteOnly && <>
      {gap}
      <input className="input" placeholder={t('Invite code')} aria-label={t('Invite code')} maxLength={40} value={invite}
        onChange={e => setInvite(e.target.value.toUpperCase())} style={{ letterSpacing: '.14em', fontWeight: 600, textAlign: 'center' }} />
      <div className="dim small" style={{ marginTop: 6 }}>{t('This app is invite-only. Enter the code you were given.')}</div>
    </>}
    {problem}{gap}
    <Button variant="primary" type="submit" disabled={busy}>{t('Create passkey')}</Button>
  </form>
}

export const openEmailSignup = () => useUI.getState().openSheet(close => <EmailAuthSheet close={close} />)
export const openEmailRecovery = () => useUI.getState().openSheet(close => <EmailAuthSheet close={close} recover />)
