// engine.js: the program of ONNX Runtime, as WebKit needs it, which Forge's own window on a Mac has. WebKit compiles what runs
// often once more, on the side, to be faster. With this program, whose functions can stop in their middle and go on later
// (Asyncify), that takes minutes and gigabytes, until the page is ended for it (bugs.webkit.org/show_bug.cgi?id=304810).
// Functions of more than 100,000 bytes it leaves alone. So the large ones of those that run often get that size here: by
// code behind their end, which never runs. It is not needed any more once the program is the one with JSPI: that asks for
// WebKit 625 (macOS 27), and on macOS 26 the window has 624, whatever Safari has there.
const LARGE = 100_001 // bytes
const [CODE, RETURN, NOTHING, END] = [10, 0x0f, 0x01, 0x0b] // the part of a program that holds its functions; three commands

// The functions of more than 5,000 bytes that a drawing of 60,000 tokens would run often, by their number in ONNX Runtime
// 1.31.1. WebKitGTK names them ("Not optimizing 37") with JSC_verboseOSR=1, JSC_omgAllowlist=<a file with another number> and,
// for a drawing of 3,000 tokens, JSC_thresholdForOMGOptimizeAfterWarmUp=2500.
const OFTEN = new Set([
  37, 93, 106, 143, 183, 269, 597, 664, 846, 910, 921, 958, 1055, 1279, 1301, 1310, 1394, 1486, 1619, 1682, 1689, 1719,
  1766, 1776, 1783, 1814, 1825, 1857, 1865, 1998, 2158, 2315, 2368, 2407, 2791, 2917, 3014, 3017, 3653, 3739, 3741, 3757,
  3808, 3979, 4003, 4252, 4281, 4315, 4316, 4417, 4532, 4544, 4552, 4598, 4619, 4626, 4628, 4662, 4705, 5106, 5119, 5211,
  5265, 5356, 5357, 5719, 5740, 6572, 7971, 7987, 8131, 8678, 8684, 10342, 10426, 10513, 10583, 10642, 10797, 10851, 10866,
  11078, 11088, 11219, 11222, 11369, 11387, 11390, 11634, 13643, 13644, 13651, 13652, 13653, 13654, 13659, 13660, 13661,
  13663, 13664, 13665, 13666, 13667, 13669, 13670, 13673, 13674, 13677, 13679, 13680, 13684, 13687, 13690, 13691, 13692,
  13693, 13694, 13695, 13696, 13697, 13704, 13707, 13765, 13839, 13871,
])

// inLeb writes a number as a program has it.
const inLeb = (n) => (n < 128 ? [n] : [(n % 128) + 128, ...inLeb(Math.floor(n / 128))])

// fitted answers the program as this browser needs it.
export const fitted = (program) => (navigator.vendor.startsWith('Apple') ? calm(program) : program)

// calm answers the program with these functions made large. All else in it stays as it is.
export function calm(program, often = OFTEN) {
  let at = 8
  const number = () => {
    const byte = program[at++]
    return byte < 128 ? byte : byte - 128 + 128 * number()
  }
  while (program[at] !== CODE) {
    at++
    const size = number()
    at += size
  }
  const from = at++
  const size = number()
  const end = at + size
  const parts = []
  let done = at // the program is in the parts up to there
  const functions = number()
  for (let i = 0; i < functions; i++) {
    const start = at
    const size = number()
    if (often.has(i) && size < LARGE) {
      const more = new Uint8Array(LARGE - (size - 1)).fill(NOTHING)
      more[0] = RETURN
      more[more.length - 1] = END
      parts.push(program.subarray(done, start), inLeb(LARGE), program.subarray(at, at + size - 1), more)
      done = at + size
    }
    at += size
  }
  parts.push(program.subarray(done, end))
  const code = parts.reduce((sum, { length }) => sum + length, 0)
  const all = [program.subarray(0, from), [CODE], inLeb(code), ...parts, program.subarray(end)]
  const calmed = new Uint8Array(all.reduce((sum, { length }) => sum + length, 0))
  let to = 0
  for (const part of all) {
    calmed.set(part, to)
    to += part.length
  }
  return calmed
}
