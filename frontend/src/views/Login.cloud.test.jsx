// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

/* JFit Cloud (config.cloud): "Create new profile" and "Lost access?" open the e-mail sheet, which
   walks address, code, then a name and passkey, or a passkey for the profile the address has.
   Without config.cloud the sign-in screen is the self-hosted one. */
const mocks = vi.hoisted(() => {
  const state = { config: null, sheets: [], store: null }
  state.reset = () => {
    state.store = { S: {}, user: null, linkCode: null, setUser: vi.fn(), adoptProfile: vi.fn(async () => {}), setGuest: vi.fn(), loadConfig: vi.fn(async () => state.config), pushState: vi.fn(), pullState: vi.fn(async () => {}) }
  }
  state.api = { emailStart: vi.fn(), emailVerify: vi.fn(), emailRecover: vi.fn(), passkeyRegister: vi.fn() }
  return state
})
vi.mock('../store/useStore.js', () => {
  const snap = () => ({ ...mocks.store, config: mocks.config })
  const useStore = selector => selector ? selector(snap()) : snap()
  useStore.getState = snap
  return { useStore, hasData: () => false }
})
vi.mock('../store/useUI.js', () => {
  const snap = () => ({ toast: vi.fn(), openSheet: render => { mocks.sheets.push(render); return {} } })
  const useUI = selector => selector ? selector(snap()) : snap()
  useUI.getState = snap
  return { useUI }
})
vi.mock('../lib/api.js', () => ({
  webauthnOK: () => true, passkeyLogin: vi.fn(), bio: () => 'your fingerprint', passkeyError: (e, fallback) => e?.message || fallback,
  api: vi.fn(), passkeyAssertion: vi.fn(), passwordLogin: vi.fn(), passwordRegister: vi.fn(), passwordResetRedeem: vi.fn(), createPasskey: vi.fn(),
  emailStart: (...a) => mocks.api.emailStart(...a), emailVerify: (...a) => mocks.api.emailVerify(...a),
  emailRecover: (...a) => mocks.api.emailRecover(...a), passkeyRegister: (...a) => mocks.api.passkeyRegister(...a),
}))
vi.mock('../lib/mobile.js', () => ({ MOBILE: false, nativePlatform: async () => null, isAndroid: async () => false }))
vi.mock('../components/Passkeys.jsx', () => ({ openDeviceLinkRedeem: vi.fn() }))
vi.mock('../lib/demo.js', () => ({ DEMO: false, REPO: 'https://example.invalid' }))
vi.mock('../sheets.jsx', () => ({ askAddDeviceData: vi.fn(), confirmSheet: vi.fn() }))

const { default: Login } = await import('./Login.jsx')
const { EmailAuthSheet, emailError } = await import('../components/EmailAuth.jsx')

