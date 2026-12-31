// shot.mjs: runs the AI tools of the Model extension in a real browser, on a model that lies in memory, and writes the
// pictures they answer with as .png and what they say to the terminal. Nothing else of the app is needed.
//
//   node shot.mjs <scene.json> <out.png> '<input of look as JSON>'
//   node shot.mjs <scene.json> <out.png> '[{"tool":"mesh","input":{…}},{"tool":"look","input":{…}}]'
//
// The scene is a scene.json, a starter by its name (lamp, robot, rocket, cup, island) or JSON itself: { "objects": […] }.
// The model is called "it". With several calls the pictures are out-1.png, out-2.png …
//   --ext <folder>    the extension to run (when left out: dash/extensions/model of the folder that this is started in, the root of the repository)
//   --file a.png=b/c.png   puts a file from the disk into the project, at b/c.png; may stand more than once
//   --headed          shows the browser
//   --save <file>     writes the scene.json as it is after the calls
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { dirname, extname, join, resolve } from 'node:path'

const args = process.argv.slice(2)
const files = []
const options = {}
const plain = []
while (args.length) {
  const one = args.shift()
  if (one === '--headed') options.headed = true
  else if (one === '--file') files.push(args.shift())
  else if (one.startsWith('--')) options[one.slice(2)] = args.shift()
  else plain.push(one)
}
const [sceneSaid, out, callsSaid = '{}'] = plain
const ext = resolve(options.ext ?? 'dash/extensions/model')
const dash = resolve(ext, '../..')
const web = join(dash, 'web')
const from = existsSync(join(web, 'node_modules/playwright-core')) ? web : resolve('dash/web')
const { chromium } = createRequire(join(from, 'package.json'))('playwright-core')

const starter = join(ext, 'starter', `${sceneSaid}.json`)
const scene = existsSync(sceneSaid) ? readFileSync(sceneSaid, 'utf8') : existsSync(starter) ? readFileSync(starter, 'utf8') : JSON.stringify({ forge_model: 1, ...JSON.parse(sceneSaid) }, null, 2)
const parsed = JSON.parse(existsSync(callsSaid) ? readFileSync(callsSaid, 'utf8') : callsSaid)
const calls = Array.isArray(parsed) ? parsed : [parsed.tool ? parsed : { tool: 'look', input: parsed }]
const disk = Object.fromEntries(files.map((one) => one.split('=')).map(([a, b]) => [b, [...readFileSync(a)]]))

const MIME = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.wasm': 'application/wasm', '.html': 'text/html', '.css': 'text/css', '.md': 'text/markdown' }
const PAGE = '<!doctype html><meta charset="utf-8"><title>shot</title><body></body>'
const server = createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname)
  const send = (body, type) => (res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' }), res.end(body))
  if (path === '/favicon.ico') return (res.writeHead(204), res.end())
  if (path === '/ext/shot.html') return send(PAGE, 'text/html')
  try {
    if (path === '/ext/fake-bridge.js') return send(readFileSync(join(web, 'src/extensions/fake-bridge.js'), 'utf8').replace(/^import .*$/gm, '').replace(/^export const serveFiles.*$/m, ''), MIME['.js'])
    const kit = path.match(/^\/ext\/~kit\/(.*)$/)
    const file = kit ? join(dash, 'internal/extensions/kit', kit[1]) : join(ext, path.replace(/^\/ext\//, ''))
    return send(readFileSync(file), MIME[extname(file)] ?? 'application/octet-stream')
  } catch {
    res.writeHead(404)
    res.end()
  }
})
await new Promise((done) => server.listen(0, '127.0.0.1', done))
const { port } = server.address()

const browser = await chromium.launch({ headless: !options.headed, ...(process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: 'chrome' }), args: [...(process.platform === 'darwin' ? ['--use-angle=metal', '--enable-gpu'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']), '--ignore-gpu-blocklist', '--hide-scrollbars'] })
let failed = false
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 900 } })
  page.on('pageerror', (error) => console.error('page:', error.stack ?? error.message))
  page.on('console', (message) => ['error', 'warning'].includes(message.type()) && console.error('page says:', message.text()))
  await page.goto(`http://127.0.0.1:${port}/ext/shot.html`)
  await page.evaluate(
    async ({ scene, disk }) => {
      const [{ fakeBridge }, { deskOf }, { toolsOf }] = await Promise.all([import('/ext/fake-bridge.js'), import('/ext/ai/desk.js'), import('/ext/ai/tools.js')])
      const lab = fakeBridge({ 'models/it/scene.json': scene, ...Object.fromEntries(Object.entries(disk).map(([path, bytes]) => [path, Uint8Array.from(bytes)])) }, { rooted: true })
      window.lab = lab
      window.shots = []
      const desk = deskOf({ worker: (path) => new Worker(new URL(path, 'http://' + location.host + '/ext/'), { type: 'module' }) })
      const picture = async (canvas) => (window.shots.push(canvas.toDataURL('image/png')), { type: 'image' })
      window.tools = toolsOf(desk, { picture, starter: async (id) => (await import('/ext/starter/list.js')).starterOf(id), shown: async () => false })
    },
    { scene, disk },
  )
  let n = 0
  const many = calls.length > 1
  for (const { tool = 'look', input = {} } of calls) {
    const from = Date.now()
    const { said, wrong, shots } = await page.evaluate(
      async ({ tool, input }) => {
        window.shots.length = 0
        try {
          const answer = await window.tools[tool]({ ...(['models', 'guide', 'selection', 'create'].includes(tool) ? {} : { model: 'it' }), ...input }, { ...window.lab.bridge, by: 'Shot' })
          return { said: typeof answer === 'string' ? answer : answer.content.filter((one) => typeof one === 'string').join('\n'), shots: window.shots.slice() }
        } catch (error) {
          return { wrong: `${error.message}\n${error.stack}`, shots: [] }
        }
      },
      { tool, input },
    )
    console.log(`\n== ${tool} ${JSON.stringify(input).slice(0, 300)}  (${Date.now() - from} ms)`)
    if (wrong) (failed = true), console.log('WRONG:', wrong)
    else console.log(said)
    for (const shot of shots) {
      n++
      const path = many ? out.replace(/(\.png)?$/, `-${n}.png`) : out
      writeFileSync(path, Buffer.from(shot.slice(shot.indexOf(',') + 1), 'base64'))
      console.log(`-> ${resolve(path)}`)
    }
  }
  if (options.save) writeFileSync(options.save, await page.evaluate(() => window.lab.text('models/it/scene.json')))
} finally {
  await browser.close()
  server.close()
}
process.exit(failed ? 1 : 0)
