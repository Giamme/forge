// The Extensions sidebar's blocks (Z17, contract 8): what Views shows for an extension above the links
// to its panels, from a registry. In this milestone only the app's own code adds to it; milestone W's
// Y21 connects an extension's manifest to it as the sidebar.view slot, each block then a sandboxed
// frame.
import { useSyncExternalStore, type ComponentType } from 'react'

export interface SideBlock {
  id: string
  // extension is the id of the extension whose Views block this is.
  extension: string
  // order places the block among the extension's others, lowest first.
  order: number
  // Block draws the block, or nothing when it has nothing to show now.
  Block: ComponentType
}

const blocks = new Map<string, SideBlock>()
const listeners = new Set<() => void>()
let list: readonly SideBlock[] = []

function changed() {
  list = [...blocks.values()].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))
  for (const listener of [...listeners]) listener()
}

// registerSideBlock adds a block, or replaces the block with the same id. It returns the remover.
export function registerSideBlock(block: SideBlock): () => void {
  blocks.set(block.id, block)
  changed()
  return () => {
    if (blocks.get(block.id) !== block) return
    blocks.delete(block.id)
    changed()
  }
}

// sideBlocks is every block in its order.
export function sideBlocks(): readonly SideBlock[] {
  return list
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

// useSideBlocks is sideBlocks, kept current.
export function useSideBlocks(): readonly SideBlock[] {
  return useSyncExternalStore(subscribe, sideBlocks)
}
