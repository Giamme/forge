// inspector.js: what is known of the thing that is picked: a part with its name, what it uses and what uses it; a road
// with the lines that make it; several parts and what joins them; and of nothing, the project itself with its layers
// and rules. Names, words, layers and rules are written here.
import { html, nothing, render } from '../~kit/html.js'
import { idFor } from '../map/book.js'
import { aboutOf, KINDS, labelOf, packOf, plainLabel, refOf, titleOf } from '../map/names.js'
import { brokenRules, layerOf, ruleWords } from '../map/rules.js'
import { languagesOf, OFFERS } from '../map/sorts.js'
import { wayBetween } from '../map/ways.js'
import { barest, percent, rangeWords, shareOf } from '../map/covered.js'
import { baseOf, dirOf } from '../read/resolve.js'
import { groupPane, pairs } from './group.js'
import { membersOf, whoseOf } from './members.js'
import { pictureOf } from './pictures.js'
import { reached, reachKey } from './reached.js'
import { specified, specsChanged } from './specs.js'
import { absent, atStop, overTime } from './story.js'
import { followKey, insideList, thingPane } from './thing.js'
import { runsIn } from '../read/coverage.js'
import { address, ago, broken, evidence, linesOf, mendKey, number, partKey, plural, sentence, shares, sizes, talkKey, unreadOf } from './words.js'

const FEW = 8
const PICTURE = /\.(?:png|jpe?g|gif|webp|avif|svg|ico)$/i

export class Inspector {
  constructor(studio, el) {
    this.studio = studio
    this.el = el
    this.wide = new Set()
  }
  fresh() {
    this.wide = new Set()
  }

  draw() {
    const { studio } = this
    if (!studio.atlas) return render(nothing, this.el)
    const { picked } = studio
    const road = studio.openRoad
    // On the way through a flow the function one stands at.
    const step = studio.openStep && studio.atlas.at(studio.openStep.to)
    const { shown, away } = studio.film
    const { talks } = studio
    if (talks.on && !talks.strayed) return render(talks.pane(), this.el)
    render(html`${talks.on ? talks.bar() : nothing}<div class="fd-scroll inspect">${road ? this.road(road) : picked.length > 1 ? this.several(picked) : picked.length && picked[0] !== '' ? this.part(picked[0]) : step ? this.part(step) : shown ? (away ? absent(this, away) : atStop(this)) : studio.compare ? this.comparison() : this.project()}</div>`, this.el)
    return undefined
  }

  // section is a titled part of the pane, with its count; it can be closed, and stays so.
  section(title, body, { count = 0, open = true, key = nothing } = {}) {
    return html`<details class="fd-section" ?open=${open}><summary>${title}<span class="fd-spacer"></span>${key}${count ? html`<fd-badge>${number(count)}</fd-badge>` : nothing}</summary>${body}</details>`
  }
  // some shows the first of a list, and the rest when it is asked for.
  some(name, all, draw, few = FEW) {
    const shown = this.wide.has(name) ? all : all.slice(0, few)
    return html`${shown.map(draw)}${all.length > shown.length ? html`<button type="button" class="more" @click=${() => { this.wide.add(name); this.studio.draw() }}>${all.length - shown.length} more</button>` : nothing}`
  }

  write(title, keys, value) {
    return this.studio.attempt(() => this.studio.say(title, [[keys, value]]))
  }

  // ---- one part

