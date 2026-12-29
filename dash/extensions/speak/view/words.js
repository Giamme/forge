// words.js: numbers as a person reads them.
const UNITS = ['bytes', 'KB', 'MB', 'GB']

export function bytes(n = 0) {
  let [size, unit] = [n, 0]
  while (size >= 1000 && unit < UNITS.length - 1) [size, unit] = [size / 1000, unit + 1]
  return `${size >= 100 || !unit ? Math.round(size) : Number(size.toFixed(1))} ${UNITS[unit]}`
}

// clock is a length as a player shows it: 0:05, 1:24, 1:02:09.
export function clock(seconds) {
  const all = Math.max(0, Math.round(seconds))
  const [h, m, s] = [Math.floor(all / 3600), Math.floor(all / 60) % 60, all % 60]
  return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(s).padStart(2, '0')}`
}

export const many = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`

// ago is how long ago something was changed. Beside a sound, a bare "3 min" reads as how long it is.
export function ago(when, now = Date.now()) {
  const minutes = Math.floor((now - when) / 60_000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} h ago`
  return `${Math.floor(minutes / 1440)} d ago`
}
