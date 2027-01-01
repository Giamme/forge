// The one switch of what moves behind Home: the flame at the top of Home, and "Background effects" in Settings. Off stays off
// for every effect that comes later.
import { useEffect, useState } from 'react'
import { usePrefState } from '@/lib/prefs'
import type { Place } from './effect'
import { cardOf } from './molten'
import { effectOf } from './season'

export const EFFECTS_KEY = 'app.background-effects'

const isBool = (value: unknown): value is boolean => typeof value === 'boolean'

export const useEffects = () => usePrefState(EFFECTS_KEY, true, isBool)

let card: boolean | undefined

// canShow says whether this window can draw today's effect at all: the metal needs a graphics card. It looks once.
export function canShow(today = new Date()): boolean {
  if (effectOf(today) !== 'molten') return true
  if (card === undefined) {
    const gl = cardOf(document.createElement('canvas'))
    gl?.getExtension('WEBGL_lose_context')?.loseContext()
    card = !!gl
  }
  return card
}

// useCanShow is the same for what is drawn: yes until it has looked, a moment after the page is there.
export function useCanShow(): boolean {
  const [can, setCan] = useState(card ?? true)
  useEffect(() => {
    const look = setTimeout(() => setCan(canShow()))
    return () => clearTimeout(look)
  }, [])
  return can
}

// Turned on, it begins with a blow where the key is.
const hearers = new Set<(at: Place) => void>()

export const strikeAt = (at: Place) => hearers.forEach((hear) => hear(at))

export function onStruck(hear: (at: Place) => void): () => void {
  hearers.add(hear)
  return () => void hearers.delete(hear)
}
