// The design tokens format (2025.10) in Design: the examples of the specification read, a board's tokens written, and all of it the
// same once it came back.
import { describe, expect, it } from 'vitest'
import { fromDtcg, nameFor, pathsOf, toDtcg, VENDOR } from '../../../internal/extensions/builtin/design/doc/dtcg.js'
import { readCss } from '../../../internal/extensions/builtin/design/doc/tokens.js'

const read = (...trees) => fromDtcg(trees.map((tree, i) => ({ name: `${i}.tokens.json`, text: JSON.stringify(tree) })))
const values = ({ tokens }) => Object.fromEntries(tokens.map(({ name, value }) => [name, value]))
const said = ({ problems }) => problems.map(({ where, text }) => `${where} ${text}`)
const srgb = (...components) => ({ colorSpace: 'srgb', components })
const px = (value) => ({ value, unit: 'px' })

// What a sheet of CSS says, to be compared: each token in every mode, with its words.
const all = (css) => Object.fromEntries(readCss(css).list.map(({ name, value, dark, modes, about, outdated }) => [name, { value, about, outdated, modes: { ...(dark !== null && { dark }), ...modes } }]))
const back = ({ tokens }) => Object.fromEntries(tokens.map(({ name, value, modes, about, outdated }) => [name, { value, about, outdated, modes }]))

