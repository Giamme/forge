// What follows the pointer as a panel or a tile is dragged by the empty part of its head: what its front tab says, and
// how many tabs come with it. dockview says "Multiple Panels (1)" there, of a single terminal too. The picture is made
// by hand: React would draw it once the browser has taken it already.
import type { DockviewApi } from 'dockview-react'

export function dragPictures(api: DockviewApi) {
  api.updateOptions({
    createGroupDragGhostComponent: (group) => {
      const element = document.createElement('div')
      element.dataset.slot = 'drag-picture'
      element.className =
        'flex h-7 max-w-80 items-center gap-1 rounded-key border border-rule-2 bg-module px-2.5 text-item whitespace-nowrap text-ink'
      const front = group.element.querySelector('.dv-active-tab')?.getAttribute('aria-label') ?? group.activePanel?.title ?? ''
      const name = document.createElement('span')
      name.className = 'min-w-0 truncate'
      name.textContent = front
      element.append(name)
      const more = group.panels.length - 1
      if (more > 0) {
        const others = document.createElement('span')
        others.className = 'text-muted-foreground'
        others.textContent = `and ${more} more`
        element.append(' ', others)
      }
      return { element, init: () => undefined }
    },
  })
}