const mounted = []
function mount(el) {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  mounted.push({ root, host })
  act(() => root.render(el))
  return host
}
const button = (host, text) => [...host.querySelectorAll('button')].find(b => b.textContent.trim() === text)
const click = async el => { await act(async () => { el.click() }) }
const type = async (input, value) => {
  await act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
const refusal = (code, extra = {}) => Object.assign(new Error(code), { data: { code, ...extra } })

beforeEach(() => {
  mocks.reset(); mocks.sheets.length = 0; mocks.config = { cloud: true }
  Object.values(mocks.api).forEach(f => f.mockReset())
  mocks.api.emailStart.mockResolvedValue({ ok: true, resendAfter: 60 })
})
afterEach(() => { vi.useRealTimers(); act(() => { mounted.splice(0).forEach(({ root, host }) => { root.unmount(); host.remove() }) }) })

async function toCode(sheet, mail = 'ana@example.com') {
  await type(sheet.querySelector('input[type="email"]'), mail)
  await click(button(sheet, 'Send code'))
}
async function confirm(sheet, answer) {
  mocks.api.emailVerify.mockResolvedValue(answer)
  await type(sheet.querySelector('input[name="code"]'), '123456')
  await click(button(sheet, 'Confirm'))
}

describe('sign-in screen on JFit Cloud', () => {
  it('opens the e-mail sheet to create a profile and to recover one', async () => {
    const page = mount(<Login />)
    await click(button(page, 'Create new profile'))
    await click(button(page, 'Lost access?'))
    expect(mocks.sheets.map(render => mount(render(() => {})).querySelector('h3').textContent)).toEqual(['Create your profile', 'Recover your account'])
  })

  it('stays as it was on a self-hosted server', async () => {
    mocks.config = {}
    const page = mount(<Login />)
    await click(button(page, 'Create new profile'))
    const sheet = mount(mocks.sheets[0](() => {}))
    expect(sheet.querySelector('input[type="email"]')).toBeNull()
    expect(sheet.querySelector('input').placeholder).toBe('Your name')
  })
})

describe('e-mail sheet', () => {
  it('refuses an address that is not one without asking the server', async () => {
    const sheet = mount(<EmailAuthSheet close={() => {}} />)
    await toCode(sheet, 'nope')
    expect(sheet.querySelector('[role="alert"]').textContent).toBe('That is not an e-mail address.')
    expect(mocks.api.emailStart).not.toHaveBeenCalled()
  })

  it('walks address, code, name and passkey', async () => {
    const close = vi.fn()
    mocks.api.passkeyRegister.mockResolvedValue({ id: 'u1', name: 'Ana' })
    const sheet = mount(<EmailAuthSheet close={close} />)
    await toCode(sheet)
    expect(mocks.api.emailStart).toHaveBeenCalledWith('ana@example.com', 'verify', 'en')
    await confirm(sheet, { ticket: 't1', account: false })
    expect(mocks.api.emailVerify).toHaveBeenCalledWith('ana@example.com', '123456')
    await type(sheet.querySelector('input[name="username"]'), 'Ana')
    await click(button(sheet, 'Create passkey'))
    expect(mocks.api.passkeyRegister).toHaveBeenCalledWith('Ana', '', 't1')
    expect(mocks.store.setUser).toHaveBeenCalledWith({ id: 'u1', name: 'Ana' })
    expect(mocks.store.pullState).toHaveBeenCalled()
    expect(close).toHaveBeenCalled()
  })

  it('offers a passkey for the profile an address already has', async () => {
    mocks.api.emailRecover.mockResolvedValue({ id: 'u1', name: 'Ana' })
    const sheet = mount(<EmailAuthSheet close={() => {}} recover />)
    await toCode(sheet)
    expect(mocks.api.emailStart).toHaveBeenCalledWith('ana@example.com', 'recover', 'en')
    await confirm(sheet, { ticket: 't2', account: true, name: 'Ana' })
    expect(sheet.textContent).toContain('This e-mail already has a profile: Ana.')
    await click(button(sheet, 'Create passkey'))
    expect(mocks.api.emailRecover).toHaveBeenCalledWith('t2')
    expect(mocks.store.adoptProfile).toHaveBeenCalled()
  })

  it('counts the seconds before another code can be sent', async () => {
    vi.useFakeTimers()
    const sheet = mount(<EmailAuthSheet close={() => {}} />)
    await toCode(sheet)
    expect(button(sheet, 'Send a new code in 60 s').disabled).toBe(true)
    for (let i = 0; i < 60; i++) await act(async () => { vi.advanceTimersByTime(1000) })
    expect(button(sheet, 'Send a new code').disabled).toBe(false)
    await click(button(sheet, 'Send a new code'))
    expect(mocks.api.emailStart).toHaveBeenCalledTimes(2)
  })

  it('says what went wrong, and starts over when the confirmation ran out', async () => {
    const sheet = mount(<EmailAuthSheet close={() => {}} />)
    await toCode(sheet)
    mocks.api.emailVerify.mockRejectedValue(refusal('code-invalid'))
    await type(sheet.querySelector('input[name="code"]'), '000000')
    await click(button(sheet, 'Confirm'))
    expect(sheet.querySelector('[role="alert"]').textContent).toBe('That code is not right.')
    await confirm(sheet, { ticket: 't', account: false })
    mocks.api.passkeyRegister.mockRejectedValue(refusal('email-unverified'))
    await type(sheet.querySelector('input[name="username"]'), 'Ana')
    await click(button(sheet, 'Create passkey'))
    expect(sheet.querySelector('input[type="email"]')).not.toBeNull()
    expect(sheet.querySelector('[role="alert"]').textContent).toBe('Your e-mail confirmation ran out. Start again.')
    expect(emailError(refusal('rate-limited', { retryAfter: 30 }))).toBe('Too many attempts. Try again in 30 s.')
  })
})
