// level.js: from the model's numbers to the samples that are played and saved: at the loudness that all voices share, and
// with no peak over -1 dB, past which players and encoders distort.

const TOP = 10 ** (-1 / 20)
const AHEAD = 120 // samples (5 ms) in which the sound gives way before a peak, and comes back after it

export function level(sound, gain = 0) {
  const by = 10 ** (gain / 20)
  const soft = ease(sound, by)
  const out = new Int16Array(sound.length)
  for (let i = 0; i < sound.length; i++) out[i] = Math.round(Math.max(-1, Math.min(1, sound[i] * by * (soft?.[i] ?? 1))) * 32767)
  return out
}

// ease answers how far to turn each sample down for the peaks around it, or null where there are none. Around a peak it goes
// down and up again along a raised cosine, so that nothing is heard of it.
function ease(sound, by) {
  let soft = null
  for (let i = 0; i < sound.length; i++) {
    const over = Math.abs(sound[i] * by)
    if (over <= TOP) continue
    soft ??= new Float32Array(sound.length).fill(1)
    const down = 1 - TOP / over
    for (let k = Math.max(0, i - AHEAD); k <= Math.min(sound.length - 1, i + AHEAD); k++) {
      soft[k] = Math.min(soft[k], 1 - down * (0.5 + 0.5 * Math.cos((Math.PI * (k - i)) / AHEAD)))
    }
  }
  return soft
}

// shape is the outline of a sound for the page: how loud it is in each of so many parts a second, from 0 to 255.
export function shape(samples, rate, each = 50) {
  const size = Math.round(rate / each)
  const out = new Uint8Array(Math.ceil(samples.length / size))
  for (let i = 0; i < out.length; i++) {
    let most = 0
    for (let k = i * size; k < Math.min(samples.length, (i + 1) * size); k++) most = Math.max(most, Math.abs(samples[k]))
    // Loudness is heard by its logarithm: 48 dB from nothing to all of it.
    out[i] = most ? Math.round(Math.max(0, 1 + (20 * Math.log10(most / 32767)) / 48) * 255) : 0
  }
  return out
}
