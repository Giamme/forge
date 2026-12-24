// gh.js: the extension's actions, each one command of gh or git that forge-extension.json writes out. Reads
// go in an order that suits the person, and what went wrong is said in words with what helps.

// The app runs four reads of an extension at once, in all of its pages; one stays free for the others.
const AT_ONCE = 3
const BUSY_MS = 250
const TRIES = 40
const LONG = 10 * 60_000 // ms after which an answer that is kept goes

const WORDS = {
  missing: ['gh is not installed', 'This page reads GitHub through the program gh. Install it, sign in once, and the repository shows here.'],
  'signed-out': ['gh is not signed in', 'Sign in once in a terminal. gh keeps the token: the app never sees it.'],
  'no-git': ['This folder is not a git repository', 'GitHub shows here once the project is a repository with a copy on GitHub.'],
  'no-repo': ['This project is not on GitHub', 'No remote of this repository leads to GitHub. gh can make one from the project’s folder.'],
  hidden: ['GitHub does not show this repository', 'It was renamed or deleted, or the account that gh is signed in with may not see it.'],
  sso: ['The organization wants to know who you are', 'It lets gh in once you have signed in there through its own page.'],
  offline: ['GitHub cannot be reached', 'This computer seems to be offline, or GitHub is down.'],
  slow: ['GitHub did not answer in time', 'It is busy, or the network here is slow.'],
  limit: ['GitHub asks for a pause', 'gh has used up what GitHub allows in an hour. It works again within the hour.'],
  old: ['This gh is too old for that', 'Update gh, then try again.'],
}

const LARGE = 'GitHub’s answer is larger than the app takes'

// Trouble is why something could not be read or done. kind is one of WORDS, or:
//   gone (GitHub knows no such thing, or does not show it to this person), denied (they may not), large (more
//   than the app takes), unpicked (no project), folder (the project's folder is gone), other.
// less says that an answer to a smaller question may come, link is a page of GitHub's that mends it.
export class Trouble extends Error {
  constructor(kind, detail = '', { less = kind === 'large', link = null } = {}) {
    super(WORDS[kind] ? WORDS[kind][0] : detail)
    this.kind = kind
    this.detail = detail
    this.help = WORDS[kind]?.[1] ?? ''
    Object.assign(this, { less, link })
  }
  // whole: nothing of the repository can be read while this lasts.
  get whole() {
    return (this.kind in WORDS && this.kind !== 'old') || this.kind === 'unpicked' || this.kind === 'folder'
  }
  // told is it for a notice: {title, description}. title is what did not work, where the trouble has no name of its own.
  told(title) {
    if (this.kind === 'old') return { title: this.message, description: `${this.help} It said: ${this.detail}` }
    return { title: this.whole ? this.message : title, description: this.whole ? this.help : this.detail }
  }
}

const SAYS = [
  ['no-git', /not a git repository/i],
  ['no-repo', /no git remotes found|none of the git remotes/i],
  ['signed-out', /gh auth login|HTTP 401|Bad credentials|not logged in/i],
  ['slow', /HTTP 50[24]|respond to your request in time|result of a timeout/i],
  ['offline', /error connecting to|dial tcp|no such host|could not resolve host|network is unreachable|connection (refused|reset)|i\/o timeout|TLS handshake|HTTP 503/i],
  ['limit', /rate limit|submitted too quickly/i],
  ['sso', /SAML/],
  ['old', /unknown (command|flag|shorthand flag|JSON field)/i],
  ['hidden', /could not resolve to a repository/i],
  ['gone', /could not resolve to|HTTP 4(?:04|10)|not found/i],
  ['denied', /HTTP 403|not accessible|must have|permission|does not have/i],
]
const LINK = /Authorize in your web browser: (https:\/\/\S+)/

// said is what gh wrote about a failure, without its own noise.
export function said(text) {
  const lines = (text ?? '').split('\n').map((line) => line.replace(/^(gh|error|fatal|GraphQL):\s*/i, '').trim())
  return (lines.find((line) => line && !/^(Usage:|X |✓ )/.test(line)) ?? lines.find(Boolean) ?? '').replace(/^[X✓] /, '').slice(0, 300)
}

// reasonsIn are why GitHub refused something, where it gives them beside its answer: gh writes only what that is called,
// such as "Unprocessable Entity (HTTP 422)".
function reasonsIn(stdout) {
  try {
    const { errors } = JSON.parse(stdout)
    return [errors ?? []].flat().map((one) => one.message ?? (one.code ? `${one.field ?? one.resource} ${one.code.replaceAll('_', ' ')}` : String(one)))
  } catch {
    return []
  }
}

export function troubleOf({ code, stderr = '', stdout = '' }) {
  const text = stderr || stdout
  const kind = code === 4 ? 'signed-out' : (SAYS.find(([, pattern]) => pattern.test(text))?.[0] ?? 'other')
  const why = stderr ? reasonsIn(stdout).filter((one) => !stderr.includes(one)).join(', ') : ''
  const detail = why ? `${why.slice(0, 300)}${/ \(HTTP \d+\)/.exec(stderr)?.[0] ?? ''}` : said(text)
  return new Trouble(kind, detail || `the command ended with ${code}`, { less: kind === 'slow', link: LINK.exec(text)?.[1] })
}

