// Tagger: a panel with one action that changes something. "tag" is declared with changes: true, so the
// app shows the person the exact command (git tag v1.2.0 1a2b3c4) in its confirm dialog before it runs,
// and read-only mode refuses it. The fields are checked against their patterns first, by the app.
import { forge } from './~kit/forge-kit.js'

const commits = document.getElementById('commits')
const none = document.getElementById('none')
const again = document.getElementById('again')
const form = document.getElementById('form')
const name = document.getElementById('name')
const field = name.closest('fd-field')
const tag = document.getElementById('tag')
const tags = document.getElementById('tags')

const VERSION = /^v[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,4}$/ // the same pattern as the manifest's field
let picked = ''

function ready() {
  tag.disabled = !picked || !VERSION.test(name.value.trim())
}

async function read() {
  again.disabled = true
  try {
    const log = await forge.act('commits')
    const items = log.stdout
      .split('\n')
      .filter(Boolean)
      .map((line) => {
        const [sha, ...subject] = line.split(' ')
        return { id: sha, title: subject.join(' '), meta: sha, lamp: 'off' }
      })
    commits.items = items
    commits.hidden = items.length === 0
    none.hidden = items.length > 0
    if (items.length === 0) none.setAttribute('heading', log.code === 0 ? 'No commits yet' : 'The commits could not be read')
    const list = await forge.act('tags')
    tags.clear()
    tags.append(list.stdout.trimEnd() || 'No tags yet.')
  } catch (error) {
    none.setAttribute('heading', 'The commits could not be read')
    none.setAttribute('description', error.message)
    none.hidden = false
    commits.hidden = true
  } finally {
    again.disabled = false
  }
}

commits.addEventListener('select', (event) => {
  picked = event.detail.id
  commits.current = picked
  ready()
})
name.addEventListener('input', () => {
  field.setAttribute('error', name.value && !VERSION.test(name.value.trim()) ? 'A version looks like v1.2.0.' : '')
  ready()
})

form.addEventListener('submit', async (event) => {
  event.preventDefault()
  if (tag.disabled) return
  tag.disabled = true
  try {
    // The app asks the person first; this answers once the command ended.
    const { code, stderr } = await forge.act('tag', { name: name.value.trim(), commit: picked })
    if (code === 0) {
      await forge.ui.toast({ title: `Tagged ${picked} as ${name.value.trim()}`, lamp: 'green' })
      name.value = ''
      await read()
    } else {
      field.setAttribute('error', stderr.trim().split('\n')[0] || `git ended with ${code}.`)
    }
  } catch (error) {
    // cancelled: the person said no in the dialog. permission: read-only mode, or not granted.
    if (error.kind !== 'cancelled') field.setAttribute('error', error.message)
  } finally {
    ready()
  }
})
tag.addEventListener('click', () => form.requestSubmit())
again.addEventListener('click', read)

// Without a project, or while its folder is gone, the app says so in the page's place (needs in the manifest).
function begin(project) {
  picked = ''
  ready()
  if (project && !project.missing) read()
}
forge.on('project.changed', begin)
begin(await forge.project.get())
