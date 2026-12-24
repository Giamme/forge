// appLog is what the app itself wrote last, or why it broke, and whether it still runs: told by a pass that failed. An app
// that was gone in the middle of one left only pictures of a page without it.
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

export function appLog(bin, env, lines = 40) {
  const { stdout, stderr } = spawnSync(bin, ['status'], { env, encoding: 'utf8', timeout: 30_000 })
  let log
  try {
    const all = readFileSync(join(env.XDG_STATE_HOME, 'forge', 'dash', 'server.log'), 'utf8').trimEnd().split(/\r?\n/)
    const broke = all.findIndex((line) => /^(panic|fatal error|SIG[A-Z]+): /.test(line)) // what follows is long, and says less
    log = all.slice(broke < 0 ? -lines : broke).slice(0, lines).join('\n')
  } catch (error) {
    log = `none: ${error.message}`
  }
  return `The app then: ${`${stdout}${stderr}`.trim()}\nWhat it wrote last:\n${log}`
}
