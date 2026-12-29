// mix.js: the lines of a script put one after the other, as they are played and as they are saved.
const LEAD = 0.05 // seconds of silence before the first word, which some players swallow
const TAIL = 0.3 // and after the last

// mix answers {samples, words: [{text, from, to, line, who}]}. A line is {id, who, text, sound: {pieces: [{samples, marks}]},
// pause}: marks are the times of its words (engine/voice.js), pause the seconds of silence after it.
export function mix(lines, rate) {
  const whole = [Math.round(LEAD * rate)]
  const parts = []
  let at = whole[0]
  const words = []
  lines.forEach(({ id, who, text, sound, pause = 0 }, i) => {
    for (const { samples, marks } of sound.pieces) {
      for (const mark of marks) words.push({ text: text.slice(mark.at, mark.end), from: at / rate + mark.from, to: at / rate + mark.to, line: id, who })
      parts.push({ at, samples })
      at += samples.length
    }
    at += Math.round((i < lines.length - 1 ? pause : TAIL) * rate)
  })
  const samples = new Int16Array(at)
  for (const part of parts) samples.set(part.samples, part.at)
  return { samples, words }
}
