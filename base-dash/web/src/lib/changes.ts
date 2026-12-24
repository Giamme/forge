// What changed while one looks on. A page that opens shows many states at once, and none of them is news; one that changes
// under the eyes of the person is, and may say so once (the lamp's ring, the light along a run's stages).
import { useState } from 'react'

// useChanges is how often what is said of a thing changed since it is looked at. It is 0 at first, and 0 again when the
// same place on the page comes to show another thing.
export function useChanges(of: string | undefined, says: string): number {
  const [seen, setSeen] = useState({ of, says, changes: 0 })
  if (seen.of === of && seen.says === says) return seen.changes
  const changes = of !== undefined && seen.of === of ? seen.changes + 1 : 0
  setSeen({ of, says, changes })
  return changes
}
