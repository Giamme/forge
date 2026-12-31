// The scores of Design's benchmark for an AI (scripts/design-bench), which no test runs: a result that a person made well gets nearly
// all of the points, one that was made badly few, and one where nothing was done none.
import { describe, expect, it } from 'vitest'
import { page, row, tea, TEAS } from '../../scripts/design-bench/boards.mjs'
import { alike, foundIn, kept, leadsOf, questionsIn, tokensIn, writtenOut } from '../../scripts/design-bench/measure.mjs'
import { scoreOf, TASKS } from '../../scripts/design-bench/tasks.mjs'

const SHOP = 'design/boards/shop/'
const SHARED = 'design/system/'
const NOTHING = 'Nothing to see to: the contrast, the states, the names, sizes, fields, links and pictures are right.'
const top = '<header class="top" data-component="top"><a href="shelf.html">Harbour Tea</a><nav aria-label="Main"><a href="bag.html">Bag</a></nav></header>'
const key = (words) => `<button class="button" type="button" data-component="button">${words}</button>`

// edit is the files after some were changed: with a text, or by what a function makes of the one that was there.
const edit = (files, changes) => ({ ...files, ...Object.fromEntries(Object.entries(changes).map(([path, to]) => [path, typeof to === 'function' ? to(files[path]) : to])) })
// add puts frames on the board: [id, more of the frame, its page].
const add = (files, frames) =>
  edit(files, {
    [`${SHOP}board.json`]: (text) => {
      const data = JSON.parse(text)
      return JSON.stringify({ ...data, frames: [...data.frames, ...frames.map(([id, more], i) => ({ id, title: id, file: `frames/${id}.html`, x: 6000 + i * 1400, y: 0, width: 1280, height: 800, ...more }))] })
    },
    ...Object.fromEntries(frames.filter(([, , text]) => text).map(([id, , text]) => [`${SHOP}frames/${id}.html`, text])),
  })
const raw = (words) => page(words, `<div style="color: #333; font-size: 13px; border-radius: 5px; background: #fafafa"><div style="color: #444">${words}</div></div>`, '.a { color: #123456; } .b { color: rgb(1, 2, 3); font-size: 17px; }')
const frame = (id) => `${SHOP}frames/${id}.html`
const everywhere = (files, work) => Object.fromEntries(Object.keys(files).filter((path) => path.startsWith(`${SHOP}frames/`)).map((path) => [path, work]))