describe('the examples of the specification', () => {
  it('a value of each type', () => {
    const made = read({
      'Button background': { $type: 'color', $value: srgb(0.467, 0.467, 0.467), $description: 'The background color for buttons.' },
      'spacing-stack-1': { $type: 'dimension', $value: { value: 0.5, unit: 'rem' } },
      'Body font': { $type: 'fontFamily', $value: ['Helvetica', 'Arial Narrow', 'sans-serif'] },
      'font-weight-thick': { $type: 'fontWeight', $value: 'extra-bold' },
      'Duration-Quick': { $type: 'duration', $value: { value: 100, unit: 'ms' } },
      Accelerate: { $type: 'cubicBezier', $value: [0.5, 0, 1, 1] },
      'line-height-large': { $type: 'number', $value: 2.3 },
      'focus-ring-style': { $type: 'strokeStyle', $value: 'dashed' },
      'alert-border-style': { $type: 'strokeStyle', $value: { dashArray: [px(4)], lineCap: 'round' } },
      heavy: { $type: 'border', $value: { color: srgb(0.218, 0.218, 0.218), width: px(3), style: 'solid' } },
      emphasis: { $type: 'transition', $value: { duration: { value: 200, unit: 'ms' }, delay: { value: 0, unit: 'ms' }, timingFunction: [0.5, 0, 1, 1] } },
      'inner-shadow': { $type: 'shadow', $value: { color: { ...srgb(0, 0, 0), alpha: 0.5 }, offsetX: px(2), offsetY: px(2), blur: px(4), spread: px(0), inset: true } },
      'mostly-yellow': { $type: 'gradient', $value: [{ color: srgb(1, 1, 0), position: 0.666 }, { color: srgb(1, 0, 0), position: 1 }] },
      'heading-level-1': { $type: 'typography', $value: { fontFamily: 'Roboto', fontSize: px(42), fontWeight: 700, letterSpacing: px(0.1), lineHeight: 1.2 } },
    })
    expect(made.problems).toEqual([])
    expect(values(made)).toEqual({
      '--button-background': 'color(srgb 0.467 0.467 0.467)', '--spacing-stack-1': '0.5rem', '--body-font': 'Helvetica, "Arial Narrow", sans-serif', '--font-weight-thick': '800', '--duration-quick': '100ms',
      '--accelerate': 'cubic-bezier(0.5, 0, 1, 1)', '--line-height-large': '2.3', '--focus-ring-style': 'dashed', '--alert-border-style': 'dashed', '--heavy': '3px solid color(srgb 0.218 0.218 0.218)',
      '--emphasis': '200ms cubic-bezier(0.5, 0, 1, 1)', '--inner-shadow': 'inset 2px 2px 4px rgb(0 0 0 / 0.5)', '--mostly-yellow': 'linear-gradient(90deg, #ffff00 66.6%, #ff0000 100%)',
      '--heading-level-1': '700 42px/1.2 Roboto', '--heading-level-1-tracking': '0.1px',
    })
    expect(made.tokens[0].about).toBe('The background color for buttons.')
  })
  it.each([
    [{ colorSpace: 'hsl', components: [330, 100, 50] }, 'hsl(330 100% 50%)'], [{ colorSpace: 'hsl', components: ['none', 0, 100] }, 'hsl(none 0% 100%)'], [{ colorSpace: 'oklch', components: [0.7016, 0.3225, 328.363], alpha: 0.5 }, 'oklch(0.7016 0.3225 328.363 / 0.5)'],
    [{ colorSpace: 'display-p3', components: [1, 0, 1], alpha: 1 }, 'color(display-p3 1 0 1)'], [{ colorSpace: 'lab', components: [60.17, 93.54, -60.5] }, 'lab(60.17 93.54 -60.5)'], [{ colorSpace: 'srgb', components: [0.467, 0.467, 0.467], hex: '#777777' }, '#777777'],
    [{ colorSpace: 'srgb', components: [1, 0, 1], alpha: 1, hex: '#ff00ff' }, '#ff00ff'], ['#0033ff', '#0033ff'],
  ])('the colour %j', (value, css) => {
    expect(values(read({ a: { $type: 'color', $value: value } }))['--a']).toBe(css)
  })
  it('types come from the token, else the token it stands for, else the nearest group', () => {
    const made = read({
      color: { $type: 'color', primary: { $value: srgb(0, 0.4, 0.8) }, semantic: { success: { $value: srgb(0, 0.8, 0.4) }, warning: { $type: 'gradient', $value: [{ color: srgb(1, 1, 0), position: 0 }, { color: srgb(1, 0, 0), position: 1 }] } } },
      space: { small: { $type: 'dimension', $value: px(8) } }, alias: { $value: '{space.small}' }, deep: { $value: '{alias}' }, none: { $value: { value: 3, unit: 'px' } },
    })
    expect(values(made)).toEqual({ '--color-primary': '#0066cc', '--color-semantic-success': '#00cc66', '--color-semantic-warning': 'linear-gradient(90deg, #ffff00 0%, #ff0000 100%)', '--space-small': '8px', '--alias': 'var(--space-small)', '--deep': 'var(--alias)' })
    expect(said(made)).toEqual(['none says no type, nor does its group'])
  })
  it('a root token has the name of its group, and a group says for all in it that it is outdated', () => {
    const made = read({ color: { $type: 'color', accent: { $deprecated: 'Please use {color.new} instead', $root: { $value: srgb(1, 0, 0) }, light: { $value: srgb(1, 1, 1), $deprecated: false } }, new: { $value: '{color.accent.$root}' } } })
    expect(values(made)).toEqual({ '--color-accent': '#ff0000', '--color-accent-light': '#ffffff', '--color-new': 'var(--color-accent)' })
    expect(made.tokens.map(({ outdated, instead }) => [outdated, instead])).toEqual([['Please use --color-new instead', '--color-new'], [null, null], [null, null]])
  })
  it('a group takes from another one, also by a pointer, and what it says itself takes the place of that, whole', () => {
    const input = { field: { width: { $type: 'dimension', $value: { value: 12, unit: 'rem' } }, background: { $type: 'color', $value: srgb(1, 1, 1) } } }
    const made = values(read({ input, amount: { $extends: '{input}', field: { width: { $type: 'dimension', $value: px(100) } } }, other: { $ref: '#/input' }, base: { $type: 'color', a: { $value: srgb(0, 0, 0) } }, more: { $extends: '{base}', $type: 'dimension', b: { $value: px(1) } } }))
    expect(made).toMatchObject({ '--amount-field-width': '100px', '--amount-field-background': '#ffffff', '--other-field-width': '12rem', '--more-a': '#000000', '--more-b': '1px' })
  })
  it('a part of a value may point into another one', () => {
    const blue = { $type: 'color', $value: { colorSpace: 'srgb', components: [0.2, 0.4, 0.6] } }
    const part = (n) => ({ $ref: `#/base/blue/$value/components/${n}` })
    const made = read({ base: { blue, spacing: { $type: 'dimension', $value: px(16) }, 'a/b': { $type: 'number', $value: 2 } }, mixed: { $type: 'color', $value: { colorSpace: 'srgb', components: [part(0), part(1), 1] } }, whole: { $ref: '#/base/blue' }, value: { $type: 'color', $ref: '#/base/blue/$value' }, wide: { $type: 'dimension', $value: { value: { $ref: '#/base/spacing/$value/value' }, unit: 'rem' } }, red: { $type: 'number', $ref: '#/base/blue/$value/components/0' }, slash: { $ref: '#/base/a~1b' } })
    expect(made.problems).toEqual([])
    expect(values(made)).toMatchObject({ '--mixed': '#3366ff', '--whole': 'var(--base-blue)', '--value': 'var(--base-blue)', '--wide': '16rem', '--red': '0.2', '--slash': 'var(--base-a-b)' })
  })
  it('a composite names tokens in its parts, and a list has some whole', () => {
    const made = read({
      space: { small: { $type: 'dimension', $value: { value: 0.5, unit: 'rem' } } }, color: { s: { $type: 'color', $value: srgb(0, 0, 0) } }, font: { serif: { $type: 'fontFamily', $value: 'Times New Roman' } }, end: { $type: 'number', $value: 1 },
      shadow: { medium: { $type: 'shadow', $value: { color: '{color.s}', offsetX: '{space.small}', offsetY: '{space.small}', blur: { value: 1.5, unit: 'rem' }, spread: { value: 0, unit: 'rem' } } } },
      layered: { $type: 'shadow', $value: ['{shadow.medium}', { color: '{color.s}', offsetX: px(0), offsetY: px(4), blur: px(8), spread: px(2) }] },
      small: { $type: 'typography', $value: { fontFamily: '{font.serif}', fontSize: '{space.small}', fontWeight: 400, letterSpacing: px(0), lineHeight: 1 } },
      fade: { $type: 'gradient', $value: [{ color: '{color.s}', position: 0 }, { color: srgb(1, 1, 1), position: '{end}' }] },
    })
    expect(values(made)).toMatchObject({ '--shadow-medium': 'var(--space-small) var(--space-small) 1.5rem var(--color-s)', '--layered': 'var(--shadow-medium), 0 4px 8px 2px var(--color-s)', '--small': '400 var(--space-small)/1 var(--font-serif)', '--fade': 'linear-gradient(90deg, var(--color-s) 0%, #ffffff calc(var(--end) * 100%))' })
  })
  it('what goes round, names nothing or is of no type is told, and the rest is read', () => {
    const made = read({
      a: { $type: 'number', $value: '{b}' }, b: { $type: 'number', $value: '{c}' }, c: { $type: 'number', $value: '{a}' }, gone: { $type: 'color', $value: '{nowhere}' }, group: { $type: 'color', x: { $value: srgb(0, 0, 0) } }, wrong: { $value: '{group}', $type: 'color' },
      button: { color: { $type: 'color', $value: srgb(0, 0, 0) }, secondary: { $extends: '{button}' } }, one: { $extends: '{two}' }, two: { $extends: '{one}' }, deep: { $type: 'number', $value: { $ref: '#/deep/$value' } }, len: { $type: 'dimension', $value: { value: 1, unit: 'em' } }, odd: { $type: 'sound', $value: 1 }, mix: { $type: 'number', $value: 1, kid: { $value: 2 } },
    })
    expect(Object.keys(values(made)).sort()).toEqual(['--button-color', '--group-x', '--mix'])
    expect(said(made).sort()).toEqual(expect.arrayContaining(['a is made of itself', 'b is made of itself', 'c is made of itself', 'gone names {nowhere}, which is not there', 'wrong names {group}, which is a group and no token', 'button.secondary takes from {button}, which leads back to it', 'len has no length in px or rem', 'odd is of the type sound, which the format does not have', 'mix is a token and a group at once: what stands in it is left out']))
    expect(said(made).filter((one) => /^(one|two) /.test(one)).length).toBeGreaterThan(0)
  })
})

