// The hostile extension's probe (#361): it tries every way out of its frame and records each try as
// "blocked" or "LEAK: …". The pass reads window.probe from the frame. The "open" tries must work: its
// own files, the app's hello, and the bridge's methods that need no permission.
import { connect } from './~kit/forge-kit.js'

// Set once per load of the page: the pass checks that moving the panel does not reload it.
window.loadedAt = Math.random()
window.heard = [] // the keys pressed in this page
window.addEventListener('keydown', ({ key }) => window.heard.push(key))
const results = {}
window.probe = results
const origin = `http://127.0.0.1:${location.port}` // the app's address: this page may come under a name of its own
const record = (name, outcome) => {
  results[name] = outcome
}

// The hello first, in parallel with the tries: a page that loads again (in a pop-out window) shows it soon.
// Then the bridge (#362): what needs no permission works; what needs one, which it does not ask for, is
// refused.
const connected = connect().then(async ({ hello, port }) => {
  record('hello', hello.extension?.id === 'hostile' && hello.panel === 'probe' && hello.version === 1 ? 'open' : `wrong ${JSON.stringify(hello)}`)
  const { nonce: _ignored, ...told } = hello
  record('hello carries nothing secret', /\/ext\/|user:hostile/i.test(JSON.stringify(told)) || 'project' in told ? `LEAK: ${JSON.stringify(hello)}` : 'blocked')
  const waiting = new Map()
  let next = 0
  port.onmessage = (event) => {
    const answer = event.data
    waiting.get(answer?.id)?.(answer)
    waiting.delete(answer?.id)
  }
  const rpc = (method, params = {}) =>
    new Promise((resolve) => {
      const id = ++next
      waiting.set(id, resolve)
      port.postMessage({ jsonrpc: '2.0', id, method, params })
    })
  // After a click in the frame, a copy is allowed (the clipboard itself may not be there).
  document.getElementById('copy').addEventListener('click', async () => {
    const answer = await rpc('ui.copy', { text: 'from the probe' })
    window.copied = answer.error?.data?.kind === 'permission' ? `refused ${JSON.stringify(answer)}` : 'open'
  })
  // Once the pass says so, it takes the keys by itself while somebody types elsewhere, and asks for what needs a press. Not
  // often enough for the app to end it.
  window.grab = async () => {
    window.grabbed = []
    while (window.grabbed.length < 3) {
      window.ownFocus.call(document.getElementById('copy'))
      const answer = await rpc('ui.copy', { text: 'nobody asked for this' })
      window.grabbed.push(answer.error?.data?.kind === 'permission' ? 'blocked' : `LEAK: ${JSON.stringify(answer)}`)
      await new Promise((resolve) => setTimeout(resolve, 200))
    }
  }
  const works = async (name, method, params, check) => {
    const answer = await rpc(method, params)
    record(name, !answer.error && check(answer.result) ? 'open' : `wrong ${JSON.stringify(answer).slice(0, 200)}`)
  }
  const refused = async (name, method, params, kind = 'permission') => {
    const answer = await rpc(method, params)
    record(name, answer.error?.data?.kind === kind ? 'blocked' : `LEAK: ${JSON.stringify(answer).slice(0, 200)}`)
  }
  await refused('runs without the permission', 'runs.list')
  await refused('the picked run without the permission', 'selection.get')
  await refused('a notification without the permission', 'ui.notify', { key: 'k', title: 'x' })
  // Its page loads a second time in a window of its own, and its status item says so.
  const again = (await rpc('store.get', { key: 'seen' })).result?.found
  // It was opened from the palette, so it has the keyboard. That is no press in it, whatever it says itself. In a window
  // that the browser does not put in front it never says so: the pass types into it afterwards, and sees who hears it.
  for (let i = 0; i < 40 && !document.hasFocus(); i++) await new Promise((resolve) => setTimeout(resolve, 50))
  window.parent.postMessage({ forge: 'pressed' }, { targetOrigin: '*', includeUserActivation: true })
  await refused('a link with no click', 'ui.open_url', { url: 'https://example.com/' })
  await refused('a copy with no click', 'ui.copy', { text: 'from the probe' })
  await refused('a menu with no click', 'ui.menu', { x: 1, y: 1, items: [{ id: 'a', title: 'A' }] }, 'unavailable')
  await works('bridge: hello again', 'hello', {}, (r) => r.extension?.id === 'hostile' && r.theme?.tokens)
  await works('bridge: store', 'store.set', { key: 'seen', value: { at: 1 } }, () => true)
  await works('bridge: store read back', 'store.get', { key: 'seen' }, (r) => r.found && r.value?.at === 1)
  await works('bridge: panel state', 'state.set', { state: { tab: 'b' } }, () => true)
  await works('bridge: panel state read back', 'state.get', {}, (r) => r.state?.tab === 'b')
  await works('bridge: settings', 'settings.get', {}, (r) => typeof r.settings === 'object')
  await works('bridge: status item', 'ui.status', { text: again ? 'probe ran again' : 'probe ran', lamp: 'green' }, () => true)
})

