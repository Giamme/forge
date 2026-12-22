// forms.js: the small panels that ask for something: which two versions to compare, or which picture a part has.
import { html, nothing, render } from '../~kit/html.js'

export class Forms {
  constructor(studio, el) {
    this.studio = studio
    this.el = el // an fd-popover
  }

  open(what, anchor, more) {
    this.what = what
    this.more = more
    this.el.setAttribute('aria-label', what === 'two' ? 'Compare two versions' : 'Choose a picture')
    render(what === 'two' ? this.two() : this.icon(), this.el)
    this.el.open(anchor ?? { x: this.studio.map.el.getBoundingClientRect().left + this.studio.map.size.width / 2 - 150, y: 60 }, { side: 'bottom', align: 'start', gap: 6 })
    this.el.querySelector('input, button')?.focus()
    if (what === 'two') this.names()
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
    const [from, to] = [this.from ?? compare?.from ?? '', this.to ?? compare?.to ?? '']
    return html`<form class="two" @submit=${(event) => this.compare(event)}>
      <h2>Compare two versions</h2>
      <fd-field label="From" help="A branch, a tag or a commit"><input name="from" list="refs" autocomplete="off" spellcheck="false" .value=${from} required /></fd-field>
      <fd-field label="To" help="The same, or now: the files as they are on the disk"><input name="to" list="refs" autocomplete="off" spellcheck="false" .value=${to} required /></fd-field>
      <datalist id="refs"><option value="now">As it is on the disk</option>${(this.refs ?? []).slice(0, 200).map((ref) => html`<option value=${ref.name}>${ref.about}</option>`)}</datalist>
      <label class="fd-line check"><input type="checkbox" name="base" checked /><span>Only what the second did since it left the first</span></label>
      ${this.wrong ? html`<p class="wrong" role="alert">${this.wrong}</p>` : nothing}
      <div class="keys end"><button type="button" class="fd-key" data-size="small" data-variant="ghost" @click=${() => this.close()}>Cancel</button><button type="submit" class="fd-key" data-size="small" data-variant="primary">Compare</button></div>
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

  icon() {
    const { id, icons } = this.more
    const { studio } = this
    const own = studio.atlas.said(id).icon
    const set = (icon) => () => {
      this.close()
      studio.attempt(() => studio.say('Choose a picture', [[['parts', studio.atlas.keyOf(id), 'icon'], icon]]))
    }
    return html`<div class="pictures" role="group" aria-label="Pictures">${icons.map((icon) => html`<button type="button" class="fd-tool" aria-label=${icon.replaceAll('-', ' ')} aria-pressed=${icon === own} @click=${set(icon)}><fd-icon name=${icon} size="16"></fd-icon></button>`)}</div>
      ${own ? html`<button type="button" class="more" @click=${set(undefined)}>Use the picture of its kind</button>` : nothing}`
  }
}
