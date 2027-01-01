// The models that a person wrote down by themselves, which no list on this computer has: they are kept, for every place where
// one picks a model, and each can be changed and deleted there (panels/spec-finder.tsx).
import { validSpec } from './chats'
import { usePref } from './prefs'

const MOST = 40

const isOwn = (value: unknown): value is string[] => Array.isArray(value) && value.every((one) => typeof one === 'string' && validSpec(one))

const NONE: string[] = []

// placeOf is a model and where it runs: at another effort it is the same one.
const placeOf = (spec: string) => {
  const [alias, , harness = ''] = spec.split(':')
  return `${alias}:${harness}`
}

export function useOwnModels(): { own: string[]; keep: (spec: string, instead?: string) => void; drop: (spec: string) => void; put: (own: string[]) => void } {
  const [own, put] = usePref<string[]>('models.own', NONE, isOwn)
  return {
    own,
    // keep has one among them, in the place of the one that it is instead of.
    keep: (spec, instead = spec) => {
      const at = own.findIndex((one) => placeOf(one) === placeOf(instead))
      const others = own.filter((one, n) => n !== at && placeOf(one) !== placeOf(spec))
      put([...others.slice(0, at < 0 ? others.length : at), spec, ...(at < 0 ? [] : others.slice(at))].slice(-MOST))
    },
    drop: (spec) => put(own.filter((one) => one !== spec)),
    put,
  }
}
