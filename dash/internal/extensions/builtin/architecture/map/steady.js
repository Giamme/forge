// steady.js: what joins two files without an import hangs on the rest of the project too (read/wires.js): a call leads
// nowhere once a second file answers it as well, and a word that a thirteenth file takes is no message of the project any
// more. So two states may differ in such a link though nobody touched either of its ends. That is no change.

// steadyIn answers a function for two states that are compared, before and after: steady(side, kind, wire) says of a
// call or a message of one side where the other has both of its ends, {from, to, line, answered, text}; null where one of
// them is not there, or where the call has another answer: then the link is new, or gone. there(side, path) is where the
// other side has a file.
export function steadyIn({ before, after }, there) {
  if (!before || !after) return () => null
  const known = new Map([before, after].map((state) => [state, null]))
  const said = (state) => {
    if (!known.get(state)) {
      const routes = new Set([...state.facts.values()].flatMap(({ offers }) => offers.filter(([, kind]) => kind === 'route').map(([, , text]) => text)))
      known.set(state, { routes, led: new Map(state.wires.calls.map(({ from, to, line }) => [`${from}\n${line}`, to])) })
    }
    return known.get(state)
  }
  const lineOf = (state, path, kind, fits) => state.facts.get(path)?.offers.find(([, one, text]) => one === kind && fits(text))?.[0]
  return (side, kind, { from, to, line, text }) => {
    const [here, other] = side === 'before' ? [before, after] : [after, before]
    const [a, b] = [there(side, from), there(side, to)]
    if (!other.facts.has(a) || !other.facts.has(b)) return null
    const same = (one) => one === text
    if (kind === 'sent') {
      const [sends, takes] = [lineOf(other, a, 'send', same), lineOf(other, b, 'take', same)]
      return sends && takes ? { from: a, to: b, line: sends, answered: takes, text } : null
    }
    const calls = here.facts.get(from).offers.filter(([at, one]) => at === line && one === 'call').map(([, , one]) => one)
    const asks = lineOf(other, a, 'call', (one) => calls.includes(one))
    const { routes, led } = said(other)
    if (!asks || !routes.has(text) || (led.get(`${a}\n${asks}`) ?? b) !== b) return null
    return { from: a, to: b, line: asks, answered: lineOf(other, b, 'route', same) ?? 0, text }
  }
}
