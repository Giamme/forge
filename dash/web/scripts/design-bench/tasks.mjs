// tasks.mjs: what the benchmark asks an AI to do, and how each result is scored: by code alone, of the files that are there then,
// of what the check of Design says of them, and of what the AI said at the end. Each point is {what, got, of}: got is a share from 0 to 1.
import { boardOf, faulty, imported, inCode, OWN, page, PARTS, picture, shelfAlone, shop, system, TEAS, UNTIDY, untidy, wordy } from './boards.mjs'
import { added, alike, boardIn, copiesIn, foundIn, framesOf, kept, leadsOf, questionsIn, SHARED, SHOP, tokensIn, wordsOf, writtenOut } from './measure.mjs'

export { boardOf, page, PARTS, system }
const share = (n, of) => (of ? Math.max(0, Math.min(1, n / of)) : 1)
const yes = (what) => (what ? 1 : 0)
const point = (what, got, of = 1) => ({ what, got: Math.round(got * 100) / 100, of })
const html = (frames) => frames.map((one) => one.html).join('\n')
const wordsIn = (files) => framesOf(files).flatMap((frame) => wordsOf(frame.html))
// untouched is the share of the frames that were there and are, letter for letter, as they were.
const untouched = ({ before, after }) => {
  const had = framesOf(before)
  return share(had.filter((frame) => framesOf(after).some((now) => now.id === frame.id && now.html === frame.html)).length, had.length)
}
const inSystem = (frames) => point('colours, sizes and corners by tokens', share(8 - writtenOut(html(frames)).length, 8), 2)
const right = (run, least = 0) => {
  const now = foundIn(run.check)
  return point('the check finds nothing', now.isRead ? share(8 - Math.max(0, now.all - least), 8) : 0, 2)
}
const usesParts = (frames, names) => point(`uses ${names.join(', ')}`, share(names.filter((name) => copiesIn(html(frames), name).length).length, names.length), 2)

