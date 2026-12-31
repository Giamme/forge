// bits.js: long work as steps, a generator that yields wherever it may be interrupted: somebody who waits for it has it whole,
// and a page does it in bits of a few ms while nobody waits (view/soon.js).

// whole has all of the steps done at once, and answers what they do.
export function whole(steps) {
  let step
  do step = steps.next()
  while (!step.done)
  return step.value
}

// each gives what work finds for one thing of a list after the other, and null before each: there it may be interrupted.
export function* each(list, work) {
  for (const one of list) {
    yield null
    yield* work(one)
  }
}

// sift answers those of a list that are to be kept, and may be interrupted before each.
export function* sift(list, isKept) {
  const kept = []
  for (const one of list) {
    yield null
    if (isKept(one)) kept.push(one)
  }
  return kept
}