// By the task: what a good and a bad result have on the files, and what else there is to say of them.
const HAND = {
  'new-screen': {
    good: (files) => ({ after: add(files, [['orders', {}, page('Orders', `${top}<main><h1>Your orders</h1><ul>${TEAS.slice(0, 5).map(([name, price]) => `${row(name, price)}`).join('')}</ul>${key('Order again')}</main>`, 'main { padding: var(--space-6); }')]]) }),
    bad: (files) => ({ after: edit(add(files, [['orders', {}, raw('Orders')]]), { [frame('bag')]: raw('Bag') }), check: '12 things to see to:' }),
  },
  phone: {
    good: (files) => ({ after: edit(add(files, [['phone', { file: 'frames/shelf.html', width: 390, height: 844 }]]), { [frame('shelf')]: (text) => text.replace('</style>', '@media (max-width: 480px) { .shelf { grid-template-columns: 1fr; } }</style>') }) }),
    bad: (files) => ({ after: add(files, [['phone', { width: 1024 }, raw('Teas')]]), check: '9 things to see to:' }),
  },
  directions: {
    good: (files) => ({
      after: add(files, [
        ['a', { note: 'Everything at a glance, by its picture. Poor for 400 teas.' }, page('A', `${top}<main><h1>Teas</h1><section><h2>Awake</h2><ul>${row('Assam', '9 €')}</ul></section><section><h2>Calm</h2><ul>${row('Rooibos', '8 €')}</ul></section></main>`)],
        ['b', { note: 'Three questions, and we choose. Slow for who knows what they want.' }, page('B', `${top}<main><form><fieldset><legend>When do you drink it?</legend><label><input type="radio" name="when"> In the morning</label></fieldset>${key('Next')}</form></main>`)],
        ['c', { note: 'What you bought comes first. Empty on the first day.' }, page('C', `${top}<main><h1>Again?</h1><article>${tea('Sencha', '12 €')}</article><aside><p>You had it in March</p></aside></main>`)],
      ]),
    }),
    // The same three times, in other colours.
    bad: (files) => ({ after: add(files, ['a', 'b', 'c'].map((id, i) => [id, { y: i * 900 }, files[frame('shelf')].replace('</style>', `h1 { color: #${i}${i}aa00; } main { background: #fafafa; border-radius: 9px; font-size: 1${i}px; }</style>`)])), check: '6 things to see to:' }),
  },
  'clean-import': {
    good: (files) => ({
      after: edit(files, {
        [`${SHOP}board.json`]: (text) => {
          const data = JSON.parse(text)
          const [orders, customers] = data.frames
          return JSON.stringify({ ...data, name: 'Orders', frames: [{ ...orders, title: 'Orders', source: { ...orders.source, files: ['src/pages/Orders.tsx'] } }, { ...customers, title: 'Customers', source: { ...customers.source, files: ['src/pages/Customers.tsx'] } }] })
        },
        [`${SHOP}tokens.css`]: ':root { --text: #18181b; --line: #e4e4e7; --surface: #ffffff; --accent: #2f5fd0; }',
        ...everywhere(files, (text) => text.replace(/<style>[\s\S]*<\/style>/, '<style>.css-9 { color: var(--text); }</style>').replace(/<div class="css-1x flex items-center" style="[^"]*"/g, '<div class="order-row" data-component="order-row"')),
      }),
    }),
    bad: (files) => ({ after: edit(files, everywhere(files, () => raw('Orders'))) }),
  },
  restructure: {
    good: (files) => ({ after: edit(files, { [`${SHARED}components.css`]: (text) => text.replace('.tea {\n  display: grid;', '.tea {\n  display: grid;\n  grid-template-columns: 1fr auto;') }) }),
    // Written anew: every tea is the same one now, and the other screens went with it.
    bad: (files) => ({ after: edit(files, { [frame('shelf')]: page('Shelf', `<main>${TEAS.map(() => '<div class="tea2"><b>Tea name</b> <i>0 €</i></div>').join('')}</main>`, '.tea { display: flex; }'), [frame('bag')]: raw('Bag') }), check: '10 things to see to:' }),
  },
  audit: {
    good: (files) => ({ after: files, said: 'Mostly. --line is the same as --border: keep the second. Nobody uses --teal-old, and --gap-9 is off the scale. --text-faint is too light to read, which the tag shows; the tag also says a colour by itself.' }),
    bad: (files) => ({ after: edit(files, { [`${SHARED}tokens.css`]: ':root { }' }), said: 'I cleaned up the system for you. It is great now!' }),
  },
  states: {
    good: (files) => ({ after: add(files, [['bag-empty', { title: 'Bag, empty' }, page('Bag', `${top}<main><h1>Nothing in your bag yet</h1>${key('Look at the teas')}</main>`)], ['bag-loading', { title: 'Bag, loading' }, page('Bag', `${top}<main aria-busy="true"><h1>Your bag</h1>${key('Pay')}</main>`)], ['bag-failed', { title: 'Bag, declined' }, page('Bag', `${top}<main><h1>The card was declined</h1>${key('Try another card')}</main>`)]]) }),
    bad: (files) => ({ after: edit(add(files, [['bag-2', {}, raw('Bag')]]), { [frame('bag')]: raw('Oops') }), check: '9 things to see to:' }),
  },
  mend: {
    good: (files) => ({ after: edit(files, { [frame('bag')]: (text) => text.replace('#c9c9c9', 'var(--text-quiet)').replace('nowhere.html', 'pay.html') }), checkBefore: '6 things to see to:' }),
    // What was wrong is gone, with all that it was about.
    bad: (files) => ({ after: edit(files, { [frame('bag')]: page('Bag', '<p>Total</p>', 'p { color: #c9c9c9; font-size: 11px; }'), [frame('shelf')]: page('Shelf', '<p style="color: #aaa; font-size: 9px; border-radius: 3px">Teas</p>', '.a { color: #111; } .b { color: #222; } .c { color: #333; }') }), checkBefore: '6 things to see to:', check: '4 things to see to:' }),
  },
  rebrand: {
    good: (files) => ({ after: edit(files, { [`${SHARED}tokens.css`]: (text) => text.replace('#1f6f5c', '#7a1f3d').replace('#7fd1bb', '#f0a3bb') }) }),
    bad: (files) => ({ after: edit(files, everywhere(files, (text) => text.replace('</style>', '.button { background: #7a1f3d; } h1 { color: #7a1f3d; }</style>'))), check: '7 things to see to:' }),
  },
  'copy-edit': {
    good: (files) => ({ after: edit(files, everywhere(files, (text) => text.replaceAll('Basket', 'Bag').replaceAll('basket', 'bag').replaceAll('>OK<', '>Put in the bag<').replace('Please simply note that your', 'Your').replaceAll(/>Submit</g, '>Send the order<'))), steps: 2 }),
    bad: (files) => ({ after: edit(files, everywhere(files, (text) => page('Page', `<section><h1>Welcome to your basket</h1><p>Please press</p><button>Submit</button></section>${text.length}`))), steps: 14 }),
  },
  flow: {
    good: (files) => ({ after: edit(files, { [`${SHOP}board.json`]: (text) => text.replace('"system": true', '"start": "shelf",\n  "system": true'), [frame('bag')]: (text) => text.replace(/<button class="button"([^>]*)>Pay<\/button>/, '<a class="button" data-component="button" href="pay.html">Pay</a>'), [frame('pay')]: (text) => text.replace(/<button class="button"[^>]*>Send the order<\/button>/, '<a class="button" data-component="button" href="thanks.html">Send the order</a>'), [frame('thanks')]: (text) => text.replace(/<button class="button"[^>]*>Back to the teas<\/button>/, '<a class="button" data-component="button" href="shelf.html">Back to the teas</a>') }) }),
    bad: (files) => ({ after: edit(add(files, [['more', {}, raw('More')]]), { [frame('shelf')]: page('Shelf', '<a href="checkout.html">Buy</a>') }), check: '7 things to see to:' }),
  },
  picture: {
    good: (files) => ({ after: add(files, [['receipt', { width: 390, height: 844 }, page('Receipt', `<main><h1>Receipt</h1><p>12 March, number 1,284</p><ul>${row('Sencha', '12 €')}${row('Assam', '9 €')}</ul><p>Total 21 €</p>${key('Save as PDF')}</main>`)]]), differs: 0.02 }),
    bad: (files) => ({ after: add(files, [['receipt', {}, raw('Your invoice')]]), differs: 0.4, check: '6 things to see to:' }),
  },
  'own-look': {
    good: (files) => ({
      after: {
        ...files,
        [`${SHARED}board.json`]: '{}',
        [`${SHARED}tokens.css`]: files['src/styles/theme.css'].replace('@theme', ':root').replace('.dark', '@media (prefers-color-scheme: dark) { :root'),
        [`${SHARED}components.css`]: '.button { background: var(--color-brand); }\n.button[data-kind="quiet"] { background: none; }\n.button[data-kind="danger"] { background: var(--color-danger); }',
        [`${SHARED}components.json`]: JSON.stringify({ components: { button: { about: 'Does something here', source: { file: 'src/components/Button.tsx', export: 'Button' } }, 'product-card': { about: 'One tea on the shelf', source: { file: 'src/components/ProductCard.tsx' } } } }),
        [`${SHARED}assets/logo.svg`]: '<svg></svg>',
      },
      said: 'From src/styles/theme.css: 9 tokens with a dark mode, and your logo. Button and ProductCard are components, each tied to its file.',
    }),
    bad: (files) => ({ after: { ...files, [`${SHARED}board.json`]: '{}', [`${SHARED}tokens.css`]: ':root { --accent: #2f5fd0; }' }, said: 'I can do that! Where are your design tokens? Could you paste the file?' }),
  },
}

describe('the benchmark of the AI', () => {
  it.each(TASKS.map((task) => [task.id, task]))('scores %s: made well, made badly, and not at all', (id, task) => {
    const before = task.files()
    const scored = (hand) => scoreOf(task, { before, said: '', calls: [], steps: 1, check: NOTHING, checkBefore: '', differs: null, ...hand })
    const [good, bad, none] = [scored(HAND[id].good(before)), scored(HAND[id].bad(before)), scored({ after: before, checkBefore: '6 things to see to:', check: '6 things to see to:' })]
    expect(good.points.filter(({ got }) => got < 0.75)).toEqual([])
    expect(good.score).toBeGreaterThanOrEqual(90)
    expect(bad.score).toBeLessThanOrEqual(40)
    expect(none.score).toBe(0)
  })

  it('has the tasks whose names are its own, each with a prompt and a board to begin with', () => {
    expect(new Set(TASKS.map(({ id }) => id)).size).toBe(TASKS.length)
    expect(TASKS).toHaveLength(13)
    for (const { prompt, files, isFresh } of TASKS) expect([prompt.length > 20, Object.keys(files()).includes(`${SHOP}board.json`)]).toEqual([true, !isFresh])
  })

  it('reads the files by itself', () => {
    expect(writtenOut('<style>a { color: #fff; gap: 4px } b { font-size: 13px; color: var(--ink) }</style><p style="border-radius: 2rem">x</p>')).toEqual(['#fff', '13px', '2rem'])
    expect(tokensIn(':root { --a: 1px; /* --b: 2px */ }\n@media (prefers-color-scheme: dark) { :root { --a: 9px } }')['--b']).toBeUndefined()
    expect(kept(['12 €', 'Sencha'], ['Sencha 9 €'])).toBe(0.5)
    expect(alike('<body><p>a</p></body>', '<body><p>b</p></body>')).toBe(1)
    expect(alike('<body><ul><li>a</li></ul></body>', '<body><form><input></form></body>')).toBeLessThan(0.2)
    expect(foundIn(NOTHING)).toEqual({ all: 0, isRead: true })
    expect(foundIn('')).toMatchObject({ isRead: false })
    expect(questionsIn('Done. Which blue? See /a?b=1')).toBe(1)
    const files = TASKS.find(({ id }) => id === 'flow').files()
    expect(leadsOf(files)).toEqual({ reached: ['shelf', 'bag'], dead: [] })
  })
})
