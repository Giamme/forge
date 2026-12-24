// Pieces hidden in "Where it shows" (Z17): a hidden panel leaves the registry, and so does a command that
// opens it; a hidden command goes alone; the rest of the extension stays.
import { afterEach, describe, expect, it } from 'vitest'
import { commandsOf } from './extension-contributions'
import { isHidden, isHiddenPieces, piece, setHidden, withPiece } from './extension-hidden'
import { panelsOf, type Extension } from './extensions'

afterEach(() => {
  setHidden({})
})

const github: Extension = {
  key: 'built-in:github',
  id: 'github',
  name: 'GitHub',
  source: 'built-in',
  trust: 'built-in',
  state: 'on',
  hash: 'h',
  problems: [],
  frame: '/ext/github/k/',
  manifest: {
    forge_dash_extension: 1,
    id: 'github',
    name: 'GitHub',
    panels: [
      { id: 'prs', title: 'Pull requests', page: 'prs.html' },
      { id: 'detail', title: 'GitHub detail', page: 'detail.html', home: 'right' },
    ],
    commands: [
      { id: 'show', title: 'Show the pull requests', open: 'prs' },
      { id: 'pick', title: 'Show the detail', open: 'detail' },
    ],
  },
}

describe('hidden pieces', () => {
  it('adds and takes out a piece, and drops an extension with none', () => {
    const one = withPiece({}, 'github', piece.panel('detail'), false)
    expect(one).toEqual({ github: ['panel:detail'] })
    expect(isHidden('github', 'panel:detail', one)).toBe(true)
    expect(withPiece(one, 'github', piece.panel('detail'), true)).toEqual({})
    expect(isHiddenPieces(one)).toBe(true)
    expect(isHiddenPieces({ github: 'panel:detail' })).toBe(false)
  })

  it('keeps a hidden panel, and the command that opens it, out of the registry', () => {
    expect(setHidden({ github: ['panel:detail'] })).toBe(true)
    expect(setHidden({ github: ['panel:detail'] })).toBe(false)
    expect(panelsOf(github).map((p) => p.panel)).toEqual(['prs'])
    expect(commandsOf(github, new Map()).commands.map((c) => c.title)).toEqual(['Show the pull requests'])
    setHidden({ github: ['command:show'] })
    expect(panelsOf(github).map((p) => p.panel)).toEqual(['prs', 'detail'])
    expect(commandsOf(github, new Map()).commands.map((c) => c.title)).toEqual(['Show the detail'])
  })

  it('hides nothing of an extension that is called as something every object has', () => {
    // Its id is looked up in the user's setting: what an object inherits is not there.
    expect(isHidden('constructor', 'panel:main', {})).toBe(false)
    expect(withPiece({}, 'constructor', 'panel:main', true)).toEqual({})
    const one = withPiece({}, 'constructor', 'panel:main', false)
    expect(Object.entries(one)).toEqual([['constructor', ['panel:main']]])
    expect(isHidden('constructor', 'panel:main', one)).toBe(true)
  })
})
