// wrong.js: what a person is told when the small model fails: what is wrong, and what helps. What only helps who mends it
// stands below that, and goes to the app, among the extension's problems.

// Told is an error whose words are for the person as they are.
export class Told extends Error {}

const GONE = 'The graphics card gave up on the small model, which needs 4 GB of its memory. Close other programs that use the card, then try again.'
const BROKE = 'The small model broke off. That is a fault in forge, not in your picture. Try again, or let the tracer draw it.'

// inWords is the error that a person gets for one of the model, of ONNX Runtime or of our own making. gone says whether the
// card was taken from the model.
export function inWords(error, gone = false) {
  if (error instanceof Told || error.kind) return error // the app's have a kind, and such words
  reportError(error)
  return new Told(`${gone ? GONE : BROKE}\n${String(error.message ?? error).slice(0, 300)}`, { cause: error })
}
