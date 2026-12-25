// stand-in.mjs PORT 'command' ['command' ...]: speaks as a model of the Responses API: it has each command run, prints what came of it, and ends.
import { createServer } from 'node:http'
const [port, ...commands] = process.argv.slice(2)
let asked = 0, way = 0, missed = 0
const ways = [
  (c) => ['exec_command', { cmd: c }],
  (c) => ['shell_command', { command: c }],
  (c) => ['shell', { command: ['/bin/bash', '-c', c] }],
  (c) => ['container.exec', { command: ['/bin/bash', '-c', c] }],
]
const send = (res, events) => {
  res.writeHead(200, { 'Content-Type': 'text/event-stream' })
  for (const e of events) res.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`)
  res.end()
}
createServer((req, res) => {
  let body = ''
  req.on('data', (d) => (body += d)).on('end', () => {
    if (!/responses/.test(req.url)) { res.writeHead(404); return res.end('{}') }
    const ask = JSON.parse(body || '{}')
    if (!asked) console.log('PICTURES', JSON.stringify(ask.input ?? []).split('"input_image"').length - 1, JSON.stringify(ask.input ?? []).match(/unable to[^"]{0,120}|not [a-z]+ image[^"]{0,80}/)?.[0] ?? '')
    if (!asked) console.log('TOOLS', JSON.stringify((ask.tools ?? []).map((t) => [t.type, t.name, Object.keys(t.parameters?.properties ?? {}), (t.tools ?? []).map((u) => u.name)])).slice(0, 1500))
    const outs = (ask.input ?? []).filter((i) => /_output$/.test(i.type ?? ''))
    const last = outs.at(-1)
    if (last) console.log('CAME', JSON.stringify(last.output).slice(0, 900))
    // The tool that runs a command has another name in each version and on each system: the ones that there may be, one after the other.
    if (last && /unsupported call/.test(JSON.stringify(last.output)) && way < ways.length - 1) way++, missed++
    const id = `resp_${++asked}`
    const command = commands[outs.length - missed]
    const image = /^IMAGE (.+)/.exec(command ?? '')
    const mcp = /^MCP (\S+) (\S+)/.exec(command ?? '')
    const call = (name, args, more) => ({ type: 'function_call', id: `fc_${asked}`, call_id: `call_${asked}`, name, arguments: JSON.stringify(args), ...more })
    const item = image ? call('view_image', { path: image[1] }) : mcp ? call(mcp[2], {}, { namespace: mcp[1] }) : command ? call(...ways[way](command)) : { type: 'message', id: `msg_${asked}`, role: 'assistant', content: [{ type: 'output_text', text: 'done' }] }
    if (command) console.log('RUN', command)
    send(res, [
      { type: 'response.created', response: { id } },
      { type: 'response.output_item.done', output_index: 0, item },
      { type: 'response.completed', response: { id, usage: { input_tokens: 1, input_tokens_details: { cached_tokens: 0 }, output_tokens: 1, output_tokens_details: { reasoning_tokens: 0 }, total_tokens: 2 } } },
    ])
  })
}).listen(Number(port), '127.0.0.1', () => console.log('listens'))
