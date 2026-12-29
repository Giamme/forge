// A key that somebody composes a word with (Japanese, Chinese, Korean, an accent) belongs to that word: the Enter that
// takes it, the Escape that gives it up, the arrows among what is offered. Nothing of the app hears of such a key, or it
// would send, close or go somewhere; the field has it all the same. The pages of extensions have this from the kit.
//
// Safari says that a word is done before it tells of the key that did it. That key has the number 229, as all of them had
// before there was isComposing: https://bugs.webkit.org/show_bug.cgi?id=165004
const composes = (event: KeyboardEvent) => event.isComposing || event.keyCode === 229

export function keepComposing(win: Window): () => void {
  const key = (event: KeyboardEvent) => {
    // A terminal composes in a field of its own, by these very keys.
    if (composes(event) && !(event.target as Element | null)?.closest?.('.xterm')) event.stopImmediatePropagation()
  }
  win.addEventListener('keydown', key, true)
  return () => win.removeEventListener('keydown', key, true)
}
