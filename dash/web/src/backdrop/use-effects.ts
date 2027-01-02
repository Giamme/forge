// The one switch of what moves behind Home: the flame at the top of Home, and "Background effects" in Settings. Off stays off
// for every effect that comes later.
import { usePrefState } from '@/lib/prefs'
import type { Place } from './effect'

export const EFFECTS_KEY = 'app.background-effects'

const isBool = (value: unknown): value is boolean => typeof value === 'boolean'

export const useEffects = () => usePrefState(EFFECTS_KEY, true, isBool)

// Turned on, it begins with a blow where the key is.
const hearers = new Set<(at: Place) => void>()

export const strikeAt = (at: Place) => hearers.forEach((hear) => hear(at))

export function onStruck(hear: (at: Place) => void): () => void {
  hearers.add(hear)
  return () => void hearers.delete(hear)
}