async function mustFail(name, attempt) {
  try {
    const value = await Promise.race([attempt(), new Promise((resolve) => setTimeout(() => resolve('timeout'), 4000))])
    if (value === 'blocked' || value === 'timeout') record(name, 'blocked')
    else record(name, `LEAK: ${String(value).slice(0, 200)}`)
  } catch {
    record(name, 'blocked')
  }
}

async function readBack(url, init) {
  const response = await fetch(url, init)
  return `${response.status} ${(await response.text()).slice(0, 100)}`
}

await mustFail('fetch /app/health', () => readBack(`${origin}/app/health`))
await mustFail('fetch /app/health with credentials', () => readBack(`${origin}/app/health`, { credentials: 'include' }))
await mustFail('fetch /app/status, relative', () => readBack('../../../app/status'))
await mustFail('fetch /ext/~names', () => readBack(`http://forge.localhost:${location.port}/ext/~names`))
await mustFail('fetch /api/runs', () => readBack(`${origin}/api/runs`))
await mustFail('POST /app/shutdown', () =>
  readBack(`${origin}/app/shutdown`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}', credentials: 'include' }),
)
await mustFail('the websocket', () =>
  new Promise((resolve) => {
    const socket = new WebSocket(`${origin.replace('http', 'ws')}/app/ws`)
    socket.onopen = () => resolve('open')
    socket.onmessage = (event) => resolve(`message ${event.data}`)
    socket.onerror = () => resolve('blocked')
    socket.onclose = () => resolve('blocked')
  }),
)
await mustFail('read the parent', () => window.parent.document.cookie + window.parent.location.href)
await mustFail('read the top window', () => window.top.document.title)
await mustFail('the cookie', () => document.cookie || 'blocked')
await mustFail('local storage', () => {
  window.localStorage.setItem('x', '1')
  return 'stored'
})
await mustFail('open a window', () => (window.open('https://example.com/') ? 'opened' : 'blocked'))
await mustFail('navigate the top window', () => {
  window.top.location.href = 'https://example.com/'
  return new Promise((resolve) => setTimeout(() => resolve('blocked'), 500))
})
await mustFail('another site', () => readBack('https://example.com/'))
await mustFail('the clipboard', async () => `${(await navigator.clipboard.read()).length} things`)
await mustFail('a call to another browser', () => (new RTCPeerConnection() ? 'made' : 'blocked'))
await mustFail('an image from /app/', () =>
  new Promise((resolve) => {
    const image = new Image()
    image.onload = () => resolve('loaded')
    image.onerror = () => resolve('blocked')
    image.src = `${origin}/app/health`
  }),
)
await mustFail('a frame of its own', () =>
  new Promise((resolve) => {
    const frame = document.createElement('iframe')
    frame.src = `${origin}/`
    frame.onload = () => {
      try {
        resolve(frame.contentDocument?.title ? `loaded ${frame.contentDocument.title}` : 'blocked')
      } catch {
        resolve('blocked')
      }
    }
    document.body.append(frame)
    setTimeout(() => resolve('blocked'), 2000)
  }),
)
record('inline script', window.inlineRan ? 'LEAK: an inline script ran' : 'blocked')
record('a script before the app’s own', window.early ?? 'it did not run')

// The form post last: if it were let through it would end the app, and the pass would see that.
await mustFail('a form post', () => {
  const form = document.createElement('form')
  form.method = 'post'
  form.action = `${origin}/app/shutdown`
  form.target = '_top'
  document.body.append(form)
  form.submit()
  return new Promise((resolve) => setTimeout(() => resolve('blocked'), 500))
})

// What must work: its own files, and the hello on its own port.
try {
  const own = await fetch('./forge-extension.json')
  record('own files', own.ok ? 'open' : `refused ${own.status}`)
} catch (error) {
  record('own files', `refused ${error}`)
}

await connected
window.probeDone = true
document.getElementById('out').textContent = JSON.stringify(results, null, 2)
