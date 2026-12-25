// Branches: a read-only panel. It reads the picked project's branches through its one declared action
// (a fixed git for-each-ref line), and reads them again when another project is picked. The app runs
// a read at once; nothing here can change the repository.
import { forge } from './~kit/forge-kit.js'

const list = document.getElementById('branches')
const none = document.getElementById('none')
const count = document.getElementById('count')
const copy = document.getElementById('copy')
const again = document.getElementById('again')

let picked = ''
function pick(name) {
  picked = name
  list.current = name
  copy.disabled = !name
}

function showEmpty(heading, description) {
  none.setAttribute('heading', heading)
  none.setAttribute('description', description)
  none.hidden = false
  list.hidden = true
  count.textContent = '0'
  pick('')
}

// Each reading has a number. git takes longer in a large repository than in a small one, so the answer that comes last may
// be of the project before: only the newest reading shows anything.
let reading = 0

async function read() {
  const mine = ++reading
  again.disabled = true
  try {
    const { stdout, stderr, code } = await forge.act('branches')
    if (mine !== reading) return
    if (code !== 0) {
      showEmpty('The branches could not be read', stderr.trim().split('\n')[0] || `git ended with ${code}.`)
      return
    }
    // One line per branch: name, when, subject, separated by tabs (the action's --format).
    const items = stdout
      .split('\n')
      .filter(Boolean)
      .map((line) => {
        const [name, when, subject] = line.split('\t')
        return { id: name, title: name, meta: `${when} · ${subject ?? ''}`, lamp: 'off' }
      })
    if (items.length === 0) {
      showEmpty('No branches yet', 'This repository has no commit yet.')
      return
    }
    list.items = items
    if (!items.some(({ id }) => id === picked)) pick('')
    list.hidden = false
    none.hidden = true
    count.textContent = String(items.length)
  } catch (error) {
    // A ForgeError has a kind: permission, invalid, unavailable, timeout, busy, too_large, cancelled.
    if (mine === reading) showEmpty('The branches could not be read', error.message)
  } finally {
    if (mine === reading) again.disabled = false
  }
}

list.addEventListener('select', (event) => pick(event.detail.id))
// ui.copy works only from a click or a key in the frame (api.json marks it click), so it is called
// straight from the click, never later.
copy.addEventListener('click', () => picked && forge.ui.copy({ text: picked }))
again.addEventListener('click', read)

// Without a project, or while its folder is gone, the app says so in the page's place (needs in the manifest).
// Nothing of the project before stays while the next one is read.
function begin(project) {
  reading++
  list.hidden = none.hidden = true
  count.textContent = '…'
  pick('')
  return project && !project.missing && read()
}
forge.on('project.changed', begin)
await begin(await forge.project.get())