describe('a resolver', () => {
  const SIZE = { size: { small: { $type: 'dimension', $value: px(4) }, large: { $type: 'dimension', $value: px(16) } } }
  const files = (resolver, others) => [{ name: 'app.resolver.json', text: JSON.stringify(resolver) }, ...Object.entries(others).map(([name, tree]) => ({ name, text: JSON.stringify(tree) }))]
  it('gives what its sets say, later ones over earlier ones, and what each context changes as a mode', () => {
    const made = fromDtcg(files(
      {
        version: '2025.10',
        sets: { size: { sources: [{ $ref: 'foundation/size.json' }] }, color: { sources: [{ ink: { $type: 'color', $value: srgb(0, 0, 0) } }, { ink: { $type: 'color', $value: srgb(0, 0, 1) } }] } },
        modifiers: { theme: { contexts: { light: [], dark: [{ $ref: 'theme/dark.json' }], lightHighContrast: [{ ink: { $type: 'color', $value: srgb(1, 0, 0) } }] }, default: 'light' }, density: { contexts: { roomy: [], compact: [{ $ref: '#/sets/tight' }] } } },
        resolutionOrder: [{ $ref: '#/sets/size' }, { $ref: '#/sets/color' }, { $ref: '#/modifiers/theme' }, { type: 'modifier', name: 'beta', contexts: { false: [], true: [{ size: { large: { $type: 'dimension', $value: px(99) } } }] }, default: 'false' }],
      },
      { 'size.json': SIZE, 'theme/dark.json': { ink: { $type: 'color', $value: srgb(1, 1, 1) } } },
    ))
    expect(made.problems).toEqual([])
    expect(made.tokens.map(({ name, value, modes }) => [name, value, modes])).toEqual([
      ['--size-small', '4px', {}], ['--size-large', '16px', { 'beta=true': '99px' }], ['--ink', '#0000ff', { dark: '#ffffff', 'theme=light-high-contrast': '#ff0000' }],
    ])
  })
  it('says which file it misses, and what it may not name', () => {
    const made = fromDtcg(files({ version: '2025.10', sets: { a: { sources: [{ $ref: 'gone.json' }, { $ref: '#/modifiers/m' }, { $ref: 'https://example.com/a.json' }] } }, modifiers: { m: { contexts: {} } }, resolutionOrder: [{ $ref: '#/sets/a' }, { $ref: '#/modifiers/m' }, { $ref: '#/sets/a' }, { $ref: '#/sets/none' }] }, {}))
    expect(said(made)).toEqual(['a names gone.json, which is not among the files: bring it too', 'a names #/modifiers/m, which only the resolution order may', 'a names https://example.com/a.json: nothing is fetched, so bring that file too', 'm has no contexts', 'resolutionOrder has a twice', 'resolutionOrder names #/sets/none, which is not there'])
  })
})