  part(id) {
    const { studio } = this
    const { atlas, readOnly, compare, history } = studio
    const part = atlas.get(id)
    if (part.outside) return this.outside(id, part)
    if (part.kind === 'thing') return thingPane(this, id)
    if (part.group) return groupPane(this, id)
    const said = atlas.said(id)
    const key = atlas.keyOf(id)
    const about = aboutOf(atlas, id)
    const file = part.kind === 'file'
    const layer = layerOf(atlas, id)
    const offers = this.offers(id)
    const findings = compare ? [] : studio.findings.filter((one) => one.parts.some((other) => atlas.holds(id, other)))
    const pack = packOf(atlas, id)
    const turns = history && (file ? (history.turns.get(id) ?? 0) : 0)
    const inner = file ? insideList(studio, id) : []
    const lines = linesOf(studio, part)
    return html`
      <header class="who">
        <button type="button" class="picture" aria-label="Choose its picture" data-tip="Choose its picture" ?disabled=${readOnly || file} @click=${(event) => studio.ask('icon', event.currentTarget, { id })}><fd-icon name=${pictureOf(atlas, id)} size="18"></fd-icon></button>
        ${studio.fields.field({ of: `name of ${key}`, label: 'Its name', kind: 'name', text: labelOf(atlas, id), title: labelOf(atlas, id), readOnly, keep: (said) => studio.say('Name a part', [[['parts', key, 'title'], said === plainLabel(atlas, id) ? undefined : said || undefined]]) })}
        <button type="button" class="where" title=${`${id}: copy it`} @click=${() => studio.copy(part.path)}>${broken(part.path)}</button>
      </header>
      <div class="pad">
        ${this.words(about, ['parts', key, 'about'], { said: said.about, name: 'What it is for', ask: `What is \`${id}\` for? Read it, then name and describe it on the map.` })}
        <p class="facts">${pack && pack !== labelOf(atlas, id) ? html`<span><fd-icon name="package" size="13"></fd-icon>${pack}</span>` : nothing}${file ? nothing : html`<span>${plural(part.files, 'file')}</span>`}${lines ? html`<span>${lines}</span>` : nothing}${turns ? html`<span title=${`Of the last ${history.commits} commits`}>changed ${turns === 1 ? 'once' : `${number(turns)} times`}</span>` : nothing}${this.covers(id)}</p>
        ${this.languages(part)}
        ${unreadOf(studio, id)}
        ${compare ? this.counts(part) : nothing}
        <div class="keys">
          ${file ? html`<button type="button" class="fd-key" data-size="small" @click=${() => studio.peek({ path: id })}><fd-icon name=${part.was === 'changed' ? 'file-diff' : 'file-code'} size="14"></fd-icon>${part.was === 'changed' ? 'See what changed' : 'Read it'}</button>${atlas.opens(id) ? nothing : html`<button type="button" class="fd-key" data-size="small" @click=${() => studio.attempt(() => studio.go(id))}><fd-icon name="maximize" size="14"></fd-icon>Open it</button>`}${reachKey(studio, id)}` : html`<button type="button" class="fd-key" data-size="small" @click=${() => studio.go(id)}><fd-icon name="maximize" size="14"></fd-icon>Look inside</button>`}
          ${talkKey(studio, 'Explain it', `Explain \`${id}\` to me: what it does, what it leans on, and what to know before changing it.`)}
        </div>
      </div>
      ${studio.film.shown ? overTime(this, id) : nothing}
      ${file ? nothing : html`<div class="fd-section"><h3>Layer<span class="fd-spacer"></span>${this.layerPick([id], said.layer, layer)}</h3></div>`}
      ${compare && (part.was || part.changed) ? this.changes(id) : nothing}
      ${inner.length ? this.section('In it', html`<div class="tos">${this.some(`in ${id}`, inner, (row) => row, 14)}</div>`, { count: studio.inside(id).length }) : nothing}
      ${file ? reached(this, studio.felts.get(id)) : nothing}
      ${this.bare(id)}
      ${specified(this, id)}
      ${this.uses(id, 'from', 'Uses')}
      ${this.uses(id, 'to', 'Used by')}
      ${offers.map(({ title, list }) => this.section(title, html`<ul class="proof short">${this.some(`${title} ${id}`, list, (one) => html`<li ?data-long=${one.text.length > 25}><button type="button" class=${one.kind === 'page' ? 'line words' : 'line'} title=${one.text} @click=${() => studio.attempt(() => studio.into(one.path, { line: one.line }))}>${one.text}</button><small title=${`${one.path}:${one.line}`}>${file ? '' : baseOf(one.path)}:${one.line}</small>${followKey(studio, one)}</li>`, 10)}</ul>`, { count: list.length, open: list.length < 30 }))}
      ${findings.length ? this.section('Worth a look', html`<ul class="proof">${this.some(`findings ${id}`, findings, (one) => html`<li><button type="button" class="line words" @click=${() => { studio.set({ tab: 'health' }); studio.pickFinding(one.id) }}>${sentence(studio, one.say)}</button></li>`, 5)}</ul>`, { count: findings.length }) : nothing}
      ${file ? this.friends(id) : nothing}`
  }

  // covers says how much of a part the tests ran, by the reports there are.
  covers(id) {
    const { studio } = this
    const own = shareOf(studio.atlas, studio.ran, id)
    if (!own?.known && !own?.stale) return nothing
    const words = own.known ? `tests ran ${percent(own)}%` : 'changed since the tests ran'
    const tip = [own.known ? `${number(own.covered)} of ${plural(own.total, 'line')}` : '', own.files > 1 ? `in ${number(own.known)} of ${plural(own.files, 'file')}` : '', own.stale && own.files > 1 ? `${number(own.stale)} changed since the report` : ''].filter(Boolean).join(', ')
    return html`<span title=${tip}>${words}</span>`
  }
  // bare lists where the most of a part was not run: of a file the lines themselves.
  bare(id) {
    const { studio } = this
    const { ran, atlas, compare, film } = studio
    if (!ran || compare || film.on) return nothing
    if (atlas.get(id).kind === 'file') {
      const lines = [...(ran.files.get(id)?.lines ?? [])].filter(([, did]) => !did).map(([line]) => line)
      return lines.length ? this.section('No test ran', this.lines(id, runsIn(lines)), { count: lines.length }) : nothing
    }
    const all = barest(atlas, ran, id)
    return all.length ? this.section('Least run by tests', html`${this.some(`bare ${id}`, all, (one) => partKey(studio, one.id, { note: `${plural(one.missed, 'line')} of ${number(one.total)}`, weight: one.missed, most: all[0].missed }), 6)}${this.reports()}`) : nothing
  }
  lines(path, runs) {
    return html`<ul class="proof">${this.some(`runs ${path}`, runs, ([from, to]) => html`<li><button type="button" class="line" @click=${() => this.studio.peek({ path, line: from })}><span>${from === to ? `Line ${from}` : `Lines ${from} to ${to}`}</span></button></li>`, 8)}</ul>`
  }
  // notRun are the lines that a comparison brings and no test ran.
  notRun() {
    const { studio } = this
    const { bare } = studio.compare
    if (!bare) return nothing
    const { files, lines, told, unknown } = bare
    return this.section(
      'Changed, and no test ran it',
      html`${files.length ? html`<ul class="proof">${this.some('not run', files, ({ path, runs }) => html`<li><button type="button" class="line" title=${path} @click=${() => studio.peek({ path, line: runs[0][0], side: 'after' })}><span>${baseOf(path)}</span></button><small>${rangeWords(runs, 4)}</small></li>`, 8)}</ul>` : html`<p class="fd-caption">${told ? `The tests ran all ${plural(told, 'changed line')} that ${told === 1 ? 'does' : 'do'} something.` : 'The reports tell of none of the changed lines.'}</p>`}
        ${unknown.length ? html`<p class="fd-caption" title=${unknown.join('\n')}>${plural(unknown.length, 'changed file')} ${unknown.length === 1 ? 'is' : 'are'} in no report, or changed after the tests ran.</p>` : nothing}`,
      { count: lines },
    )
  }
  // reports says by what all this is told.
  reports() {
    const { reports, stale, large } = this.studio.ran
    return html`<p class="fd-caption">By ${reports.slice(0, 3).map(({ path }) => path).join(', ')}${reports.length > 3 ? ` and ${reports.length - 3} more` : ''}, first seen ${ago(Math.min(...reports.map(({ seen }) => seen)) / 1000)}.${stale.size ? ` ${plural(stale.size, 'file')} changed since and ${stale.size === 1 ? 'is' : 'are'} not counted.` : ''}${large.length ? ` ${large.join(', ')} is too large to read: write lcov beside it.` : ''}</p>`
  }

  // words is the text that says what something is for: written here, or read from a README until somebody does.
  words(about, keys, { said, name, ask }) {
    const { studio } = this
    const { readOnly } = studio
    return html`${studio.fields.field({ of: keys.join(' '), label: name, rows: 1, kind: 'about', hint: readOnly ? '' : `${name}, in a sentence or two`, text: said ?? about.text ?? '', readOnly, keep: (text) => studio.say('Describe a part', [[keys, text || undefined]]) })}
      ${about.from && about.from !== 'map' && !said ? html`<button type="button" class="from" title=${about.from} @click=${() => studio.peek({ path: about.from, line: about.line })}>From ${dirOf(about.from) ? `${baseOf(dirOf(about.from))}/` : ''}${baseOf(about.from)}</button>` : nothing}
      ${!about.text && !readOnly && ask ? html`<button type="button" class="more" @click=${() => studio.talk(ask)}>Let the Architect write it</button>` : nothing}`
  }

  languages(part) {
    const all = languagesOf(part)
    if (all.length < 2 && part.kind === 'file') return nothing
    const { colours } = this.studio.map
    const chart = [colours.chart1, colours.chart2, colours.chart3, colours.chart4, colours.chart5, colours.chart6]
    const known = Object.entries(this.studio.atlas.root.languages).sort((a, b) => b[1] - a[1]).map(([id]) => id)
    const colour = (id) => chart[Math.min(5, known.indexOf(id))]
    const shown = all.slice(0, 4)
    return html`${shares(all.map((one) => ({ ...one, colour: colour(one.id) })))}<p class="tongues">${shown.map((one) => html`<span><i style=${`background: ${colour(one.id)}`}></i>${one.title}${all.length > 1 ? html` <small>${one.share < 0.01 ? '<1' : Math.round(one.share * 100)}%</small>` : nothing}</span>`)}${all.length > 4 ? html`<span><small>and ${all.length - 4} more</small></span>` : nothing}</p>`
  }

  counts(part) {
    if (!part.changed && !part.was) return html`<p class="fd-caption">Nothing in it changed.</p>`
    if (part.kind === 'file') return html`<p class="counts"><b data-was=${part.was}>${part.moved ? `moved from ${part.moved}` : part.was}</b><span>${sizes(part)}</span></p>`
    const { new: fresh, gone } = part.count
    const other = part.changed - fresh - gone
    const whole = { new: 'A new part', gone: 'This part is gone' }[part.was]
    return html`<p class="counts">${whole ? html`<b data-was=${part.was}>${whole}</b>` : html`${other ? html`<span data-was="changed">${plural(other, 'file')} changed</span>` : nothing}${fresh ? html`<span data-was="new">${number(fresh)} new</span>` : nothing}${gone ? html`<span data-was="gone">${number(gone)} gone</span>` : nothing}`}<span>${sizes(part)}</span></p>`
  }

  // changes are what the comparison says of a part, and its files that changed.
  changes(id) {
    const { studio } = this
    const { atlas, compare } = studio
    const said = compare.changes.filter((one) => one.parts.some((part) => atlas.holds(id, part)))
    return html`
      ${said.length ? this.section('What changed', html`<ul class="proof">${this.some(`changes ${id}`, said, (one) => html`<li><button type="button" class="line words" @click=${() => studio.pickChange(one.id)}>${sentence(studio, one.say)}</button></li>`, 5)}</ul>`, { count: said.length }) : nothing}
      ${atlas.get(id).kind === 'file' ? nothing : this.section('Files', this.touched(id), { count: atlas.get(id).changed })}`
  }

  // touched lists the files that changed under the parts they are in, where the most did first. A press shows what
  // changed in one.
  touched(id) {
    const { studio } = this
    const { atlas } = studio
    const groups = new Map()
    for (const path of atlas.under(id)) {
      const file = atlas.get(path)
      if (file.was) groups.get(file.over)?.push(file) ?? groups.set(file.over, [file])
    }
    const size = (files) => files.reduce((sum, file) => sum + file.more + file.less, 0)
    const rows = [...groups]
      .sort((a, b) => size(b[1]) - size(a[1]))
      .flatMap(([over, files]) => [...(over === id ? [] : [{ part: over, note: plural(files.length, 'file') }]), ...files.sort((a, b) => size([b]) - size([a])).map((file) => ({ part: file.id, note: sizes(file), deep: over !== id, on: () => studio.pick([file.id], { show: true }) }))])
    // What changed in a file stands under it, by its name.
    return this.some(`touched ${id}`, rows, ({ part, ...how }) => html`${partKey(studio, part, how)}${atlas.get(part).kind === 'file' ? html`<div class="tos">${this.some(`changed ${part}`, insideList(studio, part, { only: true }), (row) => row, 6)}</div>` : nothing}`, 24)
  }

  // ---- a comparison, while nothing of it is picked

  comparison() {
    const { studio } = this
    const { root, unmapped } = studio.atlas
    return html`
      <header class="who"><span class="picture"><fd-icon name="git-compare" size="18"></fd-icon></span><b class="name">What it reaches</b><small class="where words">${root.changed ? html`${plural(root.changed, 'file')} ${sizes(root)}` : unmapped.length ? 'nothing on the map' : 'no file'}</small></header>
      ${root.changed ? html`${reached(this, studio.felts.get(''))}${this.notRun()}${specsChanged(this)}${this.section('Changed', this.touched(''), { count: root.changed })}` : unmapped.length ? nothing : html`<div class="pad"><p class="fd-caption">The two versions hold the same code.</p></div>`}
      ${unmapped.length ? this.section('Not on the map', this.some('unmapped', unmapped, (one) => this.plain(one)), { count: unmapped.length, open: !root.changed }) : nothing}`
  }
  // plain is a file that has no place on the map, as a key that opens it.
  plain({ path, was }) {
    const { studio } = this
    const [more, less] = studio.atlas.sizes.get(path) ?? [0, 0]
    return html`<button type="button" class="use" data-was=${was} title=${path} @click=${() => studio.peek({ path, side: was === 'gone' ? 'before' : 'after' })}><fd-icon name=${PICTURE.test(path) ? 'image' : 'file'} size="14"></fd-icon><span>${baseOf(path)}</span><small>${sizes({ more, less })}</small></button>`
  }

  // uses lists what a part uses, or what uses it, as keys with a bar for how much; a press shows the lines. atlas is the
  // one that says who stands beside it.
  uses(id, dir, title, atlas = this.studio.atlas) {
    const { studio } = this
    const all = atlas.neighbours(id, dir)
    // Of what was not read yet one can't say that it uses nothing, nor that nothing uses it.
    const { files, unread } = atlas.get(id)
    if (!all.length && (studio.early || (unread && unread === files))) return nothing
    const none = (dir === 'from' ? unread : atlas.root.unread) ? 'nothing found yet' : dir === 'from' ? 'nothing here' : 'nothing here does'
    if (!all.length) return html`<div class="fd-section"><h3>${title}<span class="fd-spacer"></span><small>${none}</small></h3></div>`
    // Bars tell which it leans on the most: of equals they would tell nothing.
    const most = all[0].weight > all.at(-1).weight ? all[0].weight : Infinity
    return this.section(
      title,
      this.some(`${dir} ${id}`, all, (one) => partKey(studio, one.part, { note: noteOf(one), weight: one.weight, most, way: dir === 'from' ? 'uses' : 'used', on: () => (dir === 'from' ? studio.pickRoad(id, one.part) : studio.pickRoad(one.part, id)) })),
      { count: all.length },
    )
  }

  // offers are what the files of a part answer, show, take, store and ask. What stands among the things in a file
  // already is not told twice.
  offers(id) {
    const { studio } = this
    const { atlas } = studio
    const inside = new Set(atlas.get(id).kind === 'file' ? (studio.inside(id) ?? []).map(({ thing }) => `${thing.kind} ${thing.name}`) : [])
    const out = { ...Object.fromEntries(Object.keys(OFFERS).map((kind) => [kind, []])), call: [] }
    for (const path of atlas.under(id)) {
      const { after, before } = atlas.files.get(path)
      const { said } = after ?? before
      // An address this project answers itself is told as it is written there.
      const calls = new Map((atlas.from.get(path) ?? []).flatMap((link) => (link.after.length ? link.after : link.before)).filter((use) => use.kind === 'call').map((use) => [use.line, use.text]))
      for (const [line, kind, text] of said.offers) out[kind]?.push({ path, line, kind, text: kind === 'call' ? (calls.get(line) ?? address(text)) : text.replace(/^ANY /, '') })
    }
    const once = (list) => [...new Map(list.map((one) => [one.text, one])).values()].filter(({ kind, text }) => !inside.has(`${kind} ${text}`))
    return [
      { title: 'Answers', list: once(out.route) },
      { title: 'Shows', list: once(out.page) },
      { title: 'Has the commands', list: once(out.command) },
      { title: 'Can be called for', list: once(out.rpc) },
      { title: 'Takes the messages', list: once(out.take) },
      { title: 'Stores', list: once(out.table) },
      { title: 'Asks', list: once(out.call) },
      { title: 'Reads settings', list: once(out.setting) },
    ].filter(({ list }) => list.length)
  }

  // friends are the files that mostly change when this one does.
  friends(id) {
    const { studio } = this
    const { atlas, history } = studio
    if (!history) return nothing
    const all = []
    for (const [pair, times] of history.pairs) {
      const [a, b] = pair.split('\n')
      const other = a === id ? b : b === id ? a : null
      if (other && times >= 3 && atlas.files.has(other)) all.push({ other, times })
    }
    if (!all.length) return nothing
    all.sort((a, b) => b.times - a.times)
    return this.section('Changes together with', this.some(`friends ${id}`, all, (one) => partKey(studio, one.other, { note: `${one.times} of ${history.turns.get(id)}`, weight: one.times, most: history.turns.get(id) }), 6), { open: false, count: all.length })
  }

  // ---- layers

  layerPick(ids, own, layer) {
    const { studio } = this
    const { layers } = studio.book
    const options = [{ value: '', title: layer && !own ? `As its folder: ${layer.title}` : 'None' }, ...layers.map((one) => ({ value: one.id, title: one.title })), { value: '+', title: 'New layer …' }]
    return html`<fd-select label="Its layer" ?disabled=${studio.readOnly} .options=${options} .value=${own ?? ''} @change=${({ detail }) => studio.attempt(() => this.putInLayer(ids, detail.value))}></fd-select>`
  }
  async putInLayer(ids, layer) {
    const { studio } = this
    const { layers } = studio.book
    const edits = []
    let id = layer
    if (layer === '+') {
      const { value } = await studio.forge.ui.prompt({ title: 'New layer', text: 'Layers stand over one another: each may use those under it. A new one goes to the bottom.', label: 'Name', placeholder: 'Storage', confirm: 'Make it' })
      if (!value?.trim()) return studio.draw()
      id = idFor(value, layers)
      edits.push([['layers', id], { id, title: value.trim() }])
    }
    for (const part of ids) edits.push([['parts', studio.atlas.keyOf(part), 'layer'], id || undefined])
    return studio.say('Put a part in a layer', edits)
  }

  // ---- a road

  road(road) {
    const { studio } = this
    const { atlas, compare, readOnly, book } = studio
    const { from, to } = road
    const side = road.links.some((link) => link.after.length) ? 'after' : 'before'
    const uses = road.links.flatMap((link) => (link[side].length ? link[side] : link[side === 'after' ? 'before' : 'after']).map((use) => ({ path: use.from, line: use.line, kind: use.kind, names: use.names, text: use.text, side: link[side].length ? side : 'before' })))
    const back = atlas.road(to, from)
    // Of what stands together only on the map one asks who of them it is: to those a rule can be made.
    const real = ![from, to].some((id) => atlas.get(id).kind === 'thing' || atlas.get(id).group)
    const grouped = [from, to].some((id) => atlas.get(id).group)
    const ruled = book.rules.find((rule) => rule.never !== undefined && atlas.at(rule.never) === to && atlas.at(rule.from) === from)
    const news = compare ? { new: road.links.filter((link) => link.was === 'new').length, gone: road.links.filter((link) => link.was === 'gone').length } : null
    const names = new Map()
    for (const use of uses) for (const name of use.names ?? []) names.set(name, (names.get(name) ?? 0) + 1)
    return html`
      <header class="who road">
        ${partKey(studio, from)}
        <p><fd-icon name="arrow-down" size="14"></fd-icon>uses</p>
        ${partKey(studio, to)}
      </header>
      <div class="pad">
        <p class="facts"><span>${plural(uses.length, 'line')}</span><span>in ${plural(new Set(uses.map((use) => use.path)).size, 'file')}</span>${KINDS[road.kind] ? html`<span>${KINDS[road.kind]}</span>` : nothing}</p>
        ${news?.new || news?.gone ? html`<p class="counts">${news.new ? html`<span data-was="new">${plural(news.new, 'new link')}</span>` : nothing}${news.gone ? html`<span data-was="gone">${number(news.gone)} gone</span>` : nothing}</p>` : nothing}
        ${back ? html`<button type="button" class="more" @click=${() => studio.pickRoad(to, from)}>${titleOf(atlas, to)} uses ${titleOf(atlas, from)} too: ${plural(back.links.length, 'link')}</button>` : nothing}
        ${names.size ? html`<p class="names">${[...names].sort((a, b) => b[1] - a[1]).slice(0, 14).map(([name, times]) => html`<code>${name}${times > 1 ? html`<i>${times}</i>` : nothing}</code>`)}${names.size > 14 ? html`<small>and ${names.size - 14} more</small>` : nothing}</p>` : nothing}
        ${grouped ? nothing : evidence(studio, uses, { side })}
        <div class="keys">
          ${readOnly || ruled || !real ? nothing : html`<button type="button" class="fd-key" data-size="small" @click=${() => studio.forbid(from, to)}><fd-icon name="ban" size="13"></fd-icon>Never allow it</button>`}
          ${grouped ? nothing : mendKey(studio, 'Take it out with a run', `${titleOf(atlas, from)} uses ${titleOf(atlas, to)}`, { kind: 'cut', parts: [from, to], at: uses }, { icon: 'scissors' })}
          ${talkKey(studio, 'Ask why', `Why does ${refOf(atlas, from)} need ${refOf(atlas, to)}? Could it do without?`)}
        </div>
        ${ruled ? html`<p class="ruled"><fd-icon name="shield-alert" size="14"></fd-icon><span>${sentence(studio, ruleWords(atlas, ruled))}${ruled.why ? `: ${ruled.why}` : ''}</span></p>` : nothing}
      </div>
      ${grouped ? pairs(this, road) : nothing}`
  }

  // ---- outside the project: a system, or a package

  outside(id, part) {
    const { studio } = this
    const { atlas, book, readOnly } = studio
    const one = atlas.outside().find((other) => other.id === id)
    if (!one) return html`<header class="who"><span class="picture"><fd-icon name="package" size="18"></fd-icon></span><b class="name">${part.name}</b></header><div class="pad"><p class="fd-caption">${plural(part.parts.length, 'package')} the code imports.</p></div>${this.section('Most used', this.some('packages', part.parts, (child) => partKey(studio, child, { note: String(atlas.linksOf(child, 'to').length) }), 20), { count: part.parts.length })}`
    const users = atlas.neighbours(id, 'to')
    const only = book.rules.find((rule) => rule.only !== undefined && atlas.at(rule.to) === id)
    return html`
      <header class="who"><span class="picture"><fd-icon name=${pictureOf(atlas, id)} size="18"></fd-icon></span><b class="name">${part.name}</b><small class="where">outside the project</small></header>
      <div class="pad"><p class="facts"><span>used in ${plural(new Set(one.at.map(({ path }) => path)).size, 'file')}</span></p>
        ${only ? html`<p class="ruled"><fd-icon name="shield-check" size="14"></fd-icon><span>${sentence(studio, ruleWords(atlas, only))}</span></p>` : nothing}
        ${!only && users.length && !readOnly ? html`<div class="keys"><button type="button" class="fd-key" data-size="small" @click=${() => studio.only(users[0].part, id)}><fd-icon name="shield-check" size="13"></fd-icon>Only ${titleOf(atlas, users[0].part)} may use it</button></div>` : nothing}
      </div>
      ${whoseOf(studio, id)}
      ${this.uses(id, 'to', 'Used by')}
      ${this.section('Where', evidence(studio, one.at.map((at) => ({ ...at, side: one.was === 'gone' ? 'before' : 'after' }))), { count: one.at.length })}`
  }

  // ---- several parts, and what joins them

  several(ids) {
    const { studio } = this
    const { atlas, readOnly } = studio
    const roads = ids.flatMap((from) => ids.filter((to) => to !== from && !atlas.holds(from, to) && !atlas.holds(to, from)).map((to) => atlas.road(from, to))).filter(Boolean)
    const ways = ids.length === 2 && !roads.length ? [wayBetween(atlas, ids[0], ids[1]), wayBetween(atlas, ids[1], ids[0])].filter(Boolean) : []
    const folders = ids.filter((id) => atlas.get(id).kind === 'folder' && !atlas.get(id).group)
    return html`
      <header class="who"><span class="picture"><fd-icon name="boxes" size="18"></fd-icon></span><b class="name">${ids.length} parts</b></header>
      <div class="pad">
        ${ids.map((id) => partKey(studio, id, { note: atlas.get(id).lines ? linesOf(studio, atlas.get(id)) : '' }))}
        <div class="keys">
          <button type="button" class="fd-key" data-size="small" @click=${() => studio.map.fit(ids)}><fd-icon name="maximize" size="14"></fd-icon>Look at them</button>
          ${talkKey(studio, 'Ask about them', `How do ${ids.map((id) => refOf(atlas, id)).join(' and ')} work together?`)}
        </div>
      </div>
      ${folders.length === ids.length && !readOnly ? html`<div class="fd-section"><h3>Layer<span class="fd-spacer"></span>${this.layerPick(ids, ids.every((id) => atlas.said(id).layer === atlas.said(ids[0]).layer) ? atlas.said(ids[0]).layer : undefined, null)}</h3></div>` : nothing}
      ${this.section('What joins them', roads.length
        ? html`${this.some(`between ${ids.join()}`, roads, (road) => html`<button type="button" class="use" @click=${() => studio.pickRoad(road.from, road.to)}><fd-icon name="arrow-right" size="14"></fd-icon><span>${titleOf(atlas, road.from)} → ${titleOf(atlas, road.to)}</span><small>${plural(road.links.length, 'link')}</small></button>`, 12)}`
        : ways.length
          ? html`<p class="fd-caption">Nothing directly. The shortest way:</p>${ways.map((way) => html`<ol class="way">${way.map((id, i) => html`<li>${partKey(studio, id)}${i < way.length - 1 ? html`<fd-icon name="arrow-down" size="12"></fd-icon>` : nothing}</li>`)}</ol>`)}`
          : html`<p class="fd-caption">Nothing, not even through others.</p>`)}`
  }

  // ---- the project

  project() {
    const { studio } = this
    const { atlas, book, readOnly, desk } = studio
    const { root } = atlas
    const systems = atlas.outside().filter((one) => one.sort !== 'package')
    const used = root.parts.length > 1 ? this.mostUsed() : []
    const { system } = studio
    const bare = !desk.book.there
    const lines = linesOf(studio, root)
    return html`
      <header class="who"><span class="picture"><fd-icon name=${system ? 'network' : 'boxes'} size="18"></fd-icon></span>${system
        ? html`${studio.fields.field({ of: 'title', label: 'The system’s name', kind: 'name', text: studio.title, needed: true, readOnly, keep: (said) => studio.say('Name the system', [[['title'], said]]) })}<small class="where">${broken(`${desk.home.name}/docs/architecture/system.json`)}</small>`
        : html`<b class="name">${studio.project.name}</b><small class="where">${broken(studio.project.root)}</small>`}</header>
      <div class="pad">
        ${this.words(aboutOf(atlas, ''), ['about'], { said: book.about || undefined, name: system ? 'What the system is' : 'What the project is' })}
        <p class="facts"><span>${plural(root.files, 'file')}</span>${lines ? html`<span>${lines}</span>` : nothing}${this.covers('')}</p>
        ${this.languages(root)}
        ${studio.state?.away
          ? unreadOf(studio, '', `This clone left ${root.unread < root.files ? 'the others' : 'them'} on its server: git fetches them where you look closer.`)
          : root.unread
            ? html`<p class="fd-caption">${number(root.files - root.unread)} of them are read, as many of each large part as of the others. The rest is read where you look closer.</p>`
            : nothing}
        ${studio.state?.left ? html`<p class="fd-caption">${plural(studio.state.left, 'more file')} ${studio.state.left === 1 ? 'has' : 'have'} no place on the map.</p>` : nothing}
        ${bare && !readOnly
          ? html`<div class="nudge"><p><b>The map knows what the code is. You know what it is for.</b> Let the Architect name the parts, say what each does and put them in layers. It is kept in docs/architecture, for all who work here.</p>
              ${talkKey(studio, 'Write the map', 'Read this project and write its map: name the main parts, say what each is for in a sentence, put them in layers, and note the rules the code already follows.', { variant: 'primary' })}</div>`
          : nothing}
      </div>
      ${desk.book.broken ? html`<p class="ruled pad"><fd-icon name="warning" size="14"></fd-icon><span>docs/architecture/${desk.book.file} can’t be read: ${desk.book.broken}. The map shows what it held before.</span></p>` : nothing}
      ${system ? this.section('Repositories', membersOf(studio), { count: desk.members.length }) : nothing}
      ${this.layers()}
      ${this.rules()}
      ${this.bare('')}
      ${systems.length ? this.section('Talks to', html`${this.some('systems', systems, (one) => partKey(studio, one.id, { note: plural(new Set(one.at.map(({ path }) => path)).size, 'file') }), 10)}`, { count: systems.length }) : nothing}
      ${used.length ? this.section('Most used', html`${used.map((one) => partKey(studio, one.id, { note: `by ${one.count}`, weight: one.count, most: used[0].count }))}`) : nothing}`
  }

  // mostUsed are the parts the most others lean on: those of the first two levels.
  mostUsed() {
    const { atlas } = this.studio
    return atlas.once('most used', () =>
      [...atlas.parts.values()]
        .filter((part) => part.deep >= 1 && part.deep <= 3 && !part.outside && part.kind === 'folder')
        .map((part) => ({ id: part.id, count: new Set(atlas.linksOf(part.id, 'to').filter((link) => link.after.length).map((link) => dirOf(link.from))).size }))
        .filter((one) => one.count > 1)
        .sort((a, b) => b.count - a.count)
        .slice(0, 7),
    )
  }

  layers() {
    const { studio } = this
    const { book, readOnly, atlas } = studio
    const { layers } = book
    const count = (id) => Object.entries(book.parts).filter(([path, part]) => part.layer === id && atlas.at(path) !== null).length
    return this.section(
      'Layers',
      html`${layers.length ? nothing : html`<p class="fd-caption">None yet. Layers stand over one another, and each may use only those under it. The map then shows what goes against that.</p>`}
        <ol class="layers">${layers.map(
          (layer, i) => html`<li>
            ${studio.fields.field({ of: `layer ${layer.id}`, label: `Layer ${i + 1}`, text: layer.title, needed: true, readOnly, keep: (said) => studio.say('Rename a layer', [[['layers', layer.id, 'title'], said]]) })}
            <small>${plural(count(layer.id), 'part')}</small>
            ${readOnly ? nothing : html`<button type="button" class="fd-tool" aria-label=${`More about the layer ${layer.title}`} aria-haspopup="menu" @click=${(event) => this.layerMenu(layer, i, event.currentTarget)}><fd-icon name="ellipsis" size="14"></fd-icon></button>`}
          </li>`,
        )}</ol>
        ${readOnly ? nothing : html`<div class="keys"><button type="button" class="fd-key" data-size="small" data-variant="ghost" @click=${() => studio.attempt(() => this.putInLayer([], '+'))}><fd-icon name="plus" size="13"></fd-icon>New layer</button>${layers.length ? nothing : html`${talkKey(studio, 'Propose some', 'Propose layers for this project from what its parts use of each other, and put the parts in them.')}`}</div>`}`,
      { count: layers.length },
    )
  }
  layerMenu(layer, i, at) {
    const { studio } = this
    const { book } = studio
    const move = (by) => () => studio.attempt(() => studio.say('Move a layer', [[['layers', layer.id], undefined], [['layers', layer.id], layer, i + by]]))
    studio.forge.menu(at, [
      { title: 'Move up', icon: 'arrow-up', disabled: i === 0, run: move(-1) },
      { title: 'Move down', icon: 'arrow-down', disabled: i === book.layers.length - 1, run: move(1) },
      { title: 'Pick its parts', icon: 'mouse-pointer-click', run: () => studio.pick(Object.entries(book.parts).filter(([, part]) => part.layer === layer.id).map(([path]) => studio.atlas.at(path)).filter((id) => id !== null), { show: true }) },
      null,
      { title: 'Delete the layer', icon: 'trash', danger: true, run: () => studio.attempt(() => studio.say('Delete a layer', [[['layers', layer.id], undefined], ...Object.entries(book.parts).filter(([, part]) => part.layer === layer.id).map(([path]) => [['parts', path, 'layer'], undefined])])) },
    ])
  }

  rules() {
    const { studio } = this
    const { book, atlas, readOnly } = studio
    if (!book.rules.length) return nothing
    const broken = new Map(brokenRules(atlas).map((one) => [one.id, one.links.reduce((sum, { uses }) => sum + uses.length, 0)]))
    const row = (rule) => {
      const id = `rule ${rule.id}`
      const times = broken.get(id) ?? 0
      const found = studio.findings.some((one) => one.id === id)
      const but = `but ${plural(times, 'line')} ${times === 1 ? 'does' : 'do'}`
      return html`<li><span class="line plain"><fd-icon name=${times ? 'shield-alert' : 'shield-check'} size="14" ?data-bad=${found}></fd-icon><span>${sentence(studio, ruleWords(atlas, rule), { keys: true })}${times ? html`, ${found && !studio.compare ? html`<button type="button" class="times" @click=${() => { studio.tab('health'); studio.pickFinding(id) }}>${but}</button>` : but}` : nothing}</span></span>${rule.why ? html`<small>${rule.why}</small>` : nothing}
        ${readOnly ? nothing : html`<button type="button" class="fd-tool" aria-label="Delete the rule" data-tip="Delete the rule" @click=${() => this.write('Delete a rule', ['rules', rule.id], undefined)}><fd-icon name="x" size="13"></fd-icon></button>`}</li>`
    }
    return this.section('Rules', html`<ul class="proof rules">${book.rules.map(row)}</ul>`, { count: book.rules.length })
  }
}

// noteOf says how much one uses another, in a word or two.
function noteOf({ links, kind, soft, was }) {
  if (was === 'new' || was === 'gone') return was
  if (kind === 'said') return 'written down'
  if (kind === 'call') return links.length === 1 ? 'by its address' : `${links.length} by address`
  if (kind === 'sent') return links.length === 1 ? 'by a message' : `${links.length} by messages`
  return soft ? KINDS[kind] : links.length === 1 ? '' : `${links.length} links`
}
