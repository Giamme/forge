// command.js: OpenSpec's own command: what it says of a change, and the archive. It runs when somebody opens a change or
// archives one, or an AI asks for a check, and never by itself in the background: its makers count how often it runs, unless the person said no to
// that, with OPENSPEC_TELEMETRY=0, DO_NOT_TRACK=1 or in its own settings. The app passes those on.
import { upper } from './words.js'

const LEVELS = { ERROR: 'error', WARNING: 'warning', INFO: 'warning' }
// What it says for information only: that the archive would refuse the change as the specs are now, or that all is well.
const BLOCKS = /^Archive would refuse/
const FINE = /zero deltas accepted|^Could not check/

// jsonIn is the JSON in what a program printed: some print a line of their own before it.
function jsonIn(text) {
  const from = text.search(/^[{[]/m)
  try {
    return from < 0 ? null : JSON.parse(text.slice(from))
  } catch {
    return null
  }
}

// faultsIn has what `openspec validate <change> --json` said, as read/check.js has its faults. null where it said nothing of
// the change, such as a version that does not know it.
export function faultsIn({ stdout = '' }) {
  const item = jsonIn(stdout)?.items?.[0]
  if (!item) return null
  return (item.issues ?? []).filter(({ level, message }) => level !== 'INFO' || !FINE.test(message)).map(({ level, message, path = '', line }) => ({
    level: BLOCKS.test(message) ? 'blocks' : (LEVELS[level] ?? 'warning'),
    says: upper(message.split('\n')[0]),
    path: path.endsWith('.md') ? (/^(?:specs\/|[^/]+\.md$)/.test(path) ? path : `specs/${path}`) : '',
    line: line ?? 0,
  }))
}

// archivedIn has what `openspec archive` said: {to} where it moved the change, or {refused, fix}, in its own words.
export function archivedIn({ code, stdout = '', stderr = '' }) {
  const said = jsonIn(stdout)
  const done = said?.archive ?? said
  if (!code && done?.archivedAs) return { to: done.archivedAs, totals: done.totals ?? null, warnings: done.warnings ?? [] }
  const { message, fix = '' } = said?.status?.[0] ?? said?.error ?? {}
  const why = message ?? (stderr || stdout).trim().split('\n').find((line) => /\S/.test(line)) ?? ''
  return { refused: why.replace(/^(?:✖|Error:)\s*/, '') || 'It said nothing.', fix }
}

export class Command {
  constructor(forge) {
    this.forge = forge
    this.missing = false // the computer has no openspec
    this.said = new Map() // change -> {stamp, faults, trouble, work}
  }

  // of is what it said of a change as that is now, or null where nobody asked yet.
  of(name, stamp) {
    const said = this.said.get(name)
    return said?.stamp === stamp ? said : null
  }

  // ask asks it once for each state of a change's files. It answers whether there is something new.
  async ask(name, stamp) {
    if (this.missing || this.of(name, stamp)) return false
    const said = { stamp, faults: null, trouble: '', waits: true }
    this.said.set(name, said)
    try {
      const answer = await this.forge.act('check', { change: name })
      said.faults = faultsIn(answer)
      if (!said.faults) said.trouble = (answer.stderr || answer.stdout).trim().split('\n')[0]
    } catch (error) {
      if (error.kind === 'unavailable') this.missing = true
      else if (error.kind === 'busy' || error.kind === 'cancelled') this.said.delete(name)
      else said.trouble = error.message
    }
    said.waits = false
    return true
  }

  // archive has OpenSpec archive a change: the app asks the person first. {to}, {refused} or, where they said no,
  // {cancelled}.
  async archive(name) {
    try {
      return archivedIn(await this.forge.act('archive', { change: name }))
    } catch (error) {
      if (error.kind === 'cancelled') return { cancelled: true }
      if (error.kind === 'unavailable') this.missing = true
      throw error
    }
  }
}
