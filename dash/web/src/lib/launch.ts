// What a session you open starts with (the launcher of Terminals and of a harness's row; Settings, Harness
// defaults): the harness and the folder picked last, and the model of each harness.
import { usePref } from './prefs'

export const SHELL = 'shell' // a plain shell, where a harness's id would stand

// Launch is what the launcher opens.
export interface Launch {
  harness: string // SHELL, or a harness's id
  dir: string // "": the home folder
  model: string // a registry alias; "": the harness's own default
}

export const LAUNCH_HARNESS_KEY = 'terminal.launch.harness'
export const LAUNCH_DIR_KEY = 'terminal.launch.dir'
export const LAUNCH_MODELS_KEY = 'terminal.launch.models'

const isText = (value: unknown): value is string => typeof value === 'string'
const isModels = (value: unknown): value is Record<string, string> =>
  typeof value === 'object' && value !== null && !Array.isArray(value) && Object.values(value).every(isText)
const NONE: Record<string, string> = {}

export function useLaunchHarness() {
  return usePref(LAUNCH_HARNESS_KEY, SHELL, isText)
}

// useLaunchDir is the folder: '' is the home folder.
export function useLaunchDir() {
  return usePref(LAUNCH_DIR_KEY, '', isText)
}

// useLaunchModels are the models by harness, each an alias of forge's registry; a harness that is not in it starts
// with its own default.
export function useLaunchModels(): [Record<string, string>, (harness: string, model: string) => void] {
  const [models, setModels] = usePref(LAUNCH_MODELS_KEY, NONE, isModels)
  const set = (harness: string, model: string) => {
    const next = { ...models }
    if (model) next[harness] = model
    else delete next[harness]
    setModels(next)
  }
  return [models, set]
}
