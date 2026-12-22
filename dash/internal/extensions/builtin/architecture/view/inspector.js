// inspector.js: what is known of the thing that is picked: a part with its name, what it uses and what uses it; a road
// with the lines that make it; several parts and what joins them; and of nothing, the project itself with its layers
// and rules. Names, words, layers and rules are written here.
import { html, live, nothing, render } from '../~kit/html.js'
import { idFor } from '../map/book.js'
import { aboutOf, packOf, plainTitle, titleOf } from '../map/names.js'
import { layerOf, ruleWords } from '../map/rules.js'
import { iconOf, languagesOf } from '../map/sorts.js'
import { baseOf, dirOf } from '../read/resolve.js'
import { address, evidence, mendKey, number, partKey, plural, sentence, shares, sizes, talkKey } from './words.js'

const FEW = 8
// The pictures a part may have; the kit has more, these say something about a part of a program.
const ICONS = 'package boxes server monitor database terminal globe lock cloud zap message palette flask-conical book-open settings search tag archive route rocket bot brain cpu key users bell calendar chart-bar git-branch file-code layers plug puzzle radar shield workflow wrench image video map hammer inbox folder component code'.split(' ')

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
    render(html`<div class="fd-scroll inspect">${road ? this.road(road) : picked.length > 1 ? this.several(picked) : picked.length && picked[0] !== '' ? this.part(picked[0]) : studio.compare ? this.comparison() : this.project()}</div>`, this.el)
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
    const said = atlas.said(id)
    const key = atlas.keyOf(id)
    const about = aboutOf(atlas, id)
    const file = part.kind === 'file'
    const layer = layerOf(atlas, id)
    const offers = this.offers(id)
    const findings = compare ? [] : studio.findings.filter((one) => one.parts.some((other) => atlas.holds(id, other)))
    const pack = packOf(atlas, id)
    const turns = history && (file ? (history.turns.get(id) ?? 0) : 0)
    return html`
      <header class="who">
        <button type="button" class="picture" aria-label="Choose its picture" data-tip="Choose its picture" ?disabled=${readOnly || file} @click=${(event) => studio.ask('icon', event.currentTarget, { id, icons: ICONS })}><fd-icon name=${iconOf(atlas, id)} size="18"></fd-icon></button>
        <input class="plain name" aria-label="Its name" .value=${live(titleOf(atlas, id))} title=${titleOf(atlas, id)} ?readonly=${readOnly} @change=${(event) => this.write('Name a part', ['parts', key, 'title'], event.target.value.trim() === plainTitle(atlas, id) ? undefined : event.target.value.trim() || undefined)} />
        <button type="button" class="where" title=${`${id}: copy it`} @click=${() => studio.copy(part.path)}>${part.path}</button>
      </header>
      <div class="pad">
        ${this.words(about, ['parts', key, 'about'], { said: said.about, name: 'What it is for', ask: `What is \`${id}\` for? Read it, then name and describe it on the map.` })}
        <p class="facts">${pack && pack !== titleOf(atlas, id) ? html`<span><fd-icon name="package" size="13"></fd-icon>${pack}</span>` : nothing}${file ? nothing : html`<span>${plural(part.files, 'file')}</span>`}<span>${plural(part.lines, 'line')}</span>${turns ? html`<span title=${`Of the last ${history.commits} commits`}>changed ${number(turns)} times</span>` : nothing}</p>
        ${this.languages(part)}
        ${compare ? this.counts(part) : nothing}
        <div class="keys">
          ${file ? html`<button type="button" class="fd-key" data-size="small" @click=${() => studio.peek({ path: id })}><fd-icon name=${part.was === 'changed' ? 'file-diff' : 'file-code'} size="14"></fd-icon>${part.was === 'changed' ? 'See what changed' : 'Read it'}</button>` : html`<button type="button" class="fd-key" data-size="small" @click=${() => studio.go(id)}><fd-icon name="maximize" size="14"></fd-icon>Look inside</button>`}
          ${talkKey(studio, 'Explain it', `Explain \`${id}\` to me: what it does, what it leans on, and what to know before changing it.`)}
        </div>
      </div>
      ${file ? nothing : html`<div class="fd-section"><h3>Layer<span class="fd-spacer"></span>${this.layerPick([id], said.layer, layer)}</h3></div>`}
      ${compare && (part.was || part.changed) ? this.changes(id) : nothing}
      ${this.uses(id, 'from', 'Uses')}
      ${this.uses(id, 'to', 'Used by')}
      ${offers.map(({ title, list }) => this.section(title, html`<ul class="proof short">${this.some(`${title} ${id}`, list, (one) => html`<li ?data-long=${one.text.length > 25}><button type="button" class="line" title=${one.text} @click=${() => studio.peek({ path: one.path, line: one.line })}>${one.text}</button><small title=${`${one.path}:${one.line}`}>${file ? '' : baseOf(one.path)}:${one.line}</small></li>`, 10)}</ul>`, { count: list.length, open: list.length < 30 }))}
      ${findings.length ? this.section('Worth a look', html`<ul class="proof">${this.some(`findings ${id}`, findings, (one) => html`<li><button type="button" class="line words" @click=${() => { studio.set({ tab: 'health' }); studio.pickFinding(one.id) }}>${sentence(studio, one.say)}</button></li>`, 5)}</ul>`, { count: findings.length }) : nothing}
      ${file ? this.friends(id) : nothing}`
  }

  // words is the text that says what something is for: written here, or read from a README until somebody does.
  words(about, keys, { said, name, ask }) {
    const { studio } = this
    const { readOnly } = studio
    return html`<textarea class="plain about" rows="1" aria-label=${name} placeholder=${readOnly ? '' : `${name}, in a sentence or two`} .value=${live(said ?? about.text ?? '')} ?readonly=${readOnly} @change=${(event) => { const text = event.target.value.trim(); if (text !== (said ?? about.text ?? '')) this.write('Describe a part', keys, text || undefined) }}></textarea>
      ${about.from === 'files' && !said ? html`<small class="from">From its README or manifest</small>` : nothing}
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
      .flatMap(([over, files]) => [...(over === id ? [] : [{ part: over, note: plural(files.length, 'file') }]), ...files.sort((a, b) => size([b]) - size([a])).map((file) => ({ part: file.id, note: sizes(file), deep: over !== id, on: () => studio.peek({ path: file.id }) }))])
    return this.some(`touched ${id}`, rows, ({ part, ...how }) => partKey(studio, part, how), 24)
  }

  // ---- a comparison, while nothing of it is picked

  comparison() {
    const { studio } = this
    const { root } = studio.atlas
    return html`
      <header class="who"><span class="picture"><fd-icon name="git-compare" size="18"></fd-icon></span><b class="name">What it touches</b><small class="where words">${root.changed ? html`${plural(root.changed, 'file')} ${sizes(root)}` : 'no file'}</small></header>
      ${root.changed ? html`<div class="fd-section">${this.touched('')}</div>` : html`<div class="pad"><p class="fd-caption">The two versions hold the same code.</p></div>`}`
  }

  // uses lists what a part uses, or what uses it, as keys with a bar for how much; a press shows the lines.
  uses(id, dir, title) {
    const { studio } = this
    const all = studio.atlas.neighbours(id, dir)
    if (!all.length) return html`<div class="fd-section"><h3>${title}<span class="fd-spacer"></span><small>${dir === 'from' ? 'nothing here' : 'nothing here does'}</small></h3></div>`
    // Bars tell which it leans on the most: of equals they would tell nothing.
    const most = all[0].weight > all.at(-1).weight ? all[0].weight : Infinity
    return this.section(
      title,
      this.some(`${dir} ${id}`, all, (one) => partKey(studio, one.part, { note: noteOf(one), weight: one.weight, most, way: dir === 'from' ? 'uses' : 'used', on: () => (dir === 'from' ? studio.pickRoad(id, one.part) : studio.pickRoad(one.part, id)) })),
      { count: all.length },
    )
  }

  // offers are what the files of a part answer, store, ask and define.
  offers(id) {
    const { atlas } = this.studio
    const out = { route: [], table: [], rpc: [], setting: [], call: [], name: [] }
    for (const path of atlas.under(id)) {
      const { after, before } = atlas.files.get(path)
      const { said } = after ?? before
      // An address this project answers itself is told as it is written there.
      const calls = new Map((atlas.from.get(path) ?? []).flatMap((link) => (link.after.length ? link.after : link.before)).filter((use) => use.kind === 'call').map((use) => [use.line, use.text]))
      for (const [line, kind, text] of said.offers) out[kind]?.push({ path, line, text: kind === 'call' ? (calls.get(line) ?? address(text)) : text.replace(/^ANY /, '') })
      if (path === id) for (const [line, text] of said.names) out.name.push({ path, line, text })
    }
    const once = (list) => [...new Map(list.map((one) => [one.text, one])).values()]
    return [
      { title: 'Answers', list: once(out.route) },
      { title: 'Can be called for', list: once(out.rpc) },
      { title: 'Stores', list: once(out.table) },
      { title: 'Asks', list: once(out.call) },
      { title: 'Reads settings', list: once(out.setting) },
      { title: 'Defines', list: out.name },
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
    const ruled = book.rules.find((rule) => rule.never === to && rule.from === from)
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
        <p class="facts"><span>${plural(uses.length, 'line')}</span><span>in ${plural(new Set(uses.map((use) => use.path)).size, 'file')}</span>${road.soft ? html`<span>types only</span>` : nothing}</p>
        ${news?.new || news?.gone ? html`<p class="counts">${news.new ? html`<span data-was="new">${plural(news.new, 'new link')}</span>` : nothing}${news.gone ? html`<span data-was="gone">${number(news.gone)} gone</span>` : nothing}</p>` : nothing}
        ${back ? html`<button type="button" class="more" @click=${() => studio.pickRoad(to, from)}>${titleOf(atlas, to)} uses ${titleOf(atlas, from)} too: ${plural(back.links.length, 'link')}</button>` : nothing}
        ${names.size ? html`<p class="names">${[...names].sort((a, b) => b[1] - a[1]).slice(0, 14).map(([name, times]) => html`<code>${name}${times > 1 ? html`<i>${times}</i>` : nothing}</code>`)}${names.size > 14 ? html`<small>and ${names.size - 14} more</small>` : nothing}</p>` : nothing}
        ${evidence(studio, uses, { side })}
        <div class="keys">
          ${readOnly || ruled ? nothing : html`<button type="button" class="fd-key" data-size="small" @click=${() => studio.forbid(from, to)}><fd-icon name="ban" size="13"></fd-icon>Never allow it</button>`}
          ${mendKey(studio, 'Take it out with a run', `${titleOf(atlas, from)} uses ${titleOf(atlas, to)}`, { kind: 'cut', parts: [from, to], at: uses }, { icon: 'scissors' })}
          ${talkKey(studio, 'Ask why', `Why does \`${from}\` need \`${to}\`? Could it do without?`)}
        </div>
        ${ruled ? html`<p class="ruled"><fd-icon name="shield-alert" size="14"></fd-icon><span>${sentence(studio, ruleWords(atlas, ruled))}${ruled.why ? `: ${ruled.why}` : ''}</span></p>` : nothing}
      </div>`
  }

  // ---- outside the project: a system, or a package

  outside(id, part) {
    const { studio } = this
    const { atlas, book, readOnly } = studio
    const one = atlas.outside().find((other) => other.id === id)
    if (!one) return html`<header class="who"><span class="picture"><fd-icon name="package" size="18"></fd-icon></span><b class="name">${part.name}</b></header><div class="pad"><p class="fd-caption">${plural(part.parts.length, 'package')} the code imports.</p></div>${this.section('Most used', this.some('packages', part.parts, (child) => partKey(studio, child, { note: String(atlas.linksOf(child, 'to').length) }), 20), { count: part.parts.length })}`
    const users = atlas.neighbours(id, 'to')
    const only = book.rules.find((rule) => rule.only !== undefined && rule.to === id)
    return html`
      <header class="who"><span class="picture"><fd-icon name=${iconOf(atlas, id)} size="18"></fd-icon></span><b class="name">${part.name}</b><small class="where">outside the project</small></header>
      <div class="pad"><p class="facts"><span>used in ${plural(new Set(one.at.map(({ path }) => path)).size, 'file')}</span></p>
        ${only ? html`<p class="ruled"><fd-icon name="shield-check" size="14"></fd-icon><span>${sentence(studio, ruleWords(atlas, only))}</span></p>` : nothing}
        ${!only && users.length && !readOnly ? html`<div class="keys"><button type="button" class="fd-key" data-size="small" @click=${() => studio.only(users[0].part, id)}><fd-icon name="shield-check" size="13"></fd-icon>Only ${titleOf(atlas, users[0].part)} may use it</button></div>` : nothing}
      </div>
      ${this.uses(id, 'to', 'Used by')}
      ${this.section('Where', evidence(studio, one.at.map((at) => ({ ...at, side: one.was === 'gone' ? 'before' : 'after' }))), { count: one.at.length })}`
  }

  // ---- several parts, and what joins them

  several(ids) {
    const { studio } = this
    const { atlas, readOnly } = studio
    const roads = ids.flatMap((from) => ids.filter((to) => to !== from && !atlas.holds(from, to) && !atlas.holds(to, from)).map((to) => atlas.road(from, to))).filter(Boolean)
    const ways = ids.length === 2 && !roads.length ? [wayBetween(atlas, ids[0], ids[1]), wayBetween(atlas, ids[1], ids[0])].filter(Boolean) : []
    const folders = ids.filter((id) => atlas.get(id).kind === 'folder')
    return html`
      <header class="who"><span class="picture"><fd-icon name="boxes" size="18"></fd-icon></span><b class="name">${ids.length} parts</b></header>
      <div class="pad">
        ${ids.map((id) => partKey(studio, id, { note: atlas.get(id).lines ? plural(atlas.get(id).lines, 'line') : '' }))}
        <div class="keys">
          <button type="button" class="fd-key" data-size="small" @click=${() => studio.map.go(studio.map.viewOf(ids))}><fd-icon name="maximize" size="14"></fd-icon>Look at them</button>
          ${talkKey(studio, 'Ask about them', `How do ${ids.map((id) => `\`${id}\``).join(' and ')} work together?`)}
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
    const bare = !desk.book.there
    return html`
      <header class="who"><span class="picture"><fd-icon name="boxes" size="18"></fd-icon></span><b class="name">${studio.project.name}</b><small class="where">${studio.project.root}</small></header>
      <div class="pad">
        ${this.words(aboutOf(atlas, ''), ['about'], { said: book.about || undefined, name: 'What the project is' })}
        <p class="facts"><span>${plural(root.files, 'file')}</span><span>${plural(root.lines, 'line')}</span>${studio.state?.left ? html`<span title="The map reads the ${number(24_000)} files nearest to the top">${number(studio.state.left)} not read</span>` : nothing}</p>
        ${this.languages(root)}
        ${bare && !readOnly
          ? html`<div class="nudge"><p><b>The map knows what the code is. You know what it is for.</b> Let the Architect name the parts, say what each does and put them in layers. It is kept in docs/architecture, for all who work here.</p>
              ${talkKey(studio, 'Write the map', 'Read this project and write its map: name the main parts, say what each is for in a sentence, put them in layers, and note the rules the code already follows.', { variant: 'primary' })}</div>`
          : nothing}
      </div>
      ${desk.book.broken ? html`<p class="ruled pad"><fd-icon name="warning" size="14"></fd-icon><span>docs/architecture/map.json can’t be read: ${desk.book.broken}. The map shows what it held before.</span></p>` : nothing}
      ${this.layers()}
      ${this.rules()}
      ${systems.length ? this.section('Talks to', html`${this.some('systems', systems, (one) => partKey(studio, one.id, { note: plural(new Set(one.at.map(({ path }) => path)).size, 'file') }), 10)}`, { count: systems.length }) : nothing}
      ${used.length ? this.section('Most used', html`${used.map((one) => partKey(studio, one.id, { note: `by ${one.count}`, weight: one.count, most: used[0].count, way: 'used' }))}`) : nothing}`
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
            <input class="plain" aria-label=${`Layer ${i + 1}`} .value=${live(layer.title)} ?readonly=${readOnly} @change=${(event) => event.target.value.trim() && this.write('Rename a layer', ['layers', layer.id, 'title'], event.target.value.trim())} />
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
    const broken = new Set(studio.findings.filter((one) => one.kind === 'rule').map((one) => one.id))
    return this.section(
      'Rules',
      html`<ul class="proof rules">${book.rules.map(
        (rule) => html`<li><span class="line plain"><fd-icon name=${broken.has(`rule rule ${rule.id}`) ? 'shield-alert' : 'shield-check'} size="14" ?data-bad=${broken.has(`rule rule ${rule.id}`)}></fd-icon><span>${sentence(studio, ruleWords(atlas, rule), { keys: true })}</span></span>${rule.why ? html`<small>${rule.why}</small>` : nothing}
          ${readOnly ? nothing : html`<button type="button" class="fd-tool" aria-label="Delete the rule" data-tip="Delete the rule" @click=${() => this.write('Delete a rule', ['rules', rule.id], undefined)}><fd-icon name="x" size="13"></fd-icon></button>`}</li>`,
      )}</ul>`,
      { count: book.rules.length },
    )
  }
}

// noteOf says how much one uses another, in a word or two.
function noteOf({ links, kind, soft, was }) {
  if (was === 'new' || was === 'gone') return was
  if (kind === 'said') return 'written down'
  if (kind === 'call') return links.length === 1 ? 'by its address' : `${links.length} by address`
  return soft ? 'types only' : links.length === 1 ? '' : `${links.length} links`
}

// wayBetween is the shortest way from one part to another through others beside them, as part ids; null for none.
export function wayBetween(atlas, from, to) {
  const { over } = (() => {
    const [a, b] = [atlas.chain(from), atlas.chain(to)]
    let i = 0
    while (a[i] !== undefined && a[i] === b[i]) i++
    return { over: a[i - 1] ?? '' }
  })()
  // Through the files: the way the program itself goes.
  const before = new Map(atlas.under(from).map((path) => [path, null]))
  const line = [...before.keys()]
  for (let i = 0; i < line.length; i++) {
    for (const link of atlas.from.get(line[i]) ?? []) {
      if (!link.after.length || before.has(link.to)) continue
      before.set(link.to, line[i])
      line.push(link.to)
      if (!atlas.holds(to, link.to)) continue
      const files = []
      for (let at = link.to; at !== null; at = before.get(at)) files.unshift(at)
      // Told as the parts of the folder where the two meet, each once.
      const deep = atlas.chain(over).length
      const parts = files.map((path) => atlas.chain(path)[deep] ?? path)
      return parts.filter((part, j) => part !== parts[j - 1])
    }
  }
  return null
}
