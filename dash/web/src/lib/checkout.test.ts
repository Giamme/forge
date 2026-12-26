// Which uncommitted files a goal names, and the lines that a terminal has typed to commit them, or to go to another branch.
import { describe, expect, it } from 'vitest'
import { finderOf, pathsIn, saveLine, switchLine } from './checkout'

const BOARD = ['board.json', 'frames/main.html', 'tokens.css'].map((file) => `design/boards/settings/${file}`)

describe('what a goal names', () => {
  it('is its words that may be paths, and what stands in quotes', () => {
    expect(pathsIn('Build the screens of “Settings” (design/boards/settings).\n- See `my notes/the plan.md`, ./src/main.js and web\\ui\\page.js: all of it...')).toEqual([
      'design/boards/settings',
      'notes/the',
      'plan.md',
      'src/main.js',
      'web/ui/page.js',
      'Settings',
      'my notes/the plan.md',
    ])
    expect(pathsIn('Make the design better, and the web page too.')).toEqual([])
  })

  it('has the files that the tasks are to change beside it, but for the whole repository', () => {
    expect(pathsIn('Paginate the search', ['api/search.py', 'web/', '.'])).toEqual(['api/search.py', 'web'])
  })
})

describe('the uncommitted files that are named', () => {
  it('are found by a folder, by a path and by the end of one, and none stands inside another', () => {
    const find = finderOf([...BOARD, 'web/ui/page.js', 'my notes/the plan.md', 'a/index.js', 'b/index.js'])
    expect(find(pathsIn('Build design/boards/settings: design/boards/settings/frames/main.html first.'))).toEqual(['design/boards/settings'])
    expect(find(pathsIn('Mend page.js, as `my notes/the plan.md` says.'))).toEqual(['web/ui/page.js', 'my notes/the plan.md'])
    // One of the two, and nobody knows which.
    expect(find(['index.js'])).toEqual([])
    expect(find(['a/index.js', 'design/boards/orders', 'boards'])).toEqual(['a/index.js'])
  })
})

describe('the line that commits them', () => {
  it('names those, or takes all there is', () => {
    expect(saveLine(['design/boards/settings'])).toBe('git add -- design/boards/settings; git commit -m "Save design/boards/settings" -- design/boards/settings')
    expect(saveLine(['a.js', 'my notes/the plan.md'], true)).toBe('git add -- :/a.js ":/my notes/the plan.md"; git commit -m "Save a.js and 1 more" -- :/a.js ":/my notes/the plan.md"')
    expect(saveLine([])).toBe('git add -A; git commit -m "Work so far"')
    expect(saveLine(Array.from({ length: 60 }, (_, i) => `src/module_${i}/file.py`))).toBe('git status')
  })
})

describe('the line that goes to a branch', () => {
  it('has the server asked for it first', () => {
    expect(switchLine('fix/cart')).toBe('git fetch origin; git switch fix/cart')
    expect(switchLine('fix/50%-off')).toBe('git fetch origin; git switch fix/50%-off')
  })
})
