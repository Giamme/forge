// What a delete of a run takes and leaves, from the words of forge's own dry run.
import { describe, expect, it } from 'vitest'
import { removalWords } from './removal'

const printed = (worktrees: string, branches: string, listed: string) => `  ok   check      plan dir, run id shop-20261223-071744, 1 task(s), 144.5 KB
  ok   archive    would write /data/forge/archive/shop-20261223-071744.tar.gz (about 143.7 KB before compression)
  ok   worktrees  ${worktrees}
  ok   branches   ${branches}
  ok   remove     would remove /data/forge/plans/shop-20261223-071744 (144.5 KB)
${listed}
forge runs rm: dry run, nothing was changed
`
const KEEP = { archive: true, worktrees: false, branches: false }

describe('what a delete takes', () => {
  it('says what goes and what stays', () => {
    const text = printed(
      'skipped (no --worktrees); 2 run worktree(s) stay in place',
      'skipped (no --branches); 2 run branch(es) stay',
      `  worktree  /w/shop/_integration  forge/shop-integration  (run)
  worktree  /w/shop/cart  forge/shop/cart  (run)
  worktree  /w/other  main  (foreign) not this run's: outside the run's worktree root
  branch    forge/shop-integration  UNMERGED
  branch    forge/shop/cart  UNMERGED`,
    )
    expect(removalWords(text, KEEP)).toEqual({ text: "Its files go (144.5 KB), with a copy in forge's archive. Its 2 worktrees stay. Its 2 branches stay." })
  })

  it('warns of the work on branches that never got anywhere', () => {
    const text = printed(
      'would remove 1 clean worktree(s), keep 1 dirty, then git worktree prune',
      'would delete forge/shop-integration, forge/shop/prices; keep forge/shop/cart (checked out in /w/shop/cart)',
      `  worktree  /w/shop/_integration  forge/shop-integration  (run)
  worktree  /w/shop/cart  forge/shop/cart  (run, dirty)
  branch    forge/shop-integration  merged
  branch    forge/shop/cart  UNMERGED
  branch    forge/shop/prices  UNMERGED`,
    )
    expect(removalWords(text, { archive: false, worktrees: true, branches: true })).toEqual({
      text: 'Its files go (144.5 KB), and no copy stays. 1 of its 2 worktrees goes. One with changes stays. 2 of its 3 branches go.',
      lost: 'One of those branches was never merged into the branch you are on: the work on it is lost.',
    })
  })

  it('is nothing for words it does not know: the output is shown as it is then', () => {
    expect(removalWords('  FAIL remove     the run dir was not removed', KEEP)).toBeNull()
  })
})
