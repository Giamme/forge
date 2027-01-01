// What `forge issues --json` says of findings that go to GitHub: before, what each issue would be; after, what became
// of each. An issue that is there already, or an open one with the same title, is never made twice.
import { outputJSON, type CommandState } from './commands'

export interface IssueDraft {
  title: string
  body: string // Markdown, as it stands on GitHub
  same?: string // the address of an open issue with this title: forge makes no second one
}

export interface Filing {
  drafts: IssueDraft[]
  already: string[] // issues that some of the findings are on GitHub as
  comments: string[] // open issues that say the same in other words: the finding goes there as a comment
  made?: { title: string; url: string }[] // undefined for a dry run
  failed: string[] // comments that GitHub did not take, and why
}

const list = (value: unknown) => (Array.isArray(value) ? (value as unknown[]) : []).filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null)
const word = (value: unknown) => (typeof value === 'string' ? value.trim() : '')
const once = (words: string[]) => [...new Set(words.filter(Boolean))]

// filingOf reads what a filing, or its dry run, printed; undefined where that says nothing, as when gh failed.
export function filingOf(state: CommandState | undefined): Filing | undefined {
  const answer = outputJSON(state)[0]
  if (typeof answer !== 'object' || answer === null) return undefined
  const { drafts, already_filed, comments, created, commented } = answer as Record<string, unknown>
  const made = list(created)
  // What was skipped has the title of an open issue. A dry run says so with the draft, the filing with what it made.
  const skipped = new Map(made.filter((one) => one.skipped).map((one) => [word(one.title), word(one.issue)]))
  return {
    drafts: list(drafts).map((draft) => {
      const same = word(draft.same_title) || skipped.get(word(draft.title))
      return { title: word(draft.title), body: word(draft.body).replace(/<!--[\s\S]*?-->/g, '').trim(), ...(same ? { same } : {}) }
    }),
    already: once(list(already_filed).map((one) => word(one.issue))),
    comments: once(list(created === undefined ? comments : commented).flatMap((one) => (one.error ? [] : [word(one.issue)]))),
    ...(created === undefined ? {} : { made: made.flatMap((one) => (one.url ? [{ title: word(one.title), url: word(one.url) }] : [])) }),
    failed: once(list(commented).map((one) => word(one.error))),
  }
}

// nothingToFile says that a dry run found nothing that would go to GitHub.
export function nothingToFile(state: CommandState): boolean {
  const filing = filingOf(state)
  return !!filing && filing.comments.length === 0 && filing.drafts.every((draft) => draft.same)
}
