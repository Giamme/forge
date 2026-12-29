// What follows the pointer as a panel or a tile is dragged by the empty part of its head: what its front tab says, and
// how many tabs come with it. dockview says "Multiple Panels (1)" there, of a single terminal too. The picture is made
// by hand: React would draw it once the browser has taken it already.
import type { DockviewApi } from 'dockview-react'

// pictureOf is the small tile, to read over whatever lies under it.
function pictureOf(words: string, more = 0): HTMLElement {
  const element = document.createElement('div')
  element.dataset.slot = 'drag-picture'
  element.className = 'flex h-7 max-w-80 items-center gap-1 rounded-key border border-rule-2 bg-module px-2.5 text-item whitespace-nowrap text-ink'
  const name = document.createElement('span')
  name.className = 'min-w-0 truncate'
  name.textContent = words
  element.append(name)
  if (more > 0) {
    const others = document.createElement('span')
    others.className = 'text-muted-foreground'
    others.textContent = `and ${more} more`
    element.append(' ', others)
  }
  return element
}

export function dragPictures(api: DockviewApi) {
  api.updateOptions({
    createGroupDragGhostComponent: (group) => {
      const front = group.element.querySelector('.dv-active-tab')?.getAttribute('aria-label') ?? group.activePanel?.title ?? ''
      return { element: pictureOf(front, group.panels.length - 1), init: () => undefined }
    },
  })
}

// carry gives a drag that the app starts by itself, of a tab in the page's header or of a terminal in the sidebar, the
// same tile. The browser's own picture is the element as it stands: letters without a ground, which went over the words
// that say where it lands.
export function carry({ currentTarget, dataTransfer }: { currentTarget: Element; dataTransfer: DataTransfer }, words: string) {
  const picture = pictureOf(words)
  picture.style.cssText = 'position: absolute; top: -9999px'
  currentTarget.ownerDocument.body.append(picture)
  dataTransfer.setDragImage(picture, 30, -10) // where dockview has that of its own tabs
  setTimeout(() => picture.remove())
}
