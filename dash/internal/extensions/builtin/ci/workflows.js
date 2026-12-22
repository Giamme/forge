// Workflows: the picked project's GitHub Actions workflows, each with its state and the time its recent
// runs took. A picked one can be started with its inputs (workflow_dispatch), turned on or off, or
// shown in the CI runs panel. Each change asks first, with its gh line.
import { change, forge, ghState, read, readText, setWords, showEmpty, took, whenProjectChanges } from './ci.js'

const list = document.getElementById('list')
const nothing = document.getElementById('nothing')
const empty = document.getElementById('empty')
const action = document.getElementById('action')
const count = document.getElementById('count')
const repoLine = document.getElementById('repo')
const picked = document.getElementById('picked')
const pickedName = document.getElementById('picked-name')
const pickedFacts = document.getElementById('picked-facts')
const toggle = document.getElementById('toggle')
const startForm = document.getElementById('start')
const ref = document.getElementById('ref')
const inputsBox = document.getElementById('inputs')

let workflows = []
let spent = new Map() // workflow id -> {ms, runs}
let current = null
let inputs = [] // the picked workflow's workflow_dispatch inputs
let defaultBranch = ''

async function load(fresh = false) {
  const gh = await ghState(fresh)
  if (!gh.repo) {
    list.hidden = repoLine.hidden = count.hidden = picked.hidden = true
    nothing.hidden = false
    showEmpty(empty, action, gh)
    return
  }
  repoLine.textContent = gh.repo.nameWithOwner
  repoLine.hidden = false
  defaultBranch = gh.repo.defaultBranchRef?.name ?? ''
  try {
    const [found, runs] = await Promise.all([read('workflows'), read('runs').catch(() => [])])
    workflows = found
    spent = new Map()
    for (const run of runs) {
      if (!run.startedAt || run.status !== 'completed') continue
      const ms = Math.max(0, new Date(run.updatedAt).getTime() - new Date(run.startedAt).getTime())
      const was = spent.get(run.workflowDatabaseId) ?? { ms: 0, runs: 0 }
      spent.set(run.workflowDatabaseId, { ms: was.ms + ms, runs: was.runs + 1 })
    }
  } catch (error) {
    list.hidden = count.hidden = true
    nothing.hidden = false
    showEmpty(empty, action, { heading: 'The workflows could not be read', description: error.message })
    return
  }
  count.textContent = String(workflows.length)
  count.hidden = false
  list.items = workflows.map((w) => ({ id: String(w.id), title: w.name, meta: [w.path, stateWords(w.state), spentWords(w.id)].filter(Boolean).join(' · '), lamp: w.state === 'active' ? 'green' : 'off' }))
  list.hidden = workflows.length === 0
  nothing.hidden = workflows.length > 0
  if (!workflows.length) showEmpty(empty, action, { heading: 'No workflows', description: 'This repository has no GitHub Actions workflow.' })
  window.ciReady = true // for the end-to-end pass
  if (current) {
    const again = workflows.find((w) => w.id === current.id)
    if (again) void show(again, false)
    else picked.hidden = true
  }
}

function stateWords(state) {
  return state === 'active' ? 'on' : state === 'disabled_manually' ? 'turned off' : (state ?? '').replace(/_/g, ' ')
}

function spentWords(id) {
  const s = spent.get(id)
  if (!s) return ''
  const start = new Date(0).toISOString()
  return `${took(start, new Date(s.ms).toISOString())} over its last ${s.runs} run${s.runs === 1 ? '' : 's'}`
}

async function show(workflow, readInputs = true) {
  current = workflow
  pickedName.textContent = workflow.name
  pickedFacts.textContent = [workflow.path, stateWords(workflow.state), spentWords(workflow.id)].filter(Boolean).join(' · ')
  setWords(toggle, workflow.state === 'active' ? 'Turn off…' : 'Turn on…')
  picked.hidden = false
  if (!readInputs) return
  startForm.hidden = true
  try {
    const { text } = await readText('workflow-yaml', { workflow: String(workflow.id) })
    if (current !== workflow) return
    const dispatch = dispatchInputs(text)
    if (!dispatch) return // it cannot be started by hand
    inputs = dispatch
    if (!ref.value) ref.value = defaultBranch
    drawInputs()
    startForm.hidden = false
  } catch (error) {
    forge.ui.toast({ title: 'Its file could not be read', description: error.message, lamp: 'red' })
  }
}

