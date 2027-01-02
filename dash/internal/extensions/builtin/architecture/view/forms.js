// forms.js: the small panels that ask for something: which two versions to compare, which picture a part has, or which
// repositories make a system.
import { html, live, nothing, render } from '../~kit/html.js'
import { choicesOf, systemForm } from './members.js'
import { look } from './pictures.js'

const TITLES = { two: 'Compare two versions', icon: 'Choose a picture', system: 'Choose repositories' }

export class Forms {
  constructor(studio, el) {
    this.studio = studio
    this.el = el // an fd-popover
  }

  open(what, anchor, more) {
    Object.assign(this, { what, more, looked: '', pictures: [], typed: {}, choices: null, wrong: '' })
    this.el.setAttribute('aria-label', TITLES[what])
    this.again()
    this.el.open(anchor ?? { x: this.studio.map.el.getBoundingClientRect().left + this.studio.map.size.width / 2 - 150, y: 60 }, { side: 'bottom', align: 'start', gap: 6 })
    this.el.querySelector('input, button')?.focus()
    return what === 'two' ? this.names() : what === 'system' ? this.repositories() : this.look('')
  }
  again() {
    render(this.what === 'two' ? this.two() : this.what === 'system' ? systemForm(this) : this.icon(), this.el)
  }
  repositories() {
    return this.studio.attempt(async () => {
      const choices = await choicesOf(this.studio)
      if (this.what !== 'system') return
      this.choices = choices
      this.again()
    })
  }
  close() {
    this.el.close()
  }

  // ---- two versions

  async names() {
    const { studio } = this
    const [refs, trunk, status] = await Promise.all([studio.desk.refs(), studio.desk.trunk(), studio.desk.status()]).catch(() => [[], null, {}])
    if (this.what !== 'two') return
    this.refs = refs
    this.from ??= trunk?.name ?? refs[0]?.name ?? ''
    this.to ??= status.files?.length ? 'now' : status.branch || refs[0]?.name || 'HEAD'
    render(this.two(), this.el)
  }

  two() {
    const { compare } = this.studio
    // The names of the branches come a moment after the form: what was typed by then stays.
    const { typed } = this
    const [from, to] = [typed.from ?? this.from ?? compare?.from ?? '', typed.to ?? this.to ?? compare?.to ?? '']
    const type = (event) => (typed[event.target.name] = event.target.value)
    return html`<form class="two" @submit=${(event) => this.compare(event)}>
      <h2>Compare two versions</h2>
      <fd-field label="From" help="A branch, a tag or a commit"><input name="from" list="refs" autocomplete="off" spellcheck="false" .value=${live(from)} @input=${type} required /></fd-field>
      <fd-field label="To" help="The same, or now: the files as they are on the disk"><input name="to" list="refs" autocomplete="off" spellcheck="false" .value=${live(to)} @input=${type} required /></fd-field>
      <datalist id="refs"><option value="now">As it is on the disk</option>${(this.refs ?? []).slice(0, 200).map((ref) => html`<option value=${ref.name}>${ref.about}</option>`)}</datalist>
      <label class="fd-line check"><input type="checkbox" name="base" checked /><span>Only what the second did since it left the first</span></label>
      ${this.wrong ? html`<p class="wrong" role="alert">${this.wrong}</p>` : nothing}
      <div class="keys"><button type="submit" class="fd-key" data-size="small" data-variant="primary">Compare</button><button type="button" class="fd-key" data-size="small" @click=${() => this.close()}>Cancel</button></div>
    </form>`
  }
  async compare(event) {
    event.preventDefault()
    const { studio } = this
    const said = new FormData(event.target)
    const [from, to] = [said.get('from').trim(), said.get('to').trim()]
    this.wrong = ''
    try {
      for (const ref of [from, to]) if (ref !== 'now') await studio.desk.resolve(ref)
      if (from === 'now') throw new Error('It begins with a branch, a tag or a commit')
    } catch (error) {
      this.wrong = error.message
      return render(this.two(), this.el)
    }
    Object.assign(this, { from, to })
    this.close()
    return studio.attempt(() => studio.compareWith({ id: `two ${from} ${to}`, title: `${to === 'now' ? 'The files now' : to} against ${from}`, icon: 'git-compare', from, to, direct: !said.get('base') }))
  }

  // ---- a picture for a part

  look(words) {
    this.looked = words
    return this.studio.attempt(async () => {
      const found = await look(words)
      if (this.what !== 'icon' || this.looked !== words) return
      const own = this.studio.atlas.said(this.more.id).icon
      this.pictures = words.trim() || !own ? found : [own, ...found.filter((name) => name !== own)]
      render(this.icon(), this.el)
    })
  }

  icon() {
    const { studio, pictures, looked } = this
    const { id } = this.more
    const own = studio.atlas.said(id).icon
    const set = (icon) => {
      this.close()
      studio.attempt(() => studio.say('Choose a picture', [[['parts', studio.atlas.keyOf(id), 'icon'], icon]]))
    }
    const words = (name) => name.replaceAll('-', ' ')
    return html`<div class="find"><fd-search placeholder="Find a picture" .value=${looked} @input=${({ detail }) => this.look(detail.value)} @change=${() => pictures.length && set(pictures[0])}></fd-search></div>
      <div class="pictures" role="group" aria-label="Pictures" @keydown=${stepIn}>
        ${pictures.map((name, i) => html`<button type="button" class="fd-tool" tabindex=${i ? -1 : 0} aria-label=${words(name)} data-tip=${words(name)} aria-pressed=${name === own} @click=${() => set(name)}><fd-icon name=${name} size="16"></fd-icon></button>`)}
        ${pictures.length || !looked.trim() ? nothing : html`<p class="fd-caption">No picture is called that.</p>`}
      </div>
      ${own ? html`<button type="button" class="more" @click=${() => set(undefined)}>Use the picture of its kind</button>` : nothing}`
  }
}

// stepIn moves among the pictures with the arrows, by columns and rows.
function stepIn(event) {
  const all = [...event.currentTarget.querySelectorAll('button')]
  const at = all.indexOf(event.target)
  const wide = all.filter((one) => one.offsetTop === all[0]?.offsetTop).length
  const by = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: wide, ArrowUp: -wide, Home: -at, End: all.length - 1 - at }[event.key]
  if (at < 0 || by === undefined) return
  event.preventDefault()
  const next = all[at + by]
  if (!next) return
  ;[all[at].tabIndex, next.tabIndex] = [-1, 0] // Tab comes back to it
  next.focus()
}
