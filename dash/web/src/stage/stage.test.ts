// @vitest-environment node
// The Run map's copy of forge-ui's stage rules (stage.css) against forge-ui's own style.css, which the
// copy follows by hand: every class the copy styles is still one of forge-ui's, every class forge-ui
// styles for the stage's own markup is in the copy, and every app token the copy reads exists.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { STATUS } from '@/lib/status'
import colours from '@/theme/tokens.json'

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
const copy = read('./stage.css')
const forge = read('../../../../ui/forge_ui/static/style.css')
const tokens = read('../theme/tokens.css')

// classes is every class name a stylesheet's selectors use.
function classes(css: string) {
  const names = new Set<string>()
  for (const rule of css.matchAll(/([^{}]+)\{[^{}]*\}/g)) {
    for (const name of rule[1].matchAll(/\.(-?[A-Za-z_][\w-]*)/g)) names.add(name[1])
  }
  return names
}

// What the stage's modules draw (iso.js, scene3d.js, stagectl.js): the canvas, its probe and tooltip,
// the bank of view keys and the legend, with forge-ui's lamps, chips, plates and icons. The sheet of keys
// is left out: the app never opens it.
const STAGE = /^(stage-|lg-|st-|sev-|cable-)/
const PARTS = ['lamp', 'lamp-route', 'chip', 'plate', 'icon', 'icon-btn', 'latch', 'pale', 'pointing', 'grabbing']
// forge-ui's page around the stage (app.js), which the panel replaces
const PAGE = ['stage-slot', 'stage-col', 'stage-row', 'stage-note', 'stage-loading', 'stage-on']

describe("the stage's stylesheet", () => {
  const ours = classes(copy)
  const theirs = classes(forge)

  it("styles only forge-ui's classes, and its own host", () => {
    const strange = [...ours].filter((name) => name !== 'forge-stage' && !theirs.has(name))
    expect(strange).toEqual([])
  })

  it("has every class forge-ui styles for the stage's markup", () => {
    const owned = [...theirs].filter((name) => (STAGE.test(name) || PARTS.includes(name)) && !PAGE.includes(name))
    expect(owned.length).toBeGreaterThan(60)
    expect(owned.filter((name) => !ours.has(name))).toEqual([])
  })

  // A state has one look: what is a hollow red ring in a list is no blue block beside it.
  it('gives each state the lamp that the lists give it', () => {
    const rules = [...copy.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, names, body]) => ({ names: classes(`${names}{}`), body }))
    const last = (name: string, property: string) =>
      rules.flatMap((rule) => (rule.names.has(name) ? [...rule.body.matchAll(new RegExp(`${property}: ([^;]+);`, 'g'))] : [])).at(-1)?.[1]
    const lampOf = (state: string) => {
      const name = `st-${state.toLowerCase()}`
      const colour = /--lamp-(\w+)/.exec(last(name, '--st') ?? '')?.[1]
      if (colour === 'off') return colour
      return `${last(name, '--st-fill') === 'transparent' ? 'hollow-' : ''}${colour === 'wait' ? 'red' : colour}`
    }
    expect(Object.keys(STATUS).map((state) => [state, lampOf(state)])).toEqual(Object.entries(STATUS).map(([state, { lamp }]) => [state, lamp]))
    const colour = (name: string) => colours.color.tokens.find((token) => token.name === name)!.value
    expect([colour('lamp-wait'), colour('lit-wait')]).toEqual([colour('lamp-red'), colour('lit-red')])
  })

  it("reads only the app's tokens that exist", () => {
    const used = new Set([...copy.matchAll(/var\((--fd-[\w-]+)/g)].map((m) => m[1]))
    expect(used.size).toBeGreaterThan(20)
    // --fd-zoom is the interface size, which theme.ts sets on the page.
    expect([...used].filter((name) => name !== '--fd-zoom' && !tokens.includes(`${name}:`))).toEqual([])
  })

  it('undoes the interface size on the host, which measures the page as drawn, and gives it back to what is read on it', () => {
    expect(copy).toContain('#root .forge-stage { zoom: calc(1 / var(--fd-zoom, 0.9)); }')
    const back = /([^{}]+)\{ zoom: var\(--fd-zoom, 0\.9\); \}/.exec(copy)?.[1] ?? ''
    expect(back.split(',').map((rule) => rule.trim())).toEqual(['#root .forge-stage .stage-ctl', '#root .forge-stage .stage-legend', '#root .forge-stage .stage-tip > *'])
  })
})