// nowhere is why there is nothing to ask gh about: no project is picked, or its folder is gone. Null when there is.
export const nowhere = (project) => (!project ? new Trouble('unpicked') : project.missing ? new Trouble('folder', project.root) : null)

// restOf is how long (ms) a page leaves GitHub alone by itself once nothing of it could be read. A press asks at once.
export const restOf = (trouble) => (!trouble ? 0 : trouble.kind === 'limit' ? 5 * 60_000 : 60_000)

// troubleIn turns an error of the bridge into a Trouble.
export function troubleIn(error) {
  if (error instanceof Trouble) return error
  const text = error.message ?? String(error)
  if (error.kind === 'too_large') return new Trouble('large', LARGE)
  if (/not installed/.test(text)) return new Trouble('missing', text)
  if (/none is picked/.test(text)) return new Trouble('unpicked', 'No project is picked')
  if (/folder|no such file/.test(text) && error.kind === 'unavailable') return new Trouble('folder', text)
  return new Trouble(error.kind === 'timeout' ? 'slow' : 'other', text)
}

export class Gh {
  // on is what runs an action: forge, or the call of a tool, which stays with its own project.
  constructor(on) {
    this.on = on
    this.waiting = []
    this.running = 0
    this.kept = new Map() // key -> {at, value}
    this.under = new Map() // key -> the read under way
  }

  // read answers what an action says, as JSON unless raw. Soon goes before what waits already, the last one that was asked
  // for first, and soon: 2 before all of these. An answer not older than age (ms) is given again, and two who ask the
  // same at once share it.
  read(action, fields = {}, { raw = false, soon = false, age = 0 } = {}) {
    const key = JSON.stringify([action, fields])
    const kept = this.kept.get(key)
    if (kept && Date.now() - kept.at < age) return Promise.resolve(kept.value)
    const under = this.under.get(key)
    if (under) return under
    const answer = new Promise((resolve, reject) => {
      const one = { action, fields, resolve, reject, soon: Number(soon) }
      const at = soon ? this.waiting.findIndex((other) => other.soon <= one.soon) : -1
      this.waiting.splice(at < 0 ? this.waiting.length : at, 0, one)
      this.next()
    })
      .then((result) => (raw ? textOf(result) : dataOf(result)))
      .then((value) => {
        if (age && this.under.get(key) === answer) this.keep(key, value)
        return value
      })
      .finally(() => this.under.get(key) === answer && this.under.delete(key))
    this.under.set(key, answer)
    return answer
  }

  keep(key, value) {
    for (const [old, { at }] of this.kept) if (Date.now() - at > LONG) this.kept.delete(old)
    this.kept.set(key, { at: Date.now(), value })
  }

  // forget has everything asked anew: what is kept goes, and what is still being read is for those who asked for it.
  // It was asked before whatever changed.
  forget() {
    this.kept.clear()
    this.under.clear()
  }

  async next() {
    if (this.running >= AT_ONCE || !this.waiting.length) return
    const { action, fields, resolve, reject } = this.waiting.shift()
    this.running++
    try {
      resolve(await this.run(action, fields))
    } catch (error) {
      reject(troubleIn(error))
    } finally {
      this.running--
      this.next()
    }
  }

  // run waits its turn while other pages of the extension have the app's places.
  async run(action, fields) {
    for (let i = 0; ; i++) {
      try {
        return await this.on.act(action, fields)
      } catch (error) {
        if (error.kind !== 'busy' || i >= TRIES) throw error
        await new Promise((resolve) => setTimeout(resolve, BUSY_MS))
      }
    }
  }

  // change runs an action that changes something: the app shows its line and asks first. The answer is what
  // it wrote, or null when the person said no. All that was read is read again after it.
  async change(action, fields) {
    let result
    try {
      result = await this.on.act(action, fields)
    } catch (error) {
      if (error.kind === 'cancelled') return null
      this.forget() // it may have happened, and only the answer is missing
      throw troubleIn(error)
    }
    this.forget()
    if (result.code !== 0) throw troubleOf(result)
    return result.stdout.trim()
  }
}

// textOf is an answer in words, and whether its end is missing: past what the app takes of one answer it stops the
// program, which ends that with a failure of its own.
function textOf({ code, stdout, stderr, truncated = false }) {
  if (code !== 0 && !truncated) throw troubleOf({ code, stdout, stderr })
  return { text: stdout, cut: truncated }
}

function dataOf(result) {
  if (result.truncated) throw new Trouble('large', LARGE)
  let data = null
  try {
    data = JSON.parse(result.stdout)
  } catch {
    if (result.code === 0) throw new Trouble('other', 'gh’s answer could not be read')
  }
  // An answer to a GraphQL question may lack a part the person may not see, and hold all the rest.
  const part = data?.data && ['repository', 'search', 'asked'].some((name) => data.data[name]) ? data.data : null
  if (result.code !== 0 && !part) throw troubleOf(result)
  return part ?? data
}
