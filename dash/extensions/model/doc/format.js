// format.js: a scene as text, always written the same way: one line for an object that fits in one, numbers short,
// and a list of points as wide as the page. So a change of one part is a change of its line, and git shows it so.

const WIDE = 120
const OPEN = new Set(['objects', 'children', 'materials', 'clips', 'tracks']) // these go down the page

const plain = (value) => value === null || typeof value !== 'object'

function inline(value) {
  if (Array.isArray(value)) return `[${value.map(inline).join(', ')}]`
  if (plain(value)) return JSON.stringify(value)
  const fields = Object.entries(value).filter(([, one]) => one !== undefined)
  return fields.length ? `{ ${fields.map(([key, one]) => `${JSON.stringify(key)}: ${inline(one)}`).join(', ')} }` : '{}'
}

const goesDown = (value) => !plain(value) && (Array.isArray(value) ? value.some(goesDown) : Object.entries(value).some(([key, one]) => (OPEN.has(key) && !plain(one) && Object.keys(one).length) || goesDown(one)))

function pretty(value, indent, room, down) {
  if (plain(value)) return JSON.stringify(value)
  const flat = down || goesDown(value) ? null : inline(value)
  if (flat !== null && flat.length <= room) return flat
  const deeper = `${indent}  `
  if (Array.isArray(value)) {
    if (!value.length) return '[]'
    // Points and numbers fill the lines; what is larger has a line of its own.
    if (value.every((one) => plain(one) || (Array.isArray(one) && one.every(plain)))) {
      const lines = ['']
      for (const one of value) {
        const text = inline(one)
        const last = lines.length - 1
        if (lines[last] && deeper.length + lines[last].length + text.length + 3 > WIDE) lines.push(text)
        else lines[last] = lines[last] ? `${lines[last]}, ${text}` : text
      }
      return `[\n${lines.map((line) => deeper + line).join(',\n')}\n${indent}]`
    }
    return `[\n${value.map((one) => deeper + pretty(one, deeper, WIDE - deeper.length - 1, false)).join(',\n')}\n${indent}]`
  }
  const fields = Object.entries(value).filter(([, one]) => one !== undefined)
  if (!fields.length) return '{}'
  // What is short stands together in the first lines, what goes down the page below it.
  const lines = []
  let line = ''
  const end = () => {
    if (line) lines.push(line)
    line = ''
  }
  for (const [key, one] of fields) {
    const name = `${JSON.stringify(key)}: `
    const open = OPEN.has(key) && !plain(one)
    const text = !open && !goesDown(one) ? inline(one) : null
    if (text !== null && !down && deeper.length + (line ? line.length + 2 : 0) + name.length + text.length + 1 <= WIDE) {
      line = line ? `${line}, ${name}${text}` : name + text
      continue
    }
    end()
    lines.push(name + pretty(one, deeper, WIDE - deeper.length - name.length - 1, open))
  }
  end()
  return `{\n${lines.map((one) => deeper + one).join(',\n')}\n${indent}}`
}

// one is any one thing as text, in the same way.
export const one = (value) => `${pretty(value, '', WIDE, false)}\n`
export const write = (scene) => `${pretty(scene, '', WIDE, true)}\n`
