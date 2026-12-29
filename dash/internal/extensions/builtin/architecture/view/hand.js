// hand.js: what the app does only for the page the person's last press went to: copy a text, save a file. A choice in a
// key of the app's header, in its menu over the map or in its palette is told here while that is still closing: the
// keyboard comes back to this page a moment later, or stays where the palette was opened, elsewhere in the app.

const LOOK = 40 // ms

// byHand waits for the keyboard, which mostly is here already, but not for long. It answers whether it is.
async function byHand(most) {
  const end = Date.now() + most
  while (!document.hasFocus()) {
    if (Date.now() >= end) return false
    await new Promise((next) => setTimeout(next, LOOK))
  }
  return true
}

// give does what was asked for if the app lets this page. Else keep is told, to leave a key for it over the map: a press
// on that is one on this page. what is {ready, key, icon, run}: that it is ready, in words, and what the key says.
export async function give(what, keep, most = 1000) {
  if (await byHand(most)) {
    try {
      return await what.run()
    } catch (error) {
      if (error.kind !== 'permission') throw error // the press was too long ago
    }
  }
  return keep(what)
}
