// The page of an extension is a hundred files and more, and they are read on the thread that draws the app. So a page that
// nobody sees yet, as its panel is behind another tab, lets the app and what is in front go first: it loads once nothing new
// has come for a moment, and one such page after another.
const REST = 2000 // ms
const EACH = 500 // ms between two

const waiting: (() => void)[] = []
let timer: ReturnType<typeof setTimeout> | undefined

function next() {
  waiting.shift()?.()
  timer = waiting.length ? setTimeout(next, EACH) : undefined
}

// turn calls then when it is its turn. It answers what calls it off.
export function turn(then: () => void): () => void {
  waiting.push(then)
  clearTimeout(timer)
  timer = setTimeout(next, REST)
  return () => {
    const at = waiting.indexOf(then)
    if (at >= 0) waiting.splice(at, 1)
  }
}
