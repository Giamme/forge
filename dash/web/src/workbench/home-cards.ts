// Home's cards (contract 8): what the feed shows beside the runs, from a registry. In this milestone
// only the app's own code adds to it (the harness updates); milestone W's Y21 connects an extension's
// manifest to it as the home.feed slot, each card then a sandboxed frame.
import { useSyncExternalStore, type ComponentType } from 'react'

export interface HomeCard {
  id: string
  // order places the card among the others, lowest first.
  order: number
  // Card draws the card, or nothing when it has nothing to say now.
  Card: ComponentType
}

const cards = new Map<string, HomeCard>()
const listeners = new Set<() => void>()
let list: readonly HomeCard[] = []

function changed() {
  list = [...cards.values()].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))
  for (const listener of [...listeners]) listener()
}

// registerHomeCard adds a card, or replaces the card with the same id. It returns the remover.
export function registerHomeCard(card: HomeCard): () => void {
  cards.set(card.id, card)
  changed()
  return () => {
    if (cards.get(card.id) !== card) return
    cards.delete(card.id)
    changed()
  }
}

// homeCards is the cards in their order.
export function homeCards(): readonly HomeCard[] {
  return list
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

// useHomeCards is homeCards, kept current.
export function useHomeCards(): readonly HomeCard[] {
  return useSyncExternalStore(subscribe, homeCards)
}
