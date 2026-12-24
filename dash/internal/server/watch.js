// What the app puts at the head of each page of an extension (watch.go). The app's page cannot see into the frame:
// neither that its page did not come, nor that a script or a stylesheet of it did not. So the page tells it.
;(() => {
  document.currentScript.remove()
  // A call to another browser reaches any address, and the page's policy cannot say otherwise in each browser (ext.go).
  delete window.RTCPeerConnection
  delete window.webkitRTCPeerConnection
  // The frame comes with the app's theme as its name (web/src/workbench/frame-bridge.ts). The page wears it from its first
  // picture on: its hello has it too, but is read only once all of its scripts ran. Then the name is the page's own again.
  try {
    const { mode, palette, tokens } = JSON.parse(name)
    if ((mode === 'dark' || mode === 'light') && tokens) {
      const { dataset, style } = document.documentElement
      for (const [token, value] of Object.entries(tokens)) style.setProperty(`--fd-${token}`, value)
      Object.assign(dataset, { theme: mode, palette })
      name = ''
    }
  } catch {
    // It has no name, or one of its own.
  }
  const tell = (forge, more) => parent.postMessage({ forge, ...more }, '*')
  // A script is lost with any script it imports. The browser may say which one the app does not have.
  const refused = () => performance.getEntriesByType('resource').find((one) => one.responseStatus >= 400 && /\.m?js$/.test(one.name))?.name
  const lost = ({ target }) => {
    if (target instanceof HTMLScriptElement && target.src) tell('lost', { file: refused() ?? target.src })
    if (target instanceof HTMLLinkElement && target.relList.contains('stylesheet')) tell('lost', { file: target.href, sheet: true })
  }
  addEventListener('error', lost, true)
  addEventListener('load', () => removeEventListener('error', lost, true))
  // The app asks now and then whether the page is still there (web/src/workbench/pulse.ts). That is no message for the page.
  addEventListener('message', (event) => {
    if (event.data?.forge !== 'there?') return
    event.stopImmediatePropagation()
    tell('there')
  })
  tell('here')
})()
