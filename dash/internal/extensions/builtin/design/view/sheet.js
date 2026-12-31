// sheet.js: a form over the page, in the browser's own dialog, as the one of a new board is (boards.js).
import { html, render } from '../~kit/html.js'

// openSheet shows one: body draws what is in it, and done is called with the key that ends it, for as long as it answers true the
// form stays. It answers {draw, close, dialog}.
export function openSheet(studio, { title, body, foot, done, wide = false }) {
  if (document.querySelector('dialog.ask')) return null
  const dialog = Object.assign(document.createElement('dialog'), { className: 'ask' })
  dialog.setAttribute('aria-label', title)
  dialog.toggleAttribute('data-wide', wide)
  const close = () => dialog.close()
  let isBusy = false
  const submit = (event) => {
    event.preventDefault()
    if (isBusy) return
    isBusy = true
    studio.attempt(async () => {
      try {
        if (!(await done(event.submitter?.value))) close()
      } finally {
        isBusy = false
      }
    })
  }
  const draw = () =>
    render(
      html`<form method="dialog" @submit=${submit}>
        <header><h2>${title}</h2><button type="button" class="fd-tool" aria-label="Close" @click=${close}><fd-icon name="x" size="16"></fd-icon></button></header>
        ${body()}
        <footer>${foot()}</footer>
      </form>`,
      dialog,
    )
  draw()
  dialog.addEventListener('close', () => dialog.remove())
  document.body.append(dialog)
  dialog.showModal()
  return { dialog, draw, close }
}
