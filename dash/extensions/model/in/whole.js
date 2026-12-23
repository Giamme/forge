// whole.js: takes the triangles out of a file's bodies that have a corner nowhere: one that is no number, as a program
// writes it that divided by nothing. A single one of them would leave the whole body without a place and a size.

// whole does so in a group of three.js. How many triangles a geometry lost is in its userData.
export function whole(three) {
  const all = new Set()
  three.traverse(({ isMesh, geometry }) => void (isMesh && geometry.attributes.position && all.add(geometry)))
  for (const geometry of all) {
    const { position } = geometry.attributes
    const nowhere = new Set()
    for (let i = 0; i < position.count; i++) if (!Number.isFinite(position.getX(i) + position.getY(i) + position.getZ(i))) nowhere.add(i)
    if (nowhere.size) without(geometry, nowhere)
  }
  return three
}

function without(geometry, nowhere) {
  const { index, groups, attributes: { position } } = geometry // prettier-ignore
  const total = index?.count ?? position.count
  const kept = []
  const runs = (groups.length ? groups : [{ start: 0, count: total }]).map(({ start, count, materialIndex }) => {
    const from = kept.length
    for (let i = start; i + 2 < Math.min(start + count, total); i += 3) {
      const corners = [i, i + 1, i + 2].map((one) => (index ? index.getX(one) : one))
      if (!corners.some((one) => nowhere.has(one))) kept.push(...corners)
    }
    return [from, kept.length - from, materialIndex]
  })
  geometry.userData.lost = Math.floor(total / 3) - kept.length / 3
  geometry.setIndex(kept)
  if (groups.length) {
    geometry.clearGroups()
    for (const run of runs) geometry.addGroup(...run)
  }
  // They stand where another does from here on, so that no size comes of them.
  let some = 0
  while (nowhere.has(some)) some++
  const place = some < position.count ? [position.getX(some), position.getY(some), position.getZ(some)] : [0, 0, 0]
  for (const one of nowhere) position.setXYZ(one, ...place)
}
