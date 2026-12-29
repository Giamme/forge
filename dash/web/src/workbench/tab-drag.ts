// The drag of a page tab out of the page header (Z7): the header starts a native drag that names the
// panel; dockview, which does not know that drag, asks whether to take it (onUnhandledDragOver) and,
// when it is dropped on a group or beside one, says where (onDidDrop). The store then moves the panel
// there: a split of the main area, or a tab of another group. Undo puts it back.
export const TAB_DRAG_TYPE = 'application/x-forge-page-tab'

let dragged: string | null = null

export function startTabDrag(panel: string) {
  dragged = panel
}

export function endTabDrag() {
  dragged = null
}

export function draggedTab(): string | null {
  return dragged
}

// isTabDrag says whether a drag event carries a page tab.
export function isTabDrag(event: DragEvent | PointerEvent): boolean {
  return !!dragged && 'dataTransfer' in event && !!event.dataTransfer?.types.includes(TAB_DRAG_TYPE)
}
