// groups.js: things that are joined in groups, two at a time, such as the faces of a body that hang together. A list says of
// each thing another one of its group, and of the one that stands for all of them that one itself: a thing by itself says
// itself, and up[topOf(up, a)] = topOf(up, b) makes the groups of two things one, for which that of b stands.

// topOf is the one that stands for the group of a thing. Each time it is asked the way there gets shorter.
export function topOf(up, i) {
  while (up[i] !== i) i = up[i] = up[up[i]]
  return i
}

// joinLow makes the groups of two things one. Of the two that stood for them the lesser stands for it.
export function joinLow(up, a, b) {
  const one = topOf(up, a)
  const two = topOf(up, b)
  up[Math.max(one, two)] = Math.min(one, two)
}
