// upper begins a sentence with a word that comes in small letters.
export const upper = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1)

// ended is a title as a sentence among others: with its full stop, unless it ends with a mark of its own.
export const ended = (text: string): string => (/[.?!…:]$/.test(text) ? text : `${text}.`)

// listed is a list in a sentence: "a", "a and b", "a, b and c", or with another word than "and".
export function listed(items: readonly string[], word = 'and'): string {
  return items.length < 2 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} ${word} ${items[items.length - 1]}`
}

// quoted is a title in a sentence, cut where it would run on.
export const quoted = (title: string, most = 72): string => `“${title.length > most ? `${title.slice(0, most - 2).trimEnd()}…` : title}”`
