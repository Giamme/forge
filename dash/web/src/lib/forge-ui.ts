// forge-ui's pure modules (ui/forge_ui/static), loaded as they are, like the stage: the model leaderboard's
// counting (modelstats.js), and the Skills and Agents screens' helpers (skillsview.js, agentsview.js:
// their render functions are never called here). Each is a plain script that sets a global, or a
// CommonJS module when the bundler gives it a module object; either way the app takes it from there, so
// the app words and counts what forge-ui does, from one copy of the code.
import { useSyncExternalStore } from 'react'

declare global {
  interface Window {
    ForgeModelStats?: unknown
    ForgeSkills?: unknown
    ForgeAgents?: unknown
  }
}

export type ForgeUIModule = 'modelstats' | 'skills' | 'agents'

const LOAD: Record<ForgeUIModule, () => Promise<unknown>> = {
  async modelstats() {
    // modelstats.js reads the run model as it loads, so that comes first.
    const runModel = await import('@forge-ui-static/runmodel.js')
    window.ForgeRunModel ??= runModel.default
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
}

export interface Loaded<T> {
  module: T | null
  failure: string | null // why it did not load
}

const NOTHING: Loaded<never> = { module: null, failure: null }
const loaded: Record<ForgeUIModule, Loaded<unknown>> = { modelstats: NOTHING, skills: NOTHING, agents: NOTHING }
const loading: Partial<Record<ForgeUIModule, Promise<void>>> = {}
const listeners: Record<ForgeUIModule, Set<() => void>> = { modelstats: new Set(), skills: new Set(), agents: new Set() }

function load(name: ForgeUIModule) {
  loading[name] ??= (async () => {
    try {
      const module = await LOAD[name]()
      if (!module) throw new Error(`${name} has no exports`)
      loaded[name] = { module, failure: null }
    } catch (error) {
      delete loading[name] // tried again the next time a panel asks
      loaded[name] = { module: null, failure: error instanceof Error ? error.message : String(error) }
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
const SUBSCRIBE: Record<ForgeUIModule, (listener: () => void) => () => void> = {
  modelstats: subscriber('modelstats'),
  skills: subscriber('skills'),
  agents: subscriber('agents'),
}

// useForgeUI is one of forge-ui's modules, once it has loaded.
export function useForgeUI<T>(name: ForgeUIModule): Loaded<T> {
  return useSyncExternalStore(SUBSCRIBE[name], () => loaded[name]) as Loaded<T>
}