// dispatchInputs reads a workflow file's workflow_dispatch inputs: null when it has no
// workflow_dispatch, else [{name, description, required, default, type, options}]. It reads only that
// part of the YAML, by its indentation.
export function dispatchInputs(yaml) {
  const lines = yaml.split('\n')
  const indent = (line) => line.length - line.trimStart().length
  const at = lines.findIndex((line) => /^\s*workflow_dispatch\s*:/.test(line))
  if (at < 0) return null
  const found = []
  const base = indent(lines[at])
  let i = at + 1
  let inputsIndent = -1
  for (; i < lines.length; i++) {
    const line = lines[i]
    if (!line.trim() || line.trim().startsWith('#')) continue
    if (indent(line) <= base) return found
    if (/^\s*inputs\s*:/.test(line)) {
      inputsIndent = indent(line)
      i++
      break
    }
  }
  if (inputsIndent < 0) return found
  let input = null
  let inOptions = false
  for (; i < lines.length; i++) {
    const line = lines[i]
    if (!line.trim() || line.trim().startsWith('#')) continue
    const depth = indent(line)
    if (depth <= inputsIndent) break
    const text = line.trim()
    if (!input || depth <= input.depth) {
      const name = text.match(/^([A-Za-z_][A-Za-z0-9_-]*)\s*:/)
      if (!name) continue
      input = { depth, name: name[1], description: '', required: false, default: '', type: 'string', options: [] }
      found.push(input)
      inOptions = false
      continue
    }
    if (inOptions && text.startsWith('- ')) {
      input.options.push(unquote(text.slice(2)))
      continue
    }
    const pair = text.match(/^([a-z_]+)\s*:\s*(.*)$/)
    if (!pair) continue
    inOptions = pair[1] === 'options' && !pair[2]
    if (pair[1] === 'description') input.description = unquote(pair[2])
    if (pair[1] === 'required') input.required = pair[2].trim() === 'true'
    if (pair[1] === 'default') input.default = unquote(pair[2])
    if (pair[1] === 'type') input.type = pair[2].trim()
  }
  return found.map(({ depth: _depth, ...rest }) => rest)
}

function unquote(value) {
  const v = value.trim()
  return /^(['"]).*\1$/.test(v) ? v.slice(1, -1) : v
}

function drawInputs() {
  inputsBox.replaceChildren(
    ...inputs.map((input, index) => {
      const field = document.createElement('fd-field')
      field.setAttribute('label', input.required ? `${input.name} (needed)` : input.name)
      if (input.description) field.setAttribute('help', input.description)
      let control
      if (input.type === 'choice' && input.options.length) {
        control = document.createElement('select')
        control.className = 'fd-input'
        control.append(...input.options.map((o) => new Option(o, o)))
        control.value = input.default || input.options[0]
      } else if (input.type === 'boolean') {
        control = document.createElement('select')
        control.className = 'fd-input'
        control.append(new Option('true', 'true'), new Option('false', 'false'))
        control.value = input.default === 'true' ? 'true' : 'false'
      } else {
        control = document.createElement('input')
        control.className = 'fd-input'
        control.value = input.default
        control.spellcheck = false
      }
      control.id = `input-${index}`
      control.dataset.input = input.name
      field.append(control)
      return field
    }),
  )
}

startForm.addEventListener('submit', (event) => {
  event.preventDefault()
  if (!current) return
  const values = {}
  for (const control of inputsBox.querySelectorAll('[data-input]')) values[control.dataset.input] = control.value
  const missing = inputs.filter((input) => input.required && !values[input.name])
  if (missing.length) {
    forge.ui.toast({ title: `Give ${missing.map((m) => m.name).join(', ')} first`, lamp: 'amber' })
    return
  }
  void change('dispatch', { workflow: String(current.id), ref: ref.value.trim(), inputs: JSON.stringify(values) }, `${current.name} started`)
})

toggle.addEventListener('click', async () => {
  if (!current) return
  const on = current.state !== 'active'
  if (await change(on ? 'enable' : 'disable', { workflow: String(current.id) }, `${current.name} turned ${on ? 'on' : 'off'}`)) void load()
})

document.getElementById('show-runs').addEventListener('click', async () => {
  if (!current) return
  await forge.store.set({ key: 'runs-of', value: current.name, scope: 'project' })
  await forge.ui.open({ panel: 'runs' })
})

list.addEventListener('select', (event) => {
  const workflow = workflows.find((w) => String(w.id) === event.detail.id)
  if (workflow) void show(workflow)
})
document.getElementById('refresh').addEventListener('click', () => void load(true))
whenProjectChanges(load)
void load()
