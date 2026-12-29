// typedName is what was typed into the field of a name that commands use, a profile's or an agent's: a dash stands where a
// space was typed, so "fast ones" is fast-ones, and nothing stands before it. The caret stays where the person types.
export function typedName(field: HTMLInputElement, small = false): string {
  const typed = field.value
  const words = typed.trimStart()
  const name = (small ? words.toLowerCase() : words).replace(/\s/g, '-')
  if (name !== typed) {
    const at = Math.max(0, (field.selectionStart ?? typed.length) - (typed.length - words.length))
    field.value = name
    field.setSelectionRange(at, at)
  }
  return name
}
