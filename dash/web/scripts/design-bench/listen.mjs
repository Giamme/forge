// listen.mjs LOG COMMAND…: stands between an AI and the tools, and writes down each call: which tool, how many characters went in and
// came back, and whether it failed. What is said between them goes through as it is.
import { spawn } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import { createInterface } from 'node:readline'

const [, , log, command, ...rest] = process.argv
const tools = spawn(command, rest, { stdio: ['pipe', 'pipe', 'inherit'] })
const asked = new Map()
const read = (line) => {
  try {
    return JSON.parse(line)
  } catch {
    return {}
  }
}
createInterface({ input: process.stdin }).on('line', (line) => {
  const { id, method, params } = read(line)
  if (method === 'tools/call') asked.set(id, { tool: params.name, went: JSON.stringify(params.arguments ?? {}).length })
  tools.stdin.write(`${line}\n`)
}).on('close', () => tools.stdin.end())
createInterface({ input: tools.stdout }).on('line', (line) => {
  const { id, result, error } = read(line)
  if (asked.has(id)) {
    const parts = result?.content ?? []
    appendFileSync(log, `${JSON.stringify({ ...asked.get(id), came: parts.reduce((sum, { text = '' }) => sum + text.length, 0), pictures: parts.filter(({ type }) => type === 'image').length, failed: !!(error || result?.isError) })}\n`)
    asked.delete(id)
  }
  process.stdout.write(`${line}\n`)
})
tools.on('exit', (code) => process.exit(code ?? 0))
