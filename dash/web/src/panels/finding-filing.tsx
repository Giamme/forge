// What filing findings on GitHub makes: before it, each issue as it will stand there; after it, where each of them is.
import type { ReactNode } from 'react'
import { Markdown } from '@/components/forge/markdown'
import { Problem } from '@/components/problem'
import { ScrollBox } from '@/components/scroll-pre'
import type { Filing, IssueDraft } from '@/lib/filing'
import { followOutside } from '@/lib/outside'
import { issueNamed } from '@/lib/projects'
import { cn } from '@/lib/utils'

export function FilingSummary({ filing: { drafts, already, comments, made, failed } }: { filing: Filing }) {
  const own = drafts.filter((draft) => !draft.same)
  const twins = drafts.filter((draft) => draft.same)
  const nothing = !drafts.length && !already.length && !comments.length
  return (
    <div data-slot="filing" className="flex min-w-0 flex-col gap-2">
      {made ? (
        <ul aria-label="Filed" className="m-0 flex list-none flex-col gap-1 p-0 empty:hidden">
          {made.map(({ title, url }) => (
            <li key={url} className="min-w-0 wrap-anywhere">
              <IssueLink address={url} /> {title}
            </li>
          ))}
        </ul>
      ) : own.length === 1 ? (
        <>
          <p className="m-0 font-semibold wrap-anywhere text-ink-strong">{own[0].title}</p>
          <Text draft={own[0]} />
        </>
      ) : (
        own.map((draft, n) => (
          <details key={n} className="min-w-0">
            <summary className="cursor-pointer wrap-anywhere text-ink-strong select-none">{draft.title}</summary>
            <Text draft={draft} className="mt-1.5" />
          </details>
        ))
      )}
      {twins.map(({ title, same }) => (
        <Note key={title}>
          “{title}” {made ? 'was not filed' : 'stays out'}: an open issue has that title already, <IssueLink address={same!} />.
        </Note>
      ))}
      {comments.map((address) => (
        <Note key={address}>
          {made ? (
            <>
              It says the same as <IssueLink address={address} />, so forge added it there as a comment.
            </>
          ) : (
            <>
              <IssueLink address={address} /> says the same in other words: forge adds the finding there as a comment.
            </>
          )}
        </Note>
      ))}
      {already.length > 0 && (
        <Note>
          On GitHub already:{' '}
          {already.map((address, n) => (
            <span key={address}>
              {n > 0 && ', '}
              <IssueLink address={address} />
            </span>
          ))}
          .
        </Note>
      )}
      {nothing && <Note>There is nothing to file: none of it is open any more.</Note>}
      {failed.map((why) => (
        <Problem key={why} text={why} />
      ))}
    </div>
  )
}

function Text({ draft, className }: { draft: IssueDraft; className?: string }) {
  return (
    <ScrollBox label={`What the issue “${draft.title}” says`} className={cn('max-h-56 overflow-auto rounded-small border border-rule bg-module px-3 py-2', className)}>
      <Markdown text={draft.body} className="text-[13px] leading-[19px]" />
    </ScrollBox>
  )
}

const Note = ({ children }: { children: ReactNode }) => <p className="m-0 text-muted-foreground">{children}</p>

// IssueLink is an issue by its number, which opens it on GitHub.
export function IssueLink({ address }: { address: string }) {
  const { text, href } = issueNamed(address)
  if (!href) return <>{text}</>
  return (
    <a href={href} target="_blank" rel="noreferrer noopener" onClick={followOutside} onAuxClick={followOutside} className="wrap-anywhere text-route underline underline-offset-2">
      {text}
    </a>
  )
}
