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
}

// deskOf answers {project, call, tools, use, text, steps, sent, page}: use calls a tool as an AI does, text reads a file of
// the board shop, steps are the titles of what was done to it, sent is what the pages of Design were told, and page.open
// says whether one of them is before the person.
export function deskOf(files) {
  const project = fakeBridge(files)
  const sent = []
  const call = { ...project.bridge, by: 'Claude Code', project: { get: async () => ({ id: 'p1', name: 'shop', root: '/shop' }) }, bus: { send: async (message) => void sent.push(message) }, ui: { open: vi.fn(async () => {}) } }
  const page = { open: false }
  const shown = async (_call, data) => (sent.push({ topic: 'show', data }), page.open)
  const tools = toolsOf(new Desk(document.body), { picture: async (blob) => ({ type: 'image', data: blob }), shown })
  return {
    project,
    sent,
    page,
    call,
    tools,
    use: (name, input = {}) => tools[name](input, call),
    text: (path) => project.text(`shop/${path}`),
    steps: async () => (await project.bridge.store.get({ key: 'steps:shop', scope: 'project' })).value.list.map((step) => `${step.by}: ${step.title}`),
  }
}
