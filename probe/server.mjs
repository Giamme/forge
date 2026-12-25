// a tools server on its standard input and output: one tool, which reads a file beside this one
import { createInterface } from 'node:readline'
import { readFileSync } from 'node:fs'
const say = (o) => process.stdout.write(JSON.stringify(o) + '\n')
createInterface({ input: process.stdin }).on('line', (line) => {
  const { id, method, params } = JSON.parse(line)
  if (method === 'initialize') say({ jsonrpc: '2.0', id, result: { protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'forge', version: '1' } } })
  else if (method === 'tools/list') say({ jsonrpc: '2.0', id, result: { tools: [{ name: 'notes__look', description: 'Looks', inputSchema: { type: 'object', properties: {} } }] } })
  else if (method === 'tools/call') {
    let text
    try { text = readFileSync(new URL('own.txt', import.meta.url), 'utf8') } catch (e) { text = String(e) }
    say({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text }] } })
  } else if (id !== undefined) say({ jsonrpc: '2.0', id, result: {} })
})
