// serve.mjs PORT LOG: the stand-in page, and what it heard
import { appendFileSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
const [port, log] = process.argv.slice(2)
const page = readFileSync(new URL('page.html', import.meta.url))
createServer((req, res) => {
  if (req.url === '/heard') {
    let body = ''
    req.on('data', (part) => (body += part)).on('end', () => { appendFileSync(log, body + '\n'); res.writeHead(204).end() })
    return
  }
  res.writeHead(req.url.startsWith('/?') || req.url === '/' ? 200 : 404, { 'content-type': 'text/html; charset=utf-8' }).end(page)
}).listen(Number(port), '127.0.0.1')
