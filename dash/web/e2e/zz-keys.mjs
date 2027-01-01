// A try: what Safari says of a key that is pressed as on a Mac's own keyboard (System Events presses it), not by its driver.
import { spawnSync } from 'node:child_process'
import { createServer } from 'node:http'

const PAGE = `<!doctype html><meta charset="utf-8"><title>keys</title><body tabindex="0"><p>The system SHALL accept a code up to the end of its last day.</p><script>
const tell = (...what) => fetch('/heard', { method: 'POST', body: what.join(' ') })
addEventListener('keydown', (e) => tell('keydown', JSON.stringify(e.key), e.code, e.keyCode, e.shiftKey ? 'shift' : '', e.altKey ? 'option' : '', e.metaKey ? 'cmd' : ''))
addEventListener('focus', () => tell('focus'))
addEventListener('blur', () => tell('blur'))
tell('loaded', navigator.userAgent, document.hasFocus())
</script>`
const heard = []
const server = createServer((ask, answer) => {
  if (ask.method !== 'POST') return answer.setHeader('content-type', 'text/html').end(PAGE)
  let body = ''
  ask.on('data', (part) => (body += part)).on('end', () => {
    heard.push(body)
    console.log(`  heard: ${body}`)
    answer.end()
  })
})
await new Promise((done) => server.listen(0, '127.0.0.1', done))
const wait = (ms) => new Promise((done) => setTimeout(done, ms))
const script = (...lines) => {
  const { status, stdout, stderr } = spawnSync('osascript', lines.flatMap((line) => ['-e', line]), { encoding: 'utf8', timeout: 20_000 })
  console.log(`osascript ${lines.at(-1)}: ${status} ${stdout.trim()} ${stderr.trim()}`)
}
spawnSync('open', ['-a', 'Safari', `http://127.0.0.1:${server.address().port}/`])
for (let i = 0; i < 60 && !heard.length; i++) await wait(500)
await wait(2000)
script('tell application "Safari" to activate')
await wait(2000)
script('tell application "System Events" to get name of first process whose frontmost is true')
for (const press of ['key code 124', 'key code 124 using {shift down}', 'key code 125 using {shift down}', 'key code 123 using {shift down}', 'keystroke "m"', 'key code 33', 'key code 33 using {option down}']) {
  script(`tell application "System Events" to ${press}`)
  await wait(700)
}
script('tell application "Safari" to quit')
console.log(heard.some((one) => one.startsWith('keydown')) ? 'keys came' : 'no key came')
server.close()
server.closeAllConnections()
