// stand-in.mjs PORT 'command' ['command' ...]: speaks as a model of the Responses API: it has each command run, prints what came of it, and ends.
import { createServer } from 'node:http'
const [port, ...commands] = process.argv.slice(2)
let asked = 0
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
    if (!asked) console.log('TOOLS', (ask.tools ?? []).map((t) => t.name ?? t.type).join(' '))
    const outs = (ask.input ?? []).filter((i) => /_output$/.test(i.type ?? ''))
    for (const o of outs.slice(-1)) console.log('CAME', JSON.stringify(o.output).slice(0, 900))
    const id = `resp_${++asked}`
    const command = commands[outs.length]
    const image = /^IMAGE (.+)/.exec(command ?? '')
    const item = image ? { type: 'function_call', id: `fc_${asked}`, call_id: `call_${asked}`, name: 'view_image', arguments: JSON.stringify({ path: image[1] }) } : command
      ? { type: 'function_call', id: `fc_${asked}`, call_id: `call_${asked}`, name: (ask.tools ?? []).some((t) => t.name === 'exec_command') ? 'exec_command' : 'shell', arguments: JSON.stringify((ask.tools ?? []).some((t) => t.name === 'exec_command') ? { cmd: command, yield_time_ms: 8000 } : { command: ['sh', '-c', command] }) }
      : { type: 'message', id: `msg_${asked}`, role: 'assistant', content: [{ type: 'output_text', text: 'done' }] }
    if (command) console.log('RUN', command)
    send(res, [
      { type: 'response.created', response: { id } },
      { type: 'response.output_item.done', output_index: 0, item },
      { type: 'response.completed', response: { id, usage: { input_tokens: 1, input_tokens_details: { cached_tokens: 0 }, output_tokens: 1, output_tokens_details: { reasoning_tokens: 0 }, total_tokens: 2 } } },
    ])
  })
}).listen(Number(port), '127.0.0.1', () => console.log('listens'))
