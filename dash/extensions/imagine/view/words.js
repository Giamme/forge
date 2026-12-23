// words.js: numbers and times as a person reads them.
const UNITS = ['bytes', 'KB', 'MB', 'GB']
const DAY = 86_400_000

export function bytes(n = 0) {
  let [size, unit] = [n, 0]
  while (size >= 1000 && unit < UNITS.length - 1) [size, unit] = [size / 1000, unit + 1]
  return `${size >= 100 || !unit ? Math.round(size) : Number(size.toFixed(1))} ${UNITS[unit]}`
}

export const many = (n, one, more = `${one}s`) => `${n.toLocaleString('en')} ${n === 1 ? one : more}`
export const percent = (share) => `${Math.floor(share * 100)} %`
export const pixels = ({ width, height }) => (width ? `${width} × ${height}` : 'size not known')

// lasts is a length of time that was measured, or that is about to pass: 12 s, 3 min.
export function lasts(seconds) {
  if (seconds < 1) return 'less than a second'
  if (seconds < 90) return `${Math.round(seconds)} s`
  return `${Math.round(seconds / 60)} min`
}

const midnight = (when) => new Date(when).setHours(0, 0, 0, 0)

// dayOf is the day that something was made on, as a heading: Today, Yesterday, Friday, 12 December.
export function dayOf(when, now = Date.now()) {
  const days = Math.round((midnight(now) - midnight(when)) / DAY)
  if (days <= 0) return 'Today'
  if (days === 1) return 'Yesterday'
  const at = new Date(when)
  if (days < 7) return at.toLocaleDateString('en', { weekday: 'long' })
  return at.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', ...(at.getFullYear() !== new Date(now).getFullYear() && { year: 'numeric' }) })
}

export const timeOf = (when) => new Date(when).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
