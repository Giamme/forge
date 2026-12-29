import { afterEach, describe, expect, it } from 'vitest'
import { setHidden } from './extension-hidden'
import { kindOfFile, openersOf } from './extension-openers'
import type { Extension, ManifestApp } from './extensions'

afterEach(() => setHidden({}))

const draws = (id: string, opens: string[], over: Partial<Extension> = {}): Extension => ({
  key: `user:${id}`,
  id,
  name: id,
  source: 'user',
  trust: 'folder',
  state: 'on',
  hash: 'x',
  problems: [],
  frame: `/ext/${id}/KEY/`,
  manifest: { forge_dash_extension: 1, id, name: id, panels: [{ id: 'main', title: 'Main', page: 'index.html', role: 'main' }], app: { title: `The ${id}`, icon: 'eye', open: 'main', opens } satisfies ManifestApp },
  settings: {},
  ...over,
})

describe('the extensions that open a file', () => {
  it('are those that are on and name its kind, each once', () => {
    const list = [draws('svg', ['svg', 'png']), draws('svg', ['svg'], { key: 'dev:svg' }), draws('off', ['svg'], { state: 'consent' }), draws('docs', ['pdf'])]
    expect(openersOf(list, 'icons/Logo.SVG')).toEqual([{ extension: 'svg', key: 'user:svg', title: 'The svg', icon: 'eye', panel: 'ext.svg.main', page: 'main' }])
    expect(openersOf(list, 'icons/logo.svg', 'svg')).toEqual([])
    expect(openersOf(list, 'Makefile')).toEqual([])
    expect(openersOf(list, 'a.svg/readme')).toEqual([])
  })

  it('go when the user hides their page', () => {
    setHidden({ svg: ['panel:main'] })
    expect(openersOf([draws('svg', ['svg'])], 'a.svg')).toEqual([])
  })

  it('take a kind from the last part of a name', () => {
    expect(['a.min.svg', 'x/y.b/c', '.svg', 'a.', 'a\\b.PNG'].map(kindOfFile)).toEqual(['svg', '', 'svg', '', 'png'])
  })
})
