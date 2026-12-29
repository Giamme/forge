// cn merges class names as Tailwind applies them: a later class of the same kind replaces an earlier one,
// the Forge sizes and type styles included (theme.css).
import { describe, expect, it } from 'vitest'
import { cn, shellWord } from './utils'

describe('cn', () => {
  it('lets a later Forge size replace an earlier one', () => {
    expect(cn('h-key px-2.5', 'h-auto resize-y')).toBe('px-2.5 h-auto resize-y')
    expect(cn('size-lamp', 'size-4')).toBe('size-4')
    expect(cn('min-h-key', 'min-h-0')).toBe('min-h-0')
    expect(cn('h-key-large text-ink-strong', 'h-key')).toBe('text-ink-strong h-key')
  })

  it('keeps a Forge type style beside a colour', () => {
    expect(cn('text-item', 'text-ink-strong')).toBe('text-item text-ink-strong')
    expect(cn('label-small', 'mono-meta')).toBe('mono-meta')
  })
})

describe('shellWord', () => {
  it('quotes a word as forge quotes it', () => {
    expect(shellWord('/home/me/.forge-worktrees/20261217-0451-ab12/tests')).toBe('/home/me/.forge-worktrees/20261217-0451-ab12/tests')
    expect(shellWord('/home/me/my repo/x')).toBe("'/home/me/my repo/x'")
    expect(shellWord("it's")).toBe(`'it'"'"'s'`)
    expect(shellWord('')).toBe("''")
    expect(shellWord('a$b')).toBe("'a$b'")
  })
})
