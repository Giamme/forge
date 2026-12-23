// A copy beside what it is a copy of: whose id it has, and what dresses it by that.
import { expect, it } from 'vitest'
import { copyOf } from '../../../internal/extensions/builtin/design/doc/edit.js'
import { copy, paste } from '../../../internal/extensions/builtin/design/view/clipboard.js'
import { studioOf } from './drawn-frame.js'

const flat = (text) => text.replace(/\s+/g, ' ')
async function copied(body, css, name, times = 1) {
  const on = await studioOf({ home: [body, css] })
  for (let i = 0; i < times; i++) await on.board.change('Copy', 'You', (draft) => copyOf(draft, 'frames/home.html', [on.key(name)]))
  return flat(await on.text())
}

it('goes without the id where nothing needs one', async () => {
  const page = await copied('<section id="fares" aria-label="Fares"><h2 id="fares-title">Fares</h2></section><a href="#fares">See them</a>', '', 'fares')
  expect(page).toMatch(/<\/section>\s*<section aria-label="Fares"><h2>Fares<\/h2><\/section>/)
})

it('looks as the first one does, when a rule dresses that by its id', async () => {
  const css = '      #hero { color: red; }\n      .big, #hero > #title:hover { margin: 0; }\n      a[href="#hero"] { color: blue; }\n'
  const page = await copied('<section id="hero"><h1 id="title">Hi</h1><p id="more">More</p></section>', css, 'hero')
  expect(page).toContain('#hero, #hero-2 { color: red; } .big, #hero > #title:hover, #hero-2 > #title-2:hover { margin: 0; } a[href="#hero"] { color: blue; }')
  expect(page).toMatch(/<section id="hero-2"><h1 id="title-2">Hi<\/h1><p>More<\/p><\/section>/)
})

it('counts on, and has nobody else’s', async () => {
  expect(await copied('<p id="step-1">One</p><p id="step-2">Two</p>', '      #step-1 { margin: 0; }\n', 'step-1', 2)).toContain('#step-1, #step-3, #step-4 { margin: 0; }')
})

it('points at what it holds itself: the label of its field, the paint of its drawing', async () => {
  const body = `<form id="f"><label for="name">Name</label><input id="name" aria-describedby="hint tip"><p id="hint">As on your card</p><svg><defs><linearGradient id="sky"></linearGradient></defs><path fill="url(#sky)" style="stroke: url(#sky)"></path><use href="#sun"></use></svg></form><svg><circle id="sun"></circle></svg>`
  const page = await copied(body, '', 'f')
  expect(page).toContain('<form><label for="name-2">Name</label><input id="name-2" aria-describedby="hint-2 tip"><p id="hint-2">As on your card</p>')
  expect(page).toContain('<linearGradient id="sky-2"></linearGradient></defs><path fill="url(#sky-2)" style="stroke: url(#sky-2)"></path><use href="#sun"></use>')
})

it('pasted beside the first one, too; one that was cut keeps its own', async () => {
  const on = await studioOf({ home: ['<section id="hero">Hi</section>', '      #hero { color: red; }\n'] })
  on.pick(['hero'])
  copy(on.studio)
  await paste(on.studio)
  expect(flat(await on.text())).toMatch(/#hero, #hero-2 { color: red; }.*<section id="hero">Hi<\/section>\s*<section id="hero-2">Hi<\/section>/)
  await on.board.change('Cut', 'You', (draft) => draft.edit('frames/home.html', [{ start: draft.text('frames/home.html').indexOf('<section id="hero">'), end: draft.text('frames/home.html').indexOf('<section id="hero-2">'), text: '' }]))
  await paste(on.studio)
  expect(flat(await on.text())).toContain('<section id="hero">Hi</section>')
})
