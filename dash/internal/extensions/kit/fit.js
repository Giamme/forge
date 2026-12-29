// fit.js says whether a value can go from a page to the app, which writes it down as JSON, to weigh it and to keep it.
// The kit looks before it sends, the app at whatever comes. Two kinds of value cannot go though they are small to send.
// One that holds itself in two places is twice as long at each level: 30 levels stopped the window for 38 seconds. One
// that nests thousands of levels deep can be more than a browser writes, or even reads: Chrome loses the page it is
// for.

// unfit is why a value cannot go: 'large' for more values than a message has room for, 'deep' for one that nests over
// depth levels; '' when it can. It ends after as many values as a message has bytes.
export function unfit(value, { message, depth }) {
  let left = message
  const look = (one, levels) => {
    if (--left < 0) return 'large'
    if (!one || typeof one !== 'object') return ''
    // As JSON a list has a word for each place with nothing in it, and bytes have a name each.
    const length = Array.isArray(one) ? one.length : ArrayBuffer.isView(one) ? one.byteLength : 0
    if (length > left) return 'large'
    if (ArrayBuffer.isView(one)) return ''
    if (!levels) return 'deep'
    for (const inner of Object.values(one)) {
      const why = look(inner, levels - 1)
      if (why) return why
    }
    return ''
  }
  return look(value, depth)
}
