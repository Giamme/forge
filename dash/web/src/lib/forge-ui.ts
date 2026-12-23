// forge-ui's pure modules (ui/forge_ui/static), loaded as they are, like the stage: the run model's
// replay and critical path (runmodel.js), the model leaderboard's counting (modelstats.js), the helpers of the Skills, Agents, Worktrees and Disk screens (skillsview.js,
// agentsview.js, worktreesview.js, storageview.js), the files heatmap's matrix (files.js), and the
// verification view's model and the environment banner's problems (verifyview.js, checksview.js). Their
// render functions are never called here. Each is a plain script that sets a global, or a CommonJS module when the bundler gives it
// a module object; either way the app takes it from there, so the app words and counts what forge-ui
// does, from one copy of the code.
import { useSyncExternalStore } from 'react'
import { loadCode, notLoaded } from './again'

declare global {
  interface Window {
    ForgeModelStats?: unknown
    ForgeSkills?: unknown
    ForgeAgents?: unknown
    ForgeWorktrees?: unknown
    ForgeStorage?: unknown
    ForgeFiles?: unknown
    ForgeVerify?: unknown
    ForgeChecks?: unknown
  }
}

export type ForgeUIModule = 'runmodel' | 'modelstats' | 'skills' | 'agents' | 'worktrees' | 'storage' | 'files' | 'verify' | 'checks'

// runModel is forge-ui's run model, which modelstats.js and checksview.js read as they load.
async function runModel() {
  const model = await import('@forge-ui-static/runmodel.js')
  window.ForgeRunModel ??= model.default
}

const LOAD: Record<ForgeUIModule, () => Promise<unknown>> = {
  async runmodel() {
    await runModel()
    return window.ForgeRunModel
  },
  async modelstats() {
    await runModel()
    const stats = await import('@forge-ui-static/modelstats.js')
    window.ForgeModelStats ??= stats.default
    return window.ForgeModelStats
  },
  async skills() {
    const skills = await import('@forge-ui-static/skillsview.js')
    window.ForgeSkills ??= skills.default
    return window.ForgeSkills
  },
  async agents() {
    const agents = await import('@forge-ui-static/agentsview.js')
    window.ForgeAgents ??= agents.default
    return window.ForgeAgents
  },
  async worktrees() {
    const worktrees = await import('@forge-ui-static/worktreesview.js')
    window.ForgeWorktrees ??= worktrees.default
    return window.ForgeWorktrees
  },
  async storage() {
    const storage = await import('@forge-ui-static/storageview.js')
    window.ForgeStorage ??= storage.default
    return window.ForgeStorage
  },
  async files() {
    const files = await import('@forge-ui-static/files.js')
    window.ForgeFiles ??= files.default
    return window.ForgeFiles
  },
  async verify() {
    const verify = await import('@forge-ui-static/verifyview.js')
    window.ForgeVerify ??= verify.default
    return window.ForgeVerify
  },
  async checks() {
    await runModel()
    const checks = await import('@forge-ui-static/checksview.js')
    window.ForgeChecks ??= checks.default
    return window.ForgeChecks
  },
}

export interface Loaded<T> {
  module: T | null
  failure: string | null // why it did not load
}

const NOTHING: Loaded<never> = { module: null, failure: null }
// Tried again and again, the code still did not come (lib/again.ts): an app updated since has it under another name.
const GONE = 'the app was updated while this page was open, or it is not running. Load the page again'
const MODULES = Object.keys(LOAD) as ForgeUIModule[]

// each is one value per module.
function each<T>(make: (name: ForgeUIModule) => T): Record<ForgeUIModule, T> {
  const out = {} as Record<ForgeUIModule, T>
  for (const name of MODULES) out[name] = make(name)
  return out
}

const loaded = each<Loaded<unknown>>(() => NOTHING)
const loading: Partial<Record<ForgeUIModule, Promise<void>>> = {}
const listeners = each(() => new Set<() => void>())

function load(name: ForgeUIModule) {
  loading[name] ??= (async () => {
    try {
      const module = await loadCode(LOAD[name])
      if (!module) throw new Error(`${name} has no exports`)
      loaded[name] = { module, failure: null }
    } catch (error) {
      delete loading[name] // tried again the next time a panel asks
      loaded[name] = { module: null, failure: notLoaded(error) ? GONE : error instanceof Error ? error.message : String(error) }
    }
    for (const listener of listeners[name]) listener()
  })()
}

function subscriber(name: ForgeUIModule) {
  return (listener: () => void) => {
    listeners[name].add(listener)
    load(name)
    return () => listeners[name].delete(listener)
  }
}

// One subscribe per module, made once: useSyncExternalStore resubscribes when it changes.
const SUBSCRIBE = each(subscriber)

// useForgeUI is one of forge-ui's modules, once it has loaded.
export function useForgeUI<T>(name: ForgeUIModule): Loaded<T> {
  return useSyncExternalStore(SUBSCRIBE[name], () => loaded[name]) as Loaded<T>
}
