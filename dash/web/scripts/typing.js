// typing: a directive of ~kit/html.js for the fields that are kept when one leaves them. kit.mjs bundles it with lit-html.
import { noChange } from 'lit-html'
import { Directive, directive } from 'lit-html/directive.js'

// typing sets the value of a text field as live does, but what somebody is typing in it stays there while the page is
// drawn anew, by an AI's work for one, until they are done:
//
//   html`<input .value=${typing(board.title, board.path)} @change=${rename} />`
//
// Leaving the field keeps it, and so does Enter, in a textarea with Ctrl or Cmd. Escape takes it back. change comes only
// with something to keep. of says what the field is about, where that can become something else under the hand: what was
// typed for one thing is not kept for another.
class Typing extends Directive {
  constructor(part) {
    super(part)
    const { element } = part
    element.addEventListener('input', () => (this.told = false))
    element.addEventListener('keydown', (event) => this.key(event, element))
    // Once the page is told, what it makes of it is its own affair.
    element.addEventListener(
      'change',
      (event) => {
        this.told = element.value !== this.value
        if (!this.told) event.stopImmediatePropagation()
      },
      { capture: true },
    )
    element.addEventListener('blur', () => this.told || this.show(element))
  }

  update({ element }, [value, of]) {
    const typed = !this.told && of === this.of && element.value !== this.shown && element.matches(':focus')
    Object.assign(this, { value: value ?? '', of, told: false })
    if (!typed) this.show(element)
    return noChange
  }

  show(element) {
    if (element.value !== this.value) element.value = this.value
    this.shown = element.value
  }

  key(event, element) {
    const keeps = event.key === 'Enter' && (element.localName !== 'textarea' || event.ctrlKey || event.metaKey)
    if (event.isComposing || !(keeps || event.key === 'Escape')) return
    event.preventDefault()
    event.stopPropagation()
    if (!keeps) this.show(element)
    element.blur()
  }
}
export const typing = directive(Typing)
