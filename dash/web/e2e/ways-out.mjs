// The ways out of a page that its content policy says nothing of: a call to another browser (WebRTC), straight or over a
// server that passes it on (TURN), and the connection that Chrome makes ahead to an address the page goes to. Something
// listens on this computer for the first. It hears the app's own page, which may call, and nothing of a page inside the
// extension's, which has all of the browser at hand that the extension's page goes without. The other two would knock at
// the pass's proxy, which counts who does.
import { createSocket } from 'node:dgram'
import { networkInterfaces } from 'node:os'
import { until } from './asks.mjs'

export async function waysOut({ page, frame, step, fail }) {
  const here = Object.values(networkInterfaces())
    .flat()
    .find((one) => one.family === 'IPv4' && !one.internal)?.address
  if (!here) return step('this computer has no network: nothing could hear what gets out of a page')
  // One ear for each page: a caller that nobody answers calls again.
  const ears = await Promise.all(
    ['the app', 'the extension'].map(async () => {
      const ear = { calls: 0, socket: createSocket('udp4').on('message', () => ear.calls++) }
      await new Promise((done) => ear.socket.bind(0, here, done))
      return ear
    }),
  )
  const [app, extension] = ears
  const straight = ({ socket }) => ({ urls: `stun:${here}:${socket.address().port}` })
  const passedOn = { urls: 'turn:turn.example.com:3478?transport=tcp', username: 'a word', credential: 'x' }
  const call = async (iceServers) => {
    const caller = new RTCPeerConnection({ iceServers })
    caller.createDataChannel('x')
    await caller.setLocalDescription()
  }
  try {
    const since = Date.now()
    await page.evaluate(call, [straight(app)])
    if (!(await until(() => app.calls))) return step('this computer hears no call from the app’s own page either: what gets out of a page is not looked at')
    const took = Date.now() - since
    const inside = await frame.evaluateHandle(() => document.body.appendChild(Object.assign(document.createElement('iframe'), { srcdoc: '<p>A page inside</p>' })))
    const nested = await inside.asElement().contentFrame()
    await nested.waitForSelector('p')
    const has = await frame.evaluate(() => typeof RTCPeerConnection)
    await nested.evaluate(call, [straight(extension), passedOn])
    await nested.evaluate(() => void (location.href = 'https://a-word.example.com/')).catch(() => {})
    await page.waitForTimeout(Math.max(1500, 3 * took))
    await inside.evaluate((element) => element.remove())
    if (extension.calls || has !== 'undefined') fail(`a page of an extension calls another browser: ${extension.calls} calls heard, and in the page itself RTCPeerConnection is ${has}`)
    else step('no word gets out of a page of an extension by a call to another browser, not from a page inside it either')
  } finally {
    for (const { socket } of ears) socket.close()
  }
}