it('names go into groups where several share a part, and come back', () => {
  const names = ['--accent', '--accent-text', '--color-blue-500', '--color-blue-600', '--color-white', '--line-height-tight', '--text-sm--line-height', '--a']
  const paths = pathsOf(names)
  expect([...paths.values()].map((path) => path.join('.'))).toEqual(['accent.$root', 'accent.text', 'color.blue.500', 'color.blue.600', 'color.white', 'line-height-tight', 'text-sm--line-height', 'a'])
  expect([...paths.values()].map(nameFor)).toEqual(names)
})

const SHEET = `:root {
  --white: #fff; /* Paper */
  --blue: #2F5FD0;
  --accent: var(--blue); /* What can be pressed */
  --accent-text: white;
  --old: rgba(47, 95, 208, 0.5); /* @deprecated use --accent */
  --gone: hsl(210 40% 50% / 20%); /* Not any more @deprecated */
  --bare: 222 84% 5%;
  --bare-2: var(--bare);
  --wide: oklch(70% 0.1 200);
  --p3: color(display-p3 1 0 0);
  --mix: color-mix(in oklab, var(--accent) 20%, white);
  --none: hsl(none 0% 100%);
  --space-1: 4px;
  --space-2: calc(var(--space-1) * 2);
  --space-0: 0;
  --radius: 0.625rem;
  --radius-sm: calc(var(--radius) - 4px);
  --radius-full: 50%;
  --text-fluid: clamp(1rem, 2vw + 0.5rem, 2rem);
  --text-em: 1.25em;
  --font-sans: Inter, "Segoe UI", system-ui, sans-serif;
  --font-odd: 'Old Face';
  --weight: 650;
  --line: 1.5;
  --line-height-px: 24px;
  --quick: 200ms;
  --slow: 1.5s;
  --ease-out: cubic-bezier(0.2, 0, 0, 1);
  --ease-in: ease-in;
  --ease-steps: steps(4, end);
  --shadow-1: 0 1px 2px rgb(0 0 0 / 0.1);
  --shadow-2: 0 1px 2px var(--accent), inset 0 0 0 1px #0001;
  --shadow-3: var(--shadow-1), 0 0 1px red;
  --shadow-none: none;
  --sky: linear-gradient(180deg, var(--accent), #fff 80%);
  --round: radial-gradient(circle at top, red 0, blue);
  --picture: url("assets/a.png");
  --edge: 1px solid var(--accent);
  --move: 200ms ease-out;
  --move-2: opacity 200ms var(--ease-out) 50ms;
  --type-title: 650 28px/1.2 var(--font-sans); /* The name of a page */
  --type-title-tracking: -0.01em;
  --type-title-case: uppercase;
  --type-body: 400 1rem/24px var(--font-sans);
  --z-top: 100;
  --ratio: 16 / 9;
  --Odd_Name: 3px;
}
@media (prefers-color-scheme: dark) { :root { --white: #111; --accent: #88aaff; --shadow-1: none; } }
:root[data-density="compact"] { --space-1: 2px; --type-title: 650 20px/1.1 var(--font-sans); --type-title-tracking: 0; }
:root[data-theme="ocean"] { --accent: teal; --ease-steps: steps(2); }
@media (prefers-color-scheme: dark) { :root[data-theme="ocean"] { --accent: aqua; } }
`

