// upper begins a sentence with a word that comes in small letters.
export const upper = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1)

// listed is a list in a sentence: "a", "a and b", "a, b and c", or with another word than "and".
export function listed(items: readonly string[], word = 'and'): string {
  return items.length < 2 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} ${word} ${items[items.length - 1]}`
}
