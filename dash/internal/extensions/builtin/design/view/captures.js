// captures.js: the screens of an app that runs, as `forge screens capture` takes them for Design: asked for, watched as they
// come, and read out of design/captures. What goes wrong is said in words of a person, with what to do about it.
import { CAPTURES, readAbout } from '../doc/capture.js'
import { writesWebp } from './webp.js'

const PICTURE = { most: 1600, tall: 12_000 } // px of a picture that is kept
const WEBP = { type: 'image/webp', quality: 0.75, ending: '.webp' }
const JPEG = { type: 'image/jpeg', quality: 0.8, ending: '.jpg' } // where the browser writes no WebP
const LOOKS = 1200 // ms between two looks at how far it is

const placeOf = (name, path = '') => ({ folder: CAPTURES, path: path ? `${name}/${path}` : name })
const orNone = (error) => {
  if (error.kind === 'unavailable') return null
  throw error
}

// captureAt is one of them: read(path) answers a text of it, null for none, bytes(path) those of a file, href(path) where the
// page loads one from, and picture(path) the picture of a screen, small enough to be kept beside the board.
export async function captureAt(bridge, name) {
  const { entries } = await bridge.files.list({ ...placeOf(name), deep: true }).catch((error) => orNone(error) ?? { entries: [] })
  const hrefs = new Map(entries.filter(({ dir }) => !dir).map(({ path, href }) => [path.slice(name.length + 1), href]))
  const read = async (path) => (await bridge.files.read(placeOf(name, path)).catch(orNone))?.text ?? null
  const bytes = async (path) => {
    const answer = hrefs.has(path) ? await fetch(hrefs.get(path)) : null
    return answer?.ok ? new Uint8Array(await answer.arrayBuffer()) : null
  }
  const kind = writesWebp() ? WEBP : JPEG
  return { name, read, bytes, href: (path) => hrefs.get(path) ?? null, picture: async (path) => small(await bytes(path), kind), ending: kind.ending }
}

async function small(data, { type, quality }) {
  if (!data) return null
  const drawn = await createImageBitmap(new Blob([data]))
  const scale = Math.min(1, PICTURE.most / drawn.width, PICTURE.tall / drawn.height)
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(drawn.width * scale)), height: Math.max(1, Math.round(drawn.height * scale)) })
  canvas.getContext('2d').drawImage(drawn, 0, 0, canvas.width, canvas.height)
  drawn.close()
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, type, quality))
  return new Uint8Array(await blob.arrayBuffer())
}

// capturesOf lists those that the project has, the newest first: {name, about}.
export async function capturesOf(bridge) {
  const { entries } = await bridge.files.list({ folder: CAPTURES }).catch((error) => orNone(error) ?? { entries: [] })
  const all = await Promise.all(
    entries.filter(({ dir }) => dir).map(async ({ path: name }) => {
      try {
        const about = await readAbout(async (path) => (await bridge.files.read(placeOf(name, path)).catch(orNone))?.text ?? null)
        return about.screens.length ? { name, about } : null
      } catch {
        return null // one that is only just begun, or of another version
      }
    }),
  )
  return all.filter(Boolean).sort((a, b) => (a.about.at < b.about.at ? 1 : -1))
}

// dropCapture puts what one holds into the app's trash. The folder itself stays, with nothing but the .gitignore that forge writes
// there: an extension does not touch such a file. Where it cannot be it says so: what an app showed is not to stay unseen.
export async function dropCapture(bridge, name) {
  try {
    const { entries } = await bridge.files.list(placeOf(name))
    for (const { path } of entries) if (!path.split('/').at(-1).startsWith('.')) await bridge.files.remove({ folder: CAPTURES, path })
  } catch (error) {
    if (error.kind === 'unavailable') return
    await bridge.ui.toast({ title: `What was taken of the app is still in ${CAPTURES}/${name}`, description: `It could not be deleted: ${error.message}`, lamp: 'amber' }).catch(() => {})
  }
}

// ---- taking them

// Trouble is what went wrong, with words for it: title, message, and what a press could do about it (does): 'start' the app,
// 'sign-in' in a window, 'again', or null.
export class Trouble extends Error {
  constructor(title, message, does = 'again') {
    super(message)
    Object.assign(this, { title, does })
  }
}

const sentence = (text) => {
  const said = text.trim().replace(/^forge screens capture:\s*/, '')
  return `${said.charAt(0).toUpperCase()}${said.slice(1)}${/[.!?]$/.test(said) ? '' : '.'}`
}

