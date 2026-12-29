// starts.js: where a program begins: its main function, or the line that puts an app on its page, or has a server listen.
import { each } from './each.js'

const JS = /\b(?:createRoot|hydrateRoot|bootstrapApplication)\(|\bReactDOM\.(?:render|hydrate)\(|\bcreateApp\((?=[^\n]*\)|\s*\{)|\bnew\s+Vue\(\s*\{|\bbootstrapModule\(|\b(?:app|server|fastify|httpServer|koa)\.listen\(|^(?:Deno\.|Bun\.)?serve\(/gm
const C = /^(?!\s*(?:return|else|if)\b)[\w \t*]*\b(?:main|wWinMain|WinMain)[ \t]*\([^;{}()]*\)\s*\{/gm
const MAIN = {
  ts: JS,
  js: JS,
  svelte: /\bnew\s+App\(\s*\{/g,
  py: /^if\s+__name__\s*==\s*['"]__main__['"]/gm,
  go: /^func\s+main\s*\(\s*\)/gm,
  rs: /^(?:pub\s+)?(?:async\s+)?fn\s+main\s*\(/gm,
  c: C,
  cpp: C,
  objc: C,
  java: /\bpublic\s+static\s+void\s+main\s*\(|\bstatic\s+public\s+void\s+main\s*\(/g,
  kt: /^(?:suspend\s+)?fun\s+main\s*\(|@JvmStatic\s+(?:suspend\s+)?fun\s+main\s*\(/gm,
  scala: /\bdef\s+main\s*\(|\bobject\s+\w+\s+extends\s+(?:App|IOApp(?:\.Simple)?|ZIOAppDefault)\b|@main\s+def\b/g,
  cs: /\bstatic\s+(?:async\s+)?(?:void|int|Task(?:<int>)?)\s+Main\s*\(|\b(?:WebApplication|DistributedApplication|Host)\.Create\w*Builder\(/g,
  swift: /^@main\b/gm,
  dart: /^(?:Future<void>\s+|void\s+)?main\s*\(/gm,
  zig: /^pub\s+fn\s+main\s*\(/gm,
  hs: /^main\s*(?:::|=)/gm,
}

export function starts(id, text, lines, out) {
  const pattern = MAIN[id]
  if (pattern && !(id === 'go' && !/^package\s+main\b/m.test(text))) each(text, lines, pattern, (_, line) => out.offer(line, 'start', ''))
}
