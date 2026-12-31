// design-desk.js: Design's tools for an AI over files in memory. Every test begins with a board of its own.
import { vi } from 'vitest'
import { Desk } from '../../../internal/extensions/builtin/design/ai/desk.js'
import { toolsOf } from '../../../internal/extensions/builtin/design/ai/tools.js'
import { fakeBridge } from './fake-bridge.js'

// drawsInJsdom gives jsdom what a frame is drawn with.
export function drawsInJsdom() {
  vi.stubGlobal('CSSStyleSheet', class { replaceSync() {} })
  vi.stubGlobal('CSS', { supports: (name, value) => value !== 'blurple' })
  Object.defineProperty(ShadowRoot.prototype, 'adoptedStyleSheets', { get() { return this.adopted ?? [] }, set(list) { this.adopted = list }, configurable: true })
  document.adoptedStyleSheets = []
  Range.prototype.getBoundingClientRect ??= () => document.head.getBoundingClientRect()
  Range.prototype.getClientRects ??= () => []
  HTMLCanvasElement.prototype.toDataURL = (type) => `data:${type};base64,` // it says no more than that it writes that kind
}

// deskOf answers {project, call, tools, use, text, steps, sent, page}: use calls a tool as an AI does, text reads a file of
// the board shop, steps are the titles of what was done to it, sent is what the pages of Design were told, and page.open
// says whether one of them is before the person. page.says is what the person answers a question of the AI there (ai/asks.js), null
// while no page is open, and page.asked are those questions.
// With rooted the files are the project's, by their paths in it, and else those of the folder of the boards.
export function deskOf(files, { rooted = false } = {}) {
  const project = fakeBridge(files, { rooted })
  const sent = []
  const heard = []
  const page = { open: false, says: null, asked: [] }
  // The page of Design that is before the person, as far as a question goes.
  const answers = ({ topic, data }) => {
    const tell = (message) => heard.forEach((hear) => hear(message))
    if (topic === 'design.ask' && page.says !== null) page.asked.push(data.question) && tell({ topic: 'design.heard', data: { id: data.id, page: 'one' } })
    if (topic === 'design.go') tell({ topic: 'design.said', data: { id: data.id, yes: page.says } })
  }
  const call = { ...project.bridge, by: 'Claude Code', project: { get: async () => ({ id: 'p1', name: 'shop', root: '/shop' }) }, bus: { send: async (message) => (sent.push(message), queueMicrotask(() => answers(message))) }, ui: { open: vi.fn(async () => {}), startRun: vi.fn(async () => ({ status: 'offered' })) } }
  const shown = async (_call, data) => (sent.push({ topic: 'show', data }), page.open)
  const tools = toolsOf(new Desk(document.body), { picture: async (blob) => ({ type: 'image', data: blob }), shown, bridge: { on: (_event, hear) => heard.push(hear) } })
  return {
    project,
    sent,
    page,
    call,
    tools,
    use: (name, input = {}) => tools[name](input, call),
    text: (path) => project.text(`${rooted ? 'design/boards/' : ''}shop/${path}`),
    steps: async () => ((await project.bridge.store.get({ key: 'steps:shop', scope: 'project' })).value?.list ?? []).map((step) => `${step.by}: ${step.title}`),
  }
}
