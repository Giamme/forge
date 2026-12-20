// forge-kit.js: the dashboard app's kit for an extension's pages, served to every frame at ./~kit/.
//
//   import { connect } from './~kit/forge-kit.js'   (from a page at the extension's root)
//   const { hello, port } = await connect()
//
// The app sends the page one MessagePort with its hello when the page has loaded; everything after
// goes over that port. A page that loads the kit late asks for the hello again. This first part only
// connects; the bridge's calls (forge.runs.list, forge.act, forge.store …) build on it.
let connected

export function connect() {
  connected ??= new Promise((resolve) => {
    // One name for this page's request: the app answers it once, however often it is asked.
    const nonce = Math.random().toString(36).slice(2) + Date.now().toString(36)
    let asking
    function receive(event) {
      // From the app's page: the frame's parent, or the window that opened it (a panel moved to a window
      // of its own is still served by the app's main page).
      const from = event.source
      if ((from !== window.parent && from !== window.parent.opener) || !event.ports || event.ports.length !== 1) return
      const data = event.data
      if (!data || data.jsonrpc !== '2.0' || data.method !== 'hello' || data.params?.nonce !== nonce) return
      window.removeEventListener('message', receive)
      clearInterval(asking)
      resolve({ hello: data.params, port: event.ports[0] })
    }
    window.addEventListener('message', receive)
    // Asked until answered: the app may not be listening yet where the frame now is (a panel that just
    // moved to its own window).
    const ask = () => window.parent.postMessage({ forge: 'ready', nonce }, '*')
    ask()
    let tries = 0
    asking = setInterval(() => {
      if (++tries > 150) clearInterval(asking)
      else ask()
    }, 200)
  })
  return connected
}
