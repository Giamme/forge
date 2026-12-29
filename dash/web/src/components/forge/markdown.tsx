// Markdown as a model writes it in a chat: headings, paragraphs, lists, quotes, fenced code, tables, rules,
// and inline code, bold, italic and links. Built as React elements, never as HTML, so nothing a model
// writes can run or style the page. A link is a link only to http or https.
import { Fragment, type ReactNode } from 'react'
import { CopyKey } from '@/components/copy-key'
import { useScrollFocus } from '@/lib/scroll-focus'
import { cn } from '@/lib/utils'

type Block =
  | { kind: 'heading'; level: number; text: string }
  | { kind: 'paragraph'; text: string }
  | { kind: 'code'; lang: string; text: string }
  | { kind: 'quote'; text: string }
  | { kind: 'list'; ordered: boolean; start: number; items: { text: string; depth: number }[] }
  | { kind: 'table'; head: string[]; rows: string[][] }
  | { kind: 'rule' }

const LIST_ITEM = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/
const TABLE_RULE = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/

function parseBlocks(source: string): Block[] {
  const lines = source.replace(/\r\n?/g, '\n').split('\n')
  const blocks: Block[] = []
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    if (!line.trim()) {
      i++
      continue
    }
    const fence = /^\s*(```+|~~~+)\s*([\w+-]*)/.exec(line)
    if (fence) {
      const body: string[] = []
      i++
      while (i < lines.length && !lines[i].trim().startsWith(fence[1])) body.push(lines[i++])
      i++
      blocks.push({ kind: 'code', lang: fence[2], text: body.join('\n') })
      continue
    }
    const heading = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line)
    if (heading) {
      blocks.push({ kind: 'heading', level: heading[1].length, text: heading[2] })
      i++
      continue
    }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      blocks.push({ kind: 'rule' })
      i++
      continue
    }
    if (/^\s*>/.test(line)) {
      const body: string[] = []
      while (i < lines.length && /^\s*>/.test(lines[i])) body.push(lines[i++].replace(/^\s*>\s?/, ''))
      blocks.push({ kind: 'quote', text: body.join('\n') })
      continue
    }
    if (line.includes('|') && i + 1 < lines.length && TABLE_RULE.test(lines[i + 1])) {
      const head = cells(line)
      const rows: string[][] = []
      i += 2
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) rows.push(cells(lines[i++]))
      blocks.push({ kind: 'table', head, rows })
      continue
    }
    const item = LIST_ITEM.exec(line)
    if (item) {
      const ordered = /\d/.test(item[2])
      const items: { text: string; depth: number }[] = []
      const base = item[1].length
      while (i < lines.length) {
        const next = LIST_ITEM.exec(lines[i])
        if (next && (/\d/.test(next[2]) === ordered || next[1].length > base)) {
          items.push({ text: next[3], depth: Math.min(3, Math.floor(Math.max(0, next[1].length - base) / 2)) })
          i++
        } else if (lines[i].trim() && /^\s{2,}\S/.test(lines[i]) && items.length) {
          items[items.length - 1].text += ' ' + lines[i].trim() // a wrapped item
          i++
        } else break
      }
      blocks.push({ kind: 'list', ordered, start: ordered ? parseInt(item[2], 10) || 1 : 1, items })
      continue
    }
    const body: string[] = []
    while (i < lines.length && lines[i].trim() && !startsBlock(lines[i], lines[i + 1])) body.push(lines[i++].trim())
    if (!body.length) body.push(lines[i++].trim())
    blocks.push({ kind: 'paragraph', text: body.join('\n') })
  }
  return blocks
}

function startsBlock(line: string, next: string | undefined): boolean {
  return (
    /^\s*(```|~~~)/.test(line) ||
    /^#{1,6}\s/.test(line) ||
    /^\s*>/.test(line) ||
    LIST_ITEM.test(line) ||
    (line.includes('|') && next !== undefined && TABLE_RULE.test(next))
  )
}

// A \| is a | in a cell and does not end it, as in a table of commands.
const PIPE = '\ue000'

function cells(line: string): string[] {
  return line
    .trim()
    .replaceAll('\\|', PIPE)
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim().replaceAll(PIPE, '|'))
}

// ---- inline

// __init__ is a name of code and no bold word: it stays as it is written.
const INLINE = /(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)|\*\*([^*]+?)\*\*|(__[a-z]\w*?__)(?!\w)|__([^_]+?)__|\*([^*\s][^*]*?)\*|\b_([^_\s][^_]*?)_\b|\[([^\]]+)\]\(([^)\s]+)\)/g

