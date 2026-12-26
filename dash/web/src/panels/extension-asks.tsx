// What an extension asks for, as a person reads it (lib/extension-asks.ts sorts the lines of its card): what it
// sees in Forge, the programs it runs with every command line it may use, what it reaches, what it does on
// its own and what your AI does with it. The consent card shows all of it at once (open); the pane beside an
// extension that is on folds the long lists behind their count. The pieces it adds to the app are
// named under Where it shows, on the same page.
import type { ReactNode } from 'react'
import { CommandWords } from '@/components/command-line'
import { PathWords } from '@/components/forge/path-words'
import { Shown } from '@/components/forge/shown'
import { Badge } from '@/components/ui/badge'
import { askGroups, commandsOf, shortLine, talksOf, toolsOf, type AskGroup } from '@/lib/extension-asks'
import { asksElse, type CardLine } from '@/lib/extension-card'
import type { Difference } from '@/lib/extension-differs'
import { cn } from '@/lib/utils'

export function AskGroups({ lines, open, empty }: { lines: readonly CardLine[]; open: boolean; empty: string }) {
  const groups = askGroups(lines)
  if (!groups.length) return <p className="m-0 text-body text-muted-foreground">{empty}</p>
  return (
    <div data-slot="asks" className={cn('flex flex-col', open ? 'gap-4' : 'gap-3.5')}>
      {groups.map((group) => (
        <section key={group.id} aria-label={group.title} className="flex flex-col gap-1.5">
          <h4 className="m-0 label-small text-muted-foreground">{group.title}</h4>
          <Group group={group} open={open} />
        </section>
      ))}
    </div>
  )
}

function Group({ group, open }: { group: AskGroup; open: boolean }) {
  switch (group.id) {
    case 'programs':
      return <Programs lines={group.lines} open={open} />
    case 'local':
      return <Talks lines={group.lines} open={open} />
    case 'tools':
      return (
        <>
          <Lines lines={group.lines.filter((line) => line.kind !== 'tool')} />
          <Tools lines={group.lines} />
        </>
      )
    case 'adds':
      return (
        <p className="m-0 text-body text-ink">The pieces listed under Where it shows, each in the place named there.</p>
      )
    default:
      return <Lines lines={group.lines} />
  }
}

function Lines({ lines }: { lines: readonly CardLine[] }) {
  if (!lines.length) return null
  return (
    <ul className="m-0 flex list-none flex-col gap-1 p-0">
      {lines.map((line) => (
        <li key={line.key} className="flex flex-col gap-0.5 text-body text-pretty text-ink">
          {line.text}
          {/* A folder and a host are in the words already; a trigger has the command it runs, a model its license. */}
          {(line.kind === 'trigger' || line.kind === 'model') && line.code && <span className="mono-code wrap-anywhere text-muted-foreground">{line.code}</span>}
        </li>
      ))}
    </ul>
  )
}

function Programs({ lines, open }: { lines: readonly CardLine[]; open: boolean }) {
  const { programs, changes, reads } = commandsOf(lines)
  return (
    <>
      {programs.map((line) => (
        <p key={line.key} className="m-0 text-body text-ink">
          {line.text}
          {line.code && <code className="block mono-code wrap-anywhere text-muted-foreground"><PathWords text={line.code} /></code>}
        </p>
      ))}
      <Commands title="Ask you first, each time" lines={changes} programs={programs} open={open} />
      <Commands title="Run at once, and only read" lines={reads} programs={programs} open={open} />
    </>
  )
}

// Talks are the local programs it talks to, each with every call it may make.
function Talks({ lines, open }: { lines: readonly CardLine[]; open: boolean }) {
  return talksOf(lines).map(({ program, changes, others }) => (
    <div key={program.key} className="flex flex-col gap-1.5">
      <p className="m-0 text-body text-pretty text-ink">{program.text}</p>
      <Commands title="Asks you first, each time" lines={changes} programs={NO_PROGRAMS} open={open} />
      <Commands title="Goes at once" lines={others} programs={NO_PROGRAMS} open={open} />
    </div>
  ))
}

const NO_PROGRAMS: readonly CardLine[] = []

function Commands({ title, lines, programs, open }: { title: string; lines: readonly CardLine[]; programs: readonly CardLine[]; open: boolean }) {
  if (!lines.length) return null
  return (
    <Fold title={title} count={lines.length} open={open}>
      <ul aria-label={title} className="m-0 flex list-none flex-col p-0">
        {lines.map((line) => (
          <li key={line.key} data-kind={line.kind} className="grid gap-x-4 border-t border-rule py-1 first:border-t-0 @min-[560px]:grid-cols-[minmax(0,210px)_minmax(0,1fr)]">
            <span className="flex flex-wrap items-baseline gap-x-2 text-body text-ink">
              {line.title ?? line.text}
              {line.tone === 'destructive' && <Badge variant="warn">Deletes</Badge>}
            </span>
            {line.code && (
              <code className="mono-code leading-[19px] wrap-anywhere whitespace-pre-wrap text-ink-2" title={line.code}>
                <CommandWords text={shortLine(line.code, programs)} />
                {line.text.endsWith('in an empty folder') && <span className="text-muted-foreground"> · in an empty folder</span>}
              </code>
            )}
          </li>
        ))}
      </ul>
    </Fold>
  )
}