// troubleOf says why nothing came: of an answer of the command, {told, stderr, code}, or of an error of the app. start is what the
// command was told of that: start for a copy of the project, here for the project itself.
export function troubleOf({ told = null, stderr = '', code = 0 }, url = '', start = 'json') {
  const reason = told?.reason ?? ''
  const all = `${reason}\n${stderr}`
  if (/invalid choice|unrecognized arguments|unknown command|usage: forge screens(?! capture)/i.test(stderr) && !told) {
    return new Trouble('This forge is older than Design', 'Its command line cannot take the screens of an app yet. Bring it up to date with “forge update”, then try again.')
  }
  if (code === 127 || /command not found|no such file or directory.*forge|executable file not found/i.test(all)) {
    return new Trouble('forge is not to be found', 'The app starts the command “forge” for this, and it is not among the programs that it sees. Install it with “npm install -g @giamme/forge”, and start the app again.')
  }
  if (/sign(ed)? in|log ?in/i.test(reason)) return new Trouble('The app asks to sign in', 'A window can open for you to sign in. It is a browser of this project’s own: who you are there stays on this computer.', 'sign-in')
  if (/no Chrome, Chromium|FORGE_BROWSER/.test(reason)) return new Trouble('There is no browser for it', `${sentence(reason)} forge opens the pages of your app in one of these: install one, or name yours in FORGE_BROWSER.`)
  if (/still open/.test(reason)) return new Trouble('The window of the last time is still open', 'Close the browser window that forge opened, then try again.')
  if (/say where the app runs|--start/.test(reason)) return new Trouble('forge does not know how to start it', 'package.json names no command for it. Start the app yourself, and give its address.')
  if (start === 'start' && told) {
    return new Trouble('It did not start in a copy of the project', `${sentence(reason)} A copy has nothing that git ignores, such as .env.local. In the project’s own folder all of that is there.`, 'here')
  }
  if (start === 'here' && told) return new Trouble('It did not start', `${sentence(reason)} Start the app yourself, and give its address.`)
  if (/did not load|did not answer|does not answer|refused|could not (be reached|connect)|ERR_/i.test(reason)) {
    return new Trouble(`Nothing answers at ${url.replace(/^https?:\/\//, '') || 'that address'}`, `${sentence(reason)} Start your app and try again, or have forge start it.`, 'start')
  }
  return new Trouble('The screens did not come', sentence(reason || stderr.split('\n').filter(Boolean).at(-1) || 'The command ended without a word'))
}

const KINDS = {
  permission: ['Design may not do this yet', 'It needs to run the command “forge” in this project. Allow it under Settings, Extensions, Design.', null],
  timeout: ['It took too long', 'The app stopped waiting after ten minutes. Name fewer screens, and bring in the others after them.', 'again'],
  busy: ['The app is busy with another command', 'Wait for it to end, then try again.', 'again'],
}

// take asks for the screens, which the app asks the person about first. tell(about) is told once the command has begun, with
// null, and each time that another one is there, as capture.json has it by then. It answers what the command says in the end, null
// where the person said no.
export async function take(bridge, fields, tell = () => {}) {
  const { name, url } = fields
  let isOver = false
  let n = -1
  const now = async () => {
    const said = await bridge.files.read(placeOf(name, 'capture.json')).catch(orNone)
    if (said) return readAbout(async () => said.text)
    const { entries } = await bridge.files.list(placeOf(name))
    return entries.length ? null : undefined
  }
  const look = async () => {
    while (!isOver) {
      await new Promise((done) => setTimeout(done, LOOKS))
      try {
        const about = await now()
        const sum = about?.screens.reduce((all, { views }) => all + views.length, 0) ?? 0
        if (!isOver && about !== undefined && sum !== n) {
          n = sum
          tell(about)
        }
      } catch {
        // Not a one is there yet, or the file is being written.
      }
    }
  }
  look()
  try {
    const { stdout, stderr = '', code = 0 } = await bridge.act('capture', fields)
    const told = lastOf(stdout)
    if (code !== 0 || (told && told.status !== 'ok')) throw troubleOf({ told, stderr, code }, url, fields.start)
    return told ?? { status: 'ok', problems: [] }
  } catch (error) {
    if (error.kind === 'cancelled') return null
    if (error.kind === 'unavailable' && !(error instanceof Trouble)) throw troubleOf({ stderr: error.message, code: /forge|not found|no such/i.test(error.message) ? 127 : 1 }, url)
    if (KINDS[error.kind]) throw new Trouble(...KINDS[error.kind])
    throw error
  } finally {
    isOver = true
  }
}

// lastOf is the last line of what the command says that is JSON.
function lastOf(stdout = '') {
  for (const line of stdout.trim().split('\n').reverse()) {
    try {
      const told = JSON.parse(line)
      if (told && typeof told === 'object' && 'status' in told) return told
    } catch {
      // a line of something else
    }
  }
  return null
}

// STARTS are the two ways to start the app for somebody. A copy leaves the project alone; its own folder has what git ignores.
export const STARTS = [
  { value: 'copy', title: 'A copy of the project' },
  { value: 'here', title: 'The project itself' },
]
export const startsIn = (starts) => (starts === 'here' ? 'forge starts it in the project’s own folder, which has its .env.local, and ends it again.' : 'forge starts it in a copy of the project, by the command in package.json, and ends it again.')

// fieldsOf are the fields of the action, of what a person chose: {name, url, routes, widths, schemes, keeps, starts, look}. starts
// is copy or here (STARTS), false for an app that runs.
export const fieldsOf = ({ name, url, routes = [], widths, schemes, keeps = false, starts = false, look = null }) => ({
  name,
  url,
  routes: routes.join(','),
  widths: widths.join(','),
  schemes: schemes.join(','),
  data: keeps ? 'keep-data' : 'json',
  start: starts === 'here' ? 'here' : starts ? 'start' : 'json',
  look: look ?? 'json',
})

// addressIn reads an address as a person types one: localhost:3000 will do.
export function addressIn(text) {
  const said = text.trim()
  if (!said) return null
  try {
    const url = new URL(/^https?:\/\//i.test(said) ? said : /^:?\d{2,5}(\/|$)/.test(said) ? `http://localhost:${said.replace(/^:/, '')}` : `http://${said}`)
    return /[\s'"<>\\]/.test(url.href) ? null : url.href.replace(/\/$/, '')
  } catch {
    return null
  }
}
