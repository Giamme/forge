// The words of the app and of its extensions are English, and so are their dates and numbers, whatever language the
// browser is set to: what writes one names the language. (To sort by the reader's own is another matter.)
const message = "This writes in the browser's language, between words that are English. Name it: 'en-GB' for a date (in the app lib/time.ts has them), 'en' for a number."
const format = 'NewExpression[callee.object.name="Intl"][callee.property.name=/Format$/]'
const text = 'CallExpression[callee.property.name=/^toLocale(Date|Time)?String$/]'

const none = ['[arguments.length=0]', '[arguments.0.type="Identifier"][arguments.0.name="undefined"]']

export const inEnglish = [format, text].flatMap((call) => none.map((language) => ({ selector: call + language, message })))