function inline(text: string, key = ''): ReactNode[] {
  const out: ReactNode[] = []
  let last = 0
  let n = 0
  for (const match of text.matchAll(INLINE)) {
    const at = match.index ?? 0
    if (at > last) out.push(...breaks(text.slice(last, at), `${key}t${n}`))
    const k = `${key}i${n++}`
    if (match[1]) out.push(<code key={k} className="rounded-small bg-ink/[0.07] box-decoration-clone px-1 py-px font-mono text-[0.92em] text-ink">{match[2]}</code>)
    else if (match[4]) out.push(match[4])
    else if (match[3] || match[5]) out.push(<strong key={k} className="font-semibold text-ink">{inline(match[3] ?? match[5], k)}</strong>)
    else if (match[6] || match[7]) out.push(<em key={k}>{inline(match[6] ?? match[7], k)}</em>)
    else if (match[8]) {
      const href = match[9]
      out.push(
        /^https?:\/\//i.test(href) ? (
          <a key={k} href={href} target="_blank" rel="noreferrer noopener" className="text-route underline underline-offset-2">
            {inline(match[8], k)}
          </a>
        ) : (
          <span key={k}>{inline(match[8], k)}</span>
        ),
      )
    }
    last = at + match[0].length
  }
  if (last < text.length) out.push(...breaks(text.slice(last), `${key}t${n}`))
  return out
}

function breaks(text: string, key: string): ReactNode[] {
  return text.split('\n').flatMap((part, i) => (i === 0 ? [part] : [<br key={`${key}b${i}`} />, part]))
}

// ---- blocks

// Code is a block of code, with a key that copies it while the pointer or the keyboard is there. A line longer
// than the block scrolls in it, from the keyboard too.
function Code({ text, lang }: { text: string; lang: string }) {
  const box = useScrollFocus<HTMLPreElement>()
  return (
    <div className="group/code relative">
      <pre
        ref={box}
        role="group"
        aria-label={lang ? `Code, ${lang}` : 'Code'}
        className="m-0 overflow-x-auto rounded-small border border-rule bg-ink/[0.04] px-3 py-2 font-mono text-[12px] leading-[1.5] text-ink outline-offset-[-2px]"
      >
        <code>{text}</code>
      </pre>
      <CopyKey text={text} what="this code" className="absolute top-1 right-1 bg-module opacity-0 group-hover/code:opacity-100 focus-visible:opacity-100" />
    </div>
  )
}

// Wide scrolls sideways what is wider than the text.
function Wide({ label, children }: { label: string; children: ReactNode }) {
  const box = useScrollFocus<HTMLDivElement>()
  return (
    <div ref={box} role="group" aria-label={label} className="overflow-x-auto outline-offset-[-2px]">
      {children}
    </div>
  )
}

const LEFTWARD = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/ // Hebrew, Arabic and their like
const HEADING = ['text-[1.2em]', 'text-[1.1em]', 'text-[1.02em]', 'text-[1em]', 'text-[1em]', 'text-[1em]']

export function Markdown({ text, className }: { text: string; className?: string }) {
  const blocks = parseBlocks(text)
  // With letters that run from right to left in it, each block runs the way its own first letter does. A list is one.
  const way = LEFTWARD.test(text) ? 'auto' : undefined
  return (
    <div data-slot="markdown" className={cn('flex min-w-0 flex-col gap-2.5 break-words', className)}>
      {blocks.map((block, i) => (
        <Fragment key={i}>{render(block, String(i), way)}</Fragment>
      ))}
    </div>
  )
}

function render(block: Block, key: string, way?: 'auto'): ReactNode {
  switch (block.kind) {
    case 'heading':
      return (
        <p dir={way} role="heading" aria-level={Math.min(6, block.level + 2)} className={cn('m-0 font-semibold text-ink', HEADING[block.level - 1])}>
          {inline(block.text, key)}
        </p>
      )
    case 'paragraph':
      return (
        <p dir={way} className="m-0">
          {inline(block.text, key)}
        </p>
      )
    case 'code':
      return <Code text={block.text} lang={block.lang} />
    case 'quote':
      return (
        <blockquote dir={way} className="m-0 border-s-2 border-rule ps-3 text-muted-foreground">
          {inline(block.text, key)}
        </blockquote>
      )
    case 'rule':
      return <hr className="my-1 border-rule" />
    case 'list': {
      const List = block.ordered ? 'ol' : 'ul'
      return (
        <List dir={way} start={block.ordered && block.start !== 1 ? block.start : undefined} className={cn('m-0 flex flex-col gap-1 ps-5', block.ordered ? 'list-decimal' : 'list-disc')}>
          {block.items.map((item, i) => (
            <li key={i} style={item.depth ? { marginInlineStart: `${item.depth * 1.1}rem` } : undefined} className="bullet-apart ps-0.5 marker:text-muted-foreground">
              <span>{inline(item.text, `${key}.${i}`)}</span>
            </li>
          ))}
        </List>
      )
    }
    case 'table':
      return (
        <Wide label="Table">
          <table className="border-collapse text-[0.95em]">
            <thead>
              <tr>
                {block.head.map((cell, i) => (
                  <th key={i} dir={way} className="border-b border-rule px-2 py-1 text-start font-semibold text-ink">
                    {inline(cell, `${key}h${i}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, r) => (
                <tr key={r}>
                  {row.map((cell, c) => (
                    <td key={c} dir={way} className="border-b border-rule/60 px-2 py-1 align-top">
                      {inline(cell, `${key}r${r}c${c}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </Wide>
      )
  }
}
