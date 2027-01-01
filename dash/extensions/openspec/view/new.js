// new.js: the dialog for a new change: what should be different, in the person's words. The Writer makes a change of them, or
// the page begins an empty one for who writes by hand.
import { html, live, nothing, render } from '../~kit/html.js'

// openNew asks for it. page has askFor and beginEmpty (writing.js), and nameOf(words) is the name that the page would give.
export function openNew(page, { words = '', nameOf }) {
  const has = { words, name: '', wrong: '', works: false }
  // leave closes it once there is something new, which gets the keyboard: the key to the chat, where the Writer answers, or
  // the first file of an empty change.
  const leave = (next) => {
    dialog.close()
    page.goOnAt(next)
  }
  const dialog = document.createElement('dialog')
  dialog.className = 'new-change'
  dialog.setAttribute('aria-labelledby', 'new-title')

  async function ask() {
    if (!has.words.trim() || has.works) return
    has.works = true
    draw()
    if (await page.askFor(has.words.trim())) return leave({ key: true })
    has.works = false
    draw()
  }
  async function empty() {
    if (has.works) return
    has.works = true
    has.wrong = await page.beginEmpty(has.words, has.name.trim() || nameOf(has.words))
    has.works = false
    if (!has.wrong) return leave({ key: false })
    draw()
    dialog.querySelector('#new-name').focus()
  }
  const key = (event) => {
    if (event.key !== 'Enter' || event.isComposing || !(event.ctrlKey || event.metaKey)) return
    event.preventDefault()
    if (page.canWrite) ask()
  }

  function draw() {
    const isEmpty = !has.words.trim()
    render(
      html`<header><h2 id="new-title">New change</h2><button type="button" class="fd-tool" aria-label="Close" @click=${() => dialog.close()}><fd-icon name="x" size="16"></fd-icon></button></header>
        <form @submit=${(event) => (event.preventDefault(), empty())} @keydown=${key}>
          <fd-field><label for="new-words">What should be different, and why?</label>
            <textarea id="new-words" rows="5" maxlength="8000" autofocus placeholder="People type the address of their office again with each order. An account should keep several." .value=${live(has.words)} @input=${({ target }) => ((has.words = target.value), draw())}></textarea></fd-field>
          <p class="fd-caption">The Writer reads your specs and the code, asks what is yours to decide, and writes the change here while you read along.</p>
          <div class="keys"><button type="button" class="fd-key" data-variant="primary" data-tip="Opens the chat with these words" data-keys="Ctrl Enter" ?disabled=${isEmpty || has.works || !page.canWrite} @click=${ask}><fd-icon name="sparkles" size="14"></fd-icon>Write it with AI</button></div>
          <section>
            <h3>Or write it yourself</h3>
            <div class="by-hand">
              <fd-field ?data-wrong=${!!has.wrong}><label for="new-name">Its name, which is its folder too</label>
                <input id="new-name" class="mono" spellcheck="false" autocomplete="off" maxlength="120" aria-invalid=${has.wrong ? 'true' : nothing} aria-describedby=${has.wrong ? 'new-wrong' : nothing} placeholder=${nameOf(has.words)} .value=${live(has.name)} @input=${({ target }) => ((has.name = target.value), (has.wrong = ''), draw())} /></fd-field>
              <button type="submit" class="fd-key" data-tip="Makes its folder with a proposal to fill in" ?disabled=${has.works || page.readOnly}>Start empty</button>
            </div>
            ${has.wrong ? html`<p class="wrong" id="new-wrong" role="alert">${has.wrong}</p>` : nothing}
          </section>
        </form>`,
      dialog,
    )
  }

  draw()
  dialog.addEventListener('close', () => dialog.remove())
  // A press beside it closes it while nothing is written in it.
  dialog.addEventListener('click', (event) => event.target === dialog && !has.words.trim() && dialog.close())
  document.body.append(dialog)
  dialog.showModal()
  dialog.querySelector('textarea').focus()
}
