// The boxes on the page that no notice may lie over: those a message is typed in, a chat's composer or the steer line
// of a task, and the bar with the key that starts a run. The notices stand clear of them (components/ui/toast.tsx),
// also of one that comes, goes or grows while a notice is up.
const boxes = new Set<HTMLElement>()
const hears = new Set<() => void>()
const tell = () => hears.forEach((hear) => hear())
let sizes: ResizeObserver | undefined

// messageBox is the ref of one: the element is among them while it is there.
export function messageBox(box: HTMLElement | null) {
  if (!box) return
  sizes ??= new ResizeObserver(tell)
  boxes.add(box)
  sizes.observe(box)
  tell()
  return () => {
    boxes.delete(box)
    sizes?.unobserve(box)
    tell()
  }
}

// messageBoxes is where those of a window are. One in a tab behind another has no size.
export const messageBoxes = (page: Document): DOMRect[] => [...boxes].filter((box) => box.ownerDocument === page).map((box) => box.getBoundingClientRect())

// onMessageBoxes calls hear when one came, went or changed its size, until the function it returns is called.
export function onMessageBoxes(hear: () => void): () => void {
  hears.add(hear)
  return () => void hears.delete(hear)
}
