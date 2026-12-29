// Ask Ollama: a panel that talks to a program which the person already runs on this computer (the manifest's
// "local"). The page reaches no port by itself: the app makes each call, and only those on the card. It starts
// nothing either, so with Ollama not there, or with no model in it, the page says so and what to do.
import { forge } from './~kit/forge-kit.js'

const ollama = forge.local('ollama')
const [model, none, fetching, name, far, get, asking, field, question, stop, send, answer] = [
  'model', 'none', 'fetch', 'name', 'far', 'get', 'ask', 'field', 'question', 'stop', 'send', 'answer',
].map((id) => document.getElementById(id))

const HEADINGS = { missing: 'Ollama does not run on this computer', locked: 'Ollama wants a key', off: 'Ollama is switched off for this extension' }

function showNone(heading, description) {
  none.setAttribute('heading', heading)
  none.setAttribute('description', description)
  none.hidden = false
}

// look shows how Ollama stands, and its models when it runs. It can start while the page is open: local.changed says
// so. A look that is no longer the newest shows nothing.
let looks = 0
async function look({ state, problem = '' }) {
  const mine = ++looks
  let models = []
  let failed = ''
  if (state === 'running') {
    try {
      models = (await ollama.json('/api/tags')).models
    } catch (error) {
      failed = error.message
    }
    if (mine !== looks) return
  }
  model.options = models.map(({ name }) => ({ value: name, title: name }))
  if (!models.some(({ name }) => name === model.value)) model.value = models[0]?.name ?? ''
  model.disabled = !models.length
  asking.hidden = !models.length
  fetching.hidden = state !== 'running' || models.length > 0 || failed !== ''
  if (models.length) none.hidden = true
  else if (failed) showNone('Ollama did not list its models', failed)
  else if (state === 'running') showNone('Ollama has no model yet', 'Fetch one, and ask it something.')
  else showNone(HEADINGS[state], problem)
}

// ---- a question. Leaving the loop, here by the signal, ends the call, and Ollama stops writing.
let writing = null
asking.addEventListener('submit', async (event) => {
  event.preventDefault()
  const content = question.value.trim()
  if (!content || writing) return
  writing = new AbortController()
  field.removeAttribute('error')
  send.disabled = true
  stop.hidden = false
  answer.text = ''
  let text = ''
  try {
    const body = { model: model.value, messages: [{ role: 'user', content }] }
    for await (const part of ollama.stream('/api/chat', { body, signal: writing.signal })) {
      text += part.message?.content ?? ''
      answer.text = text // as text: what a model writes is data
    }
  } catch (error) {
    if (error.kind !== 'cancelled') field.setAttribute('error', error.message)
  } finally {
    writing = null
    send.disabled = false
    stop.hidden = true
  }
})
stop.addEventListener('click', () => {
  writing?.abort()
  question.focus() // the key that had it goes away
})

// ---- a model. The call is marked "changes", so the app asks the person first, each time.
fetching.addEventListener('submit', async (event) => {
  event.preventDefault()
  const wanted = name.value.trim()
  const row = name.closest('fd-field')
  if (!wanted || get.disabled) return
  row.removeAttribute('error')
  get.disabled = true
  far.hidden = false
  try {
    for await (const { completed, total } of ollama.stream('/api/pull', { body: { model: wanted } })) {
      if (total) far.setAttribute('value', String((completed ?? 0) / total))
    }
    await look(await ollama.status())
  } catch (error) {
    if (error.kind !== 'cancelled') row.setAttribute('error', error.message)
  } finally {
    get.disabled = false
    far.hidden = true
    far.removeAttribute('value')
  }
})

forge.on('local.changed', look)
look(await ollama.status())