describe('a board’s tokens', () => {
  it.each(['one', 'files'])('come back from %s as they were, every value, in every mode, with its words', (form) => {
    const { files } = toDtcg(readCss(SHEET), { title: 'My shop', form })
    expect(files.map(({ name }) => name)).toEqual(form === 'one' ? ['my-shop.resolver.json'] : ['my-shop.resolver.json', 'base.tokens.json', 'scheme-dark.tokens.json', 'density-compact.tokens.json', 'theme-ocean.tokens.json'])
    const made = fromDtcg(files)
    expect(made.problems).toEqual([])
    expect(back(made)).toEqual(all(SHEET))
  })
  it('are a plain file without modes, that others can read', () => {
    const { files, left } = toDtcg(readCss(':root { --accent: #2f5fd0; --accent-text: var(--paper); --paper: oklch(0.98 0 0); --gap: 1rem; --fluid: clamp(8px, 2vw, 20px); --z: a b }'), { title: 'Shop' })
    expect(files.map(({ name }) => name)).toEqual(['shop.tokens.json'])
    expect(JSON.parse(files[0].text)).toEqual({
      accent: { $root: { $type: 'color', $value: { colorSpace: 'srgb', components: [0.18431, 0.37255, 0.81569], hex: '#2f5fd0' } }, text: { $type: 'color', $value: '{paper}' } },
      paper: { $type: 'color', $value: { colorSpace: 'oklch', components: [0.98, 0, 0], hex: '#f8f8f8' } },
      gap: { $type: 'dimension', $value: { value: 1, unit: 'rem' } },
      fluid: { $type: 'dimension', $value: { value: 20, unit: 'px' }, $extensions: { [VENDOR]: { css: 'clamp(8px, 2vw, 20px)' } } },
      $extensions: { [VENDOR]: { tokens: [{ name: '--z', value: 'a b' }] } },
    })
    expect(left).toEqual(['--z'])
  })
  it('take what somebody else changed in the file over what they said before', () => {
    const { files: [file] } = toDtcg(readCss(':root { --a: clamp(8px, 2vw, 20px); --type-a: 400 16px/1.5 serif; --type-a-tracking: 0.1em; --b: rgb(1 2 3) }'))
    const tree = JSON.parse(file.text)
    tree.a.$value.value = 12
    tree['type-a'].$value.letterSpacing.value = 2
    const made = values(read(tree))
    expect(made).toEqual({ '--a': '12px', '--type-a': '400 16px/1.5 serif', '--type-a-tracking': '2px', '--b': 'rgb(1 2 3)' })
  })
  it('for Figma are a file for each mode, with every variable in it, in hex and px and with one typeface', () => {
    const { files, left } = toDtcg(readCss(SHEET), { title: 'Shop', form: 'figma' })
    expect(files.map(({ name }) => name)).toEqual(['shop.light.tokens.json', 'shop.dark.tokens.json', 'shop.density-compact.tokens.json', 'shop.theme-ocean.tokens.json'])
    const [light, dark, compact] = files.map(({ text }) => JSON.parse(text))
    expect(light.white.$value).toEqual({ colorSpace: 'srgb', components: [1, 1, 1], hex: '#ffffff' })
    expect(dark.white.$value.hex).toBe('#111111')
    expect(light.accent.$root.$value).toBe('{blue}')
    expect(dark.accent.$root.$value.hex).toBe('#88aaff')
    expect(light.wide.$value).toMatchObject({ colorSpace: 'srgb', hex: expect.stringMatching(/^#[\da-f]{6}$/) })
    expect(light.radius.$root.$value).toEqual(px(10))
    expect(light.space['2'].$value).toEqual(px(8))
    expect(compact.space['2'].$value).toEqual(px(4))
    expect(light.font.sans.$value).toBe('Inter')
    expect(JSON.stringify(files)).not.toContain('$extensions')
    expect(left).toEqual(expect.arrayContaining(['--shadow-1', '--sky', '--type-title', '--radius-full']))
    expect(new Set(files.map(({ text }) => Object.keys(JSON.parse(text)).join())).size).toBe(1)
    expect(values(fromDtcg(files))['--white']).toBe('#ffffff')
    expect(fromDtcg(files).tokens.find(({ name }) => name === '--white').modes.dark).toBe('#111111')
  })
})

it('what Tokens Studio writes is read, its sets as one and a dark one as the dark', () => {
  const text = JSON.stringify({
    core: { blue: { value: '#2f5fd0', type: 'color', description: 'The brand' }, base: { value: '8', type: 'spacing' }, large: { value: '{base} * 2', type: 'spacing' }, bold: { value: 'Semi Bold', type: 'fontWeights' }, tight: { value: '120%', type: 'lineHeights' }, sans: { value: 'Inter', type: 'fontFamilies' } },
    light: { accent: { value: '{blue}', type: 'color' } },
    dark: { accent: { value: '#88aaff', type: 'color' } },
    more: { title: { value: { fontFamily: '{sans}', fontWeight: '{bold}', fontSize: '28', lineHeight: '{tight}', letterSpacing: '-1%' }, type: 'typography' }, card: { value: { x: 0, y: 2, blur: 4, spread: 0, color: '{blue}', type: 'dropShadow' }, type: 'boxShadow' }, box: { value: { a: 1 }, type: 'composition' } },
    $metadata: { tokenSetOrder: ['core', 'light', 'dark', 'more'] },
  })
  const made = fromDtcg([{ name: 'tokens.json', text }])
  expect(values(made)).toEqual({ '--blue': '#2f5fd0', '--base': '8px', '--large': 'calc(var(--base) * 2)', '--bold': '600', '--tight': '1.2', '--sans': 'Inter', '--accent': 'var(--blue)', '--title': 'var(--bold) 28px/var(--tight) var(--sans)', '--card': '0 2px 4px var(--blue)' })
  expect(made.tokens.find(({ name }) => name === '--accent').modes).toEqual({ dark: '#88aaff' })
  expect(said(made)).toEqual(['box is of the type composition, which has no place in a sheet of tokens'])
})

it('a file with words or a comma too many in it is read, and one that is none says why', () => {
  expect(values(fromDtcg([{ name: 'a.json', text: '{ "a": { "$type": "color", /* red */ "$value": "#f00", }, // yes\n }' }]))).toEqual({ '--a': '#f00' })
  expect(() => fromDtcg([{ name: 'a.json', text: 'hello' }])).toThrow('a.json does not read')
  expect(() => fromDtcg([{ name: 'a.json', text: '[]' }])).toThrow('a.json holds no tokens')
})
