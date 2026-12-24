// serve.mjs PORT LOG TODO: the stand-in page, what it heard, and what it is to do next
import { appendFileSync, existsSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
const [port, log, todo] = process.argv.slice(2)
const page = readFileSync(new URL('page.html', import.meta.url))
createServer((req, res) => {
  if (req.url === '/heard') {
    let body = ''
    req.on('data', (part) => (body += part)).on('end', () => { appendFileSync(log, body + '\n'); res.writeHead(204).end() })
    return
  }
  if (req.url === '/todo') {
    const next = existsSync(todo) ? readFileSync(todo, 'utf8') : ''
    if (next) rmSync(todo)
    res.writeHead(200, { 'content-type': 'text/plain' }).end(next)
    return
  }
  res.writeHead(req.url.startsWith('/?') || req.url === '/' ? 200 : 404, { 'content-type': 'text/html; charset=utf-8' }).end(page)
}).listen(Number(port), '127.0.0.1')
