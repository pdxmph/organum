import { onUpdateReady, registerServiceWorker } from '@/sw-update'

function stubServiceWorker(controller: object | null) {
  const target = new EventTarget()
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: {
      controller,
      register: vi.fn().mockResolvedValue({}),
      addEventListener: target.addEventListener.bind(target),
      fire: () => target.dispatchEvent(new Event('controllerchange')),
    },
  })
  return navigator.serviceWorker as unknown as { fire: () => void; register: ReturnType<typeof vi.fn> }
}

function editable(): HTMLTextAreaElement {
  const el = document.createElement('textarea')
  document.body.append(el)
  return el
}

const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms)

function setVisibility(state: DocumentVisibilityState) {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state })
  document.dispatchEvent(new Event('visibilitychange'))
}

describe('registerServiceWorker', () => {
  let reload: ReturnType<typeof vi.fn>
  let flush: ReturnType<typeof vi.fn>

  beforeEach(() => {
    vi.useFakeTimers()
    vi.stubEnv('PROD', true)
    reload = vi.fn()
    flush = vi.fn().mockResolvedValue(undefined)
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllEnvs()
    Reflect.deleteProperty(document, 'visibilityState')
    document.body.innerHTML = ''
  })

  it('does not reload on the first install (no prior controller)', async () => {
    const sw = stubServiceWorker(null)
    registerServiceWorker(flush, reload)
    sw.fire()
    await tick(3000)
    expect(reload).not.toHaveBeenCalled()
  })

  it('reloads after a flush when an update takes control and nothing is focused', async () => {
    const sw = stubServiceWorker({})
    const ready = vi.fn()
    onUpdateReady(ready)
    registerServiceWorker(flush, reload)
    sw.fire()
    await tick()
    expect(ready).toHaveBeenCalledOnce()
    expect(flush).toHaveBeenCalled()
    expect(reload).toHaveBeenCalledOnce()
  })

  it('treats a change after the first install as an update', async () => {
    const sw = stubServiceWorker(null)
    registerServiceWorker(flush, reload)
    sw.fire() // first install
    sw.fire() // later update
    await tick()
    expect(reload).toHaveBeenCalledOnce()
  })

  it('waits while an editable is focused, then reloads once after blur with flush awaited', async () => {
    const sw = stubServiceWorker({})
    const a = editable()
    a.focus()
    registerServiceWorker(flush, reload)
    sw.fire()
    await tick(3000)
    expect(reload).not.toHaveBeenCalled()
    expect(flush).not.toHaveBeenCalled()
    a.blur()
    await tick()
    expect(flush).toHaveBeenCalledOnce()
    expect(reload).toHaveBeenCalledOnce()
    await tick(3000)
    expect(reload).toHaveBeenCalledOnce()
  })

  it('does not reload when focus moves between two editables', async () => {
    const sw = stubServiceWorker({})
    const a = editable()
    const b = editable()
    a.focus()
    registerServiceWorker(flush, reload)
    sw.fire()
    a.blur() // focusout fires while activeElement is body...
    b.focus() // ...and focus lands on the next row before the deferred check runs
    await tick(3000)
    expect(reload).not.toHaveBeenCalled()
  })

  it('does not reload if typing resumes while flush is in flight', async () => {
    const sw = stubServiceWorker({})
    const a = editable()
    let release!: () => void
    flush.mockImplementation(() => new Promise<void>((r) => (release = r)))
    registerServiceWorker(flush, reload)
    sw.fire()
    await tick()
    expect(flush).toHaveBeenCalledOnce()
    a.focus() // user starts typing during the flush
    release()
    await tick()
    expect(reload).not.toHaveBeenCalled()
    a.blur()
    flush.mockResolvedValue(undefined)
    await tick()
    expect(reload).toHaveBeenCalledOnce()
  })

  it('reloads when the page is hidden, even with a field focused, after the flush', async () => {
    const sw = stubServiceWorker({})
    const a = editable()
    a.focus()
    registerServiceWorker(flush, reload)
    sw.fire()
    await tick(3000)
    expect(reload).not.toHaveBeenCalled()
    setVisibility('hidden')
    await tick()
    expect(flush).toHaveBeenCalledOnce()
    expect(reload).toHaveBeenCalledOnce()
  })

  it('does not reload if the page is shown again with a field focused while the flush runs', async () => {
    const sw = stubServiceWorker({})
    const a = editable()
    a.focus()
    let release!: () => void
    flush.mockImplementation(() => new Promise<void>((r) => (release = r)))
    registerServiceWorker(flush, reload)
    sw.fire()
    setVisibility('hidden')
    await tick()
    setVisibility('visible')
    release()
    await tick()
    expect(reload).not.toHaveBeenCalled()
  })
})