function Tools({ lines }: { lines: readonly CardLine[] }) {
  const { asks, own, reads } = toolsOf(lines)
  return (
    <>
      <ToolNames does={['asks you first, as the extension does', 'ask you first, as the extension does']} lines={asks} />
      <ToolNames does={['changes only its own documents, at once; you can undo it there', 'change only its own documents, at once; you can undo each there']} lines={own} />
      <ToolNames does={['only reads, at once', 'only read, at once']} lines={reads} />
    </>
  )
}

// does is what one of them does, and what many do.
function ToolNames({ does, lines }: { does: [one: string, many: string]; lines: readonly CardLine[] }) {
  if (!lines.length) return null
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-body text-ink">
        {lines.length === 1 ? `1 tool that ${does[0]}` : `${lines.length} tools that ${does[1]}`}:
      </span>
      <span className="text-body text-pretty text-ink-2">{lines.map((line) => line.title ?? line.text).join(', ')}</span>
    </div>
  )
}

// Fold is a list under its heading, all of it shown, or behind the heading with its count.
function Fold({ title, count, open, children }: { title: string; count: number; open: boolean; children: ReactNode }) {
  if (open)
    return (
      <div className="@container flex flex-col gap-0.5">
        <span className="flex items-baseline gap-2 text-body font-semibold text-ink">
          {title}
          <span className="mono-meta font-normal text-muted-foreground">{count}</span>
        </span>
        {children}
      </div>
    )
  return (
    <details className="@container">
      <summary className="text-body text-ink-2 hover:text-ink-strong">
        {title} <span className="mono-meta text-muted-foreground">{count}</span>
      </summary>
      <div className="pt-1">{children}</div>
    </details>
  )
}

// ChangedLines is the card of one that asks for something else than you allowed: what is new, what it asks
// for no more, and what it had before and changed, each with the difference in full. A letter that nobody would
// see stands there by its number.
export function ChangedLines({ lines }: { lines: readonly CardLine[] }) {
  const others = lines.filter((line) => line.change === 'other').length
  return (
    <ul className="m-0 flex list-none flex-col gap-2 p-0">
      {lines.map((line) => (
        <li key={`${line.key}:${line.change ?? ''}`} data-kind={line.kind} className={cn('flex flex-col gap-0.5', line.change === 'gone' && 'opacity-70')}>
          <span className="flex flex-wrap items-center gap-2 text-body text-ink">
            {line.change === 'new' && <Badge variant="warn">New</Badge>}
            {line.change === 'gone' && <Badge variant="label">No longer</Badge>}
            {line.change === 'other' && <Badge variant={asksElse(line) ? 'warn' : 'label'}>Changed</Badge>}
            <span className={cn(line.change === 'gone' && 'line-through')}>{line.text}</span>
            {line.tone === 'destructive' && <Badge variant="warn">Deletes</Badge>}
          </span>
          {line.code && (
            <code className="mono-code wrap-anywhere whitespace-pre-wrap text-ink-2">
              <CommandWords text={line.code} />
            </code>
          )}
          {line.differs && <Differences differs={line.differs} open={others <= FEW || asksElse(line)} />}
        </li>
      ))}
    </ul>
  )
}

const FEW = 4 // so many changed lines show their differences at once; more fold them, but never another command

function Differences({ differs, open }: { differs: readonly Difference[]; open: boolean }) {
  return (
    <details open={open}>
      <summary className="text-body text-ink-2 hover:text-ink-strong">
        What is different <span className="mono-meta text-muted-foreground">{differs.length}</span>
      </summary>
      <dl className="m-0 flex flex-col gap-2 pt-1 pb-1.5 pl-3.5">
        {differs.map((one, i) => (
          <div key={i} className="flex flex-col gap-0.5">
            <dt className="text-body font-semibold text-ink">{one.what}</dt>
            {one.was !== undefined && <Side word="was" text={one.was} command={one.command} />}
            {one.now !== undefined && <Side word="now" text={one.now} command={one.command} />}
          </div>
        ))}
      </dl>
    </details>
  )
}

function Side({ word, text, command }: { word: 'was' | 'now'; text: string; command?: boolean }) {
  return (
    <dd className={cn('m-0 grid grid-cols-[30px_minmax(0,1fr)] text-body text-pretty wrap-anywhere', word === 'was' ? 'text-muted-foreground' : 'text-ink')}>
      <span className="mono-meta leading-[inherit] text-muted-foreground">{word}</span>
      {command ? (
        <code className="mono-code whitespace-pre-wrap">
          <CommandWords text={text} />
        </code>
      ) : (
        <span>
          <Shown text={text} />
        </span>
      )}
    </dd>
  )
}