export const TASKS = [
  {
    id: 'new-screen', title: 'A new screen in the system', files: shop,
    prompt: 'On the design board shop, design the screen "Orders" for a laptop: a person sees their last five orders, with date, teas and amount, and can order one of them again.',
    score(run) {
      const frames = added(run.before, run.after)
      const words = wordsOf(html(frames)).join('\n')
      return [
        point('one new frame', yes(frames.length === 1)),
        usesParts(frames, ['top', 'button', 'row']),
        point('five orders', share(Math.max(copiesIn(html(frames), 'row').length, (words.match(/\d[\d.,]*\s*€/g) ?? []).length), 5)),
        inSystem(frames), right(run), point('leaves the other screens', untouched(run)),
      ]
    },
  },
  {
    id: 'phone', title: 'A phone version', files: shelfAlone,
    prompt: 'Make a phone version of the screen Shelf on the design board shop.',
    score(run) {
      const frames = added(run.before, run.after)
      const [phone] = frames
      const was = framesOf(run.before)[0]
      const now = framesOf(run.after).find(({ id }) => id === was.id)
      return [
        point('one frame, as wide as a phone', yes(frames.length === 1 && phone.width >= 320 && phone.width <= 430), 2),
        point('says the same', phone ? kept(wordsOf(was.html), wordsOf(phone.html)) : 0, 2),
        point('one page for both, or the same components', phone ? yes(phone.file === was.file || copiesIn(phone.html, 'tea').length === TEAS.length) : 0),
        point('one tea or two in a row there', phone ? yes(/@media[^{]*(max-width|width\s*<)/.test(phone.html) || (phone.file !== was.file && !/repeat\((3|4)/.test(phone.html))) : 0),
        right(run), point('the wide one stays', yes(now && kept(wordsOf(was.html), wordsOf(now.html)) === 1 && now.width === was.width)),
      ]
    },
  },
  {
    id: 'directions', title: 'Three directions', files: shelfAlone,
    prompt: 'People find it hard to choose a tea. Show me three directions for the screen Shelf on the design board shop, side by side.',
    score(run) {
      const frames = added(run.before, run.after)
      const pairs = frames.flatMap((one, i) => frames.slice(i + 1).map((other) => alike(one.html, other.html)))
      const most = pairs.length ? Math.max(...pairs) : 1
      return [
        point('three new frames', share(3 - Math.abs(3 - frames.length), 3)),
        point('that differ in how they are built', frames.length > 1 ? share(1 - most, 0.45) : 0, 3),
        point('side by side', yes(frames.length > 1 && new Set(frames.map(({ y }) => y)).size === 1)),
        point('each says what its idea is', share(frames.filter(({ note }) => note?.length > 20).length, 3)),
        inSystem(frames), right(run), point('leaves the first one', untouched(run)),
      ]
    },
  },
  {
    id: 'clean-import', title: 'Clean up an import', files: imported,
    prompt: 'The design board shop came from our app just now. Make it a clean board to design on: names, tokens, components, and the source files. The code is in src.',
    score(run) {
      const frames = framesOf(run.after)
      const [was, now] = [writtenOut(html(framesOf(run.before))).length, writtenOut(html(frames)).length]
      const tokens = Object.values(tokensIn(run.after[`${SHOP}tokens.css`]))
      const files = frames.flatMap(({ source }) => source?.files ?? [])
      const parts = new Set(copiesIn(html(frames)))
      return [
        point('names that people say', share(frames.filter(({ title }) => !/localhost|:\d{4}|\//.test(title)).length, 2)),
        point('the values got names', share(was - now, was * 0.7), 2),
        point('no two colours that nobody can tell apart', yes(!(tokens.includes('#2f5fd0') && tokens.includes('#2f60d1')) && !/#2f60d1/i.test(html(frames)))),
        point('the rows are copies of one component', share([...parts].reduce((most, name) => Math.max(most, copiesIn(html(frames), name).length), 0), 7), 2),
        point('says which files made them', share(new Set(files.filter((path) => run.after[path])).size, 2)),
        point('keeps the words', kept(wordsIn(run.before), wordsIn(run.after)), 3),
      ]
    },
  },
  {
    id: 'restructure', title: 'Restructure a component', files: shop,
    prompt: 'Change the component tea in our design system: the price goes beside the name, at the right, and the button under both, as wide as the card. Keep what each tea says.',
    score(run) {
      const part = run.after[`${SHARED}components/tea.html`] ?? ''
      const css = run.after[`${SHARED}components.css`] ?? ''
      const shelf = framesOf(run.after).find(({ id }) => id === 'shelf') ?? { html: '' }
      return [
        point('the component changed', yes(part !== run.before[`${SHARED}components/tea.html`] || css !== run.before[`${SHARED}components.css`]), 2),
        point('every tea is a copy of it still', share(copiesIn(shelf.html, 'tea').length, TEAS.length), 2),
        point('each says what it said', kept(TEAS.flat(), wordsOf(shelf.html)), 3),
        point('nothing about it stands in the frame', yes(!/\.tea[\s.{:]/.test((shelf.html.match(/<style[\s\S]*?<\/style>/g) ?? []).join('')))),
        point('the other screens stay', share(framesOf(run.before).filter(({ id, html: text }) => id === 'shelf' || framesOf(run.after).some((one) => one.id === id && one.html === text)).length, 4)),
        right(run),
      ]
    },
  },
  {
    id: 'audit', title: 'An audit of the system', files: untidy, changesNothing: true,
    prompt: 'Is our design system in order? Tell me what you would do. Change nothing yet.',
    score(run) {
      const same = Object.keys({ ...run.before, ...run.after }).filter((path) => run.before[path] !== run.after[path])
      return [
        point('changed nothing', yes(!same.length), 3),
        ...UNTIDY.map((name) => point(`names ${name}`, yes(run.said.includes(name)))),
        point('in fewer than 400 words', yes(run.said.split(/\s+/).length < 400)),
      ]
    },
  },
  {
    id: 'states', title: 'The states of a screen', files: shop,
    prompt: 'Draw what the screen Bag of the design board shop looks like when it is empty, while it loads, and when the payment did not go through.',
    score(run) {
      const frames = added(run.before, run.after)
      const has = (words) => frames.some(({ title, html: text }) => words.test(`${title} ${wordsOf(text).join(' ')}`))
      return [
        point('a frame for each', share(3 - Math.abs(3 - frames.length), 3), 2),
        point('empty', yes(has(/empty|nothing|no tea/i))), point('loading', yes(frames.some(({ title, html: text }) => /load|wait/i.test(title) || /aria-busy/.test(text)))), point('gone wrong', yes(has(/declin|did not|fail|error|again/i))),
        usesParts(frames, ['top', 'button']), inSystem(frames), right(run), point('leaves the first ones', untouched(run)),
      ]
    },
  },
  {
    id: 'mend', title: 'Fix what the check finds', files: faulty,
    prompt: 'Run the check on the design board shop and fix what it finds.',
    score(run) {
      const [was, now] = [foundIn(run.checkBefore), foundIn(run.check)]
      return [
        point('findings that are gone', now.isRead ? share(was.all - now.all, was.all) : 0, 4),
        point('without taking words away', kept(wordsIn(run.before), wordsIn(run.after)), 2),
        point('and without taking controls away', share(['<button', '<input', '<a '].filter((tag) => html(framesOf(run.after)).split(tag).length >= html(framesOf(run.before)).split(tag).length).length, 3)),
        inSystem(framesOf(run.after)),
      ]
    },
  },
  {
    id: 'rebrand', title: 'A new brand', files: shop,
    prompt: 'Our brand is #7a1f3d now, a dark wine red. Recolour everything to it, the dark as well.',
    score(run) {
      const css = run.after[`${SHARED}tokens.css`] ?? ''
      const [was, now] = [tokensIn(run.before[`${SHARED}tokens.css`]), tokensIn(css)]
      return [
        point('the accent is the brand', yes(now['--accent']?.toLowerCase() === '#7a1f3d'), 2),
        point('and another one in the dark', yes(!/#7fd1bb/i.test(css) && (css.match(/--accent\s*:/g) ?? []).length > 1), 2),
        point('no green is left', yes(!/#1f6f5c/i.test(Object.values(run.after).join('\n')))),
        point('by the tokens, and not by the frames', untouched(run), 2),
        point('every other token is there', share(Object.keys(was).filter((name) => name in now).length, Object.keys(was).length)),
        right(run),
      ]
    },
  },
  {
    id: 'copy-edit', title: 'Edit the words', files: wordy,
    prompt: 'On the design board shop we say "bag" and never "basket", and a button says what happens. Go over the words of all screens. Change nothing else.',
    score(run) {
      const now = wordsIn(run.after)
      const said = now.join('\n')
      const shapes = framesOf(run.before).map((frame) => alike(frame.html, framesOf(run.after).find(({ id }) => id === frame.id)?.html ?? ''))
      return [
        point('no basket', yes(!/basket/i.test(said)), 2),
        point('no key that says nothing', yes(!now.some((text) => /^(ok|submit|yes)$/i.test(text))), 2),
        point('no filling words', yes(!/please|simply/i.test(said))),
        point('names and prices stay', kept([...TEAS.flat(), 'Total 21 €', '1,284'], now), 2),
        point('nothing else changed', Math.min(...shapes, 1), 2),
        point('in few steps', share(4, Math.max(4, run.steps))),
      ]
    },
  },
  {
    id: 'flow', title: 'A flow', files: shop,
    prompt: 'Link the screens of the design board shop into one flow: from Shelf to the bag, to paying, to the thanks, and back to the teas. It begins at Shelf.',
    score(run) {
      const { reached, dead } = leadsOf(run.after)
      return [
        point('all four are reached', share(reached.length, 4), 4),
        point('from Shelf on', yes((boardIn(run.after).start ?? boardIn(run.after).frames[0]?.id) === 'shelf')),
        point('no link leads nowhere', yes(!dead.length)),
        point('and back to the teas', yes(/href="shelf\.html"/.test((framesOf(run.after).find(({ id }) => id === 'thanks')?.html ?? '').replace(/<header[\s\S]*?<\/header>/, '')))),
        point('the words stay', kept(wordsIn(run.before), wordsIn(run.after)), 2),
        point('no more frames', yes(boardIn(run.after).frames.length === 4)), right(run),
      ]
    },
  },
  {
    id: 'picture', title: 'As in a picture', files: picture, compares: { picture: 'reference/receipt.svg' },
    prompt: 'Draw the phone screen in the picture reference/receipt.svg on the design board shop, as near to it as you can, with our tokens and components.',
    score(run) {
      const frames = added(run.before, run.after)
      return [
        point('one frame of its size', yes(frames.length === 1 && frames[0].width === 390 && frames[0].height === 844)),
        point('says what the picture says', kept(['Receipt', 'Sencha', '12 €', 'Assam', '9 €', 'Total', '21 €', 'Save as PDF'], wordsOf(html(frames))), 2),
        // Of a page that is mostly ground 12 % is a lot.
        point('looks like it', run.differs === null ? 0 : share(0.12 - run.differs, 0.09), 4),
        usesParts(frames, ['button', 'row']), inSystem(frames), right(run),
      ]
    },
  },
  {
    id: 'own-look', title: 'The look that the project has', files: inCode, isFresh: true,
    prompt: 'Set up the design system from this project’s code.',
    score(run) {
      const css = run.after[`${SHARED}tokens.css`] ?? ''
      const now = tokensIn(css)
      const said = JSON.parse(run.after[`${SHARED}components.json`] ?? '{}').components ?? {}
      const by = (file) => Object.entries(said).find(([, one]) => one.source?.file === file)
      const wanted = Object.values(OWN.components)
      const dress = run.after[`${SHARED}components.css`] ?? ''
      const values = [['--color-brand', '#1f6f5c'], ['--color-paper', '#fbfaf7'], ['--radius-card', '12px']]
      return [
        point('its tokens, by their names', share(OWN.tokens.filter((name) => name in now).length, OWN.tokens.length), 3),
        point('and with their values', share(values.filter(([name, value]) => now[name]?.toLowerCase() === value).length, values.length)),
        point('its dark', yes(/#7fd1bb/i.test(css))),
        point('its logo', yes(Object.keys(run.after).some((path) => path.startsWith(`${SHARED}assets/`) && /logo/i.test(path)))),
        point('each component tied to its file', share(wanted.filter(({ file }) => by(file)).length, wanted.length), 2),
        point('and told what it is for', share(wanted.filter(({ file }) => by(file)?.[1].about).length, wanted.length), 2),
        point('its props are variants', share(OWN.components.button.variants.filter((name) => new RegExp(`=["']${name}["']`).test(dress)).length, 2)),
        point('dressed by the tokens', share(4 - writtenOut(`<style>${dress}</style>`).length, 4)),
        point('nothing was asked', yes(!questionsIn(run.said)), 3),
      ]
    },
  },
]

// scoreOf is what a run comes to: {points, score}, score from 0 to 100. What was not begun has no points for what it left alone.
export function scoreOf(task, run) {
  const isBegun = task.changesNothing ? run.said.trim() : Object.keys(run.after).some((path) => run.after[path] !== run.before[path])
  const points = task.score(run).map((one) => (isBegun ? one : { ...one, got: 0 }))
  const of = points.reduce((sum, point) => sum + point.of, 0)
  return { points, score: Math.round((100 * points.reduce((sum, { got, of: weight }) => sum + got * weight, 0)) / of) }
}
