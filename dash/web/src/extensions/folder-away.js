// The app around an extension's page whose project's folder is not there, and comes back: openPage loads the page from its
// own main.js, with a project of the files that lab has, and now(project) says which one is picked from then on. One page
// a test file: those of a test share a document, and draw into it for as long as it lasts.
import { readFileSync } from 'node:fs'
import { vi } from 'vitest'
import { drawsInJsdom } from './design-desk.js'
import { stage } from './page-app.js'

export const SHOP = { id: 'shop', name: 'Shop', root: '/home/ada/shop' }
export const AWAY = { ...SHOP, missing: true }

export async function openPage({ kit, id, page, load, lab: { bridge, emit }, project, state = null, more }) {
  drawsInJsdom()
  for (const name of ['ResizeObserver', 'IntersectionObserver']) vi.stubGlobal(name, class { observe() {} unobserve() {} disconnect() {} })
  vi.stubGlobal('OffscreenCanvas', class { getContext() { return { measureText: () => ({ width: 0 }) } } })
  Object.assign(URL, { createObjectURL: () => 'blob:1', revokeObjectURL: () => {} })
  vi.stubGlobal('requestAnimationFrame', (does) => setTimeout(does))
  vi.stubGlobal('cancelAnimationFrame', clearTimeout)
  stage(id, page && readFileSync(page, 'utf8'))
  const done = async () => {}
  kit.forge = {
    ...bridge,
    hello: Promise.resolve({ read_only: false, context: null, visible: true }),
    state: { get: async () => ({ state }), set: done },
    panel: { set: done, actions: done },
    commands: { set: done },
    chat: { context: async () => ({ running: false }) },
    models: { list: async () => ({ models: [] }) },
    files: { ...bridge.files, watch: done },
    ui: { ...bridge.ui, toast: done },
    project: { get: async () => project },
    for: () => bridge,
    ...more,
  }
  await load()
  return {
    now(next) {
      project = next
      return emit('project.changed', next)
    },
  }
}
