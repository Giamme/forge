// inFull finds a command that is shown in full. CommandWords (components/command-line.tsx) puts each of its words in an
// element of its own, and a query by text looks at the text that an element has by itself.
export const inFull = (said: string | RegExp) => (_: string, el: Element | null) =>
  el?.tagName === 'CODE' && (typeof said === 'string' ? el.textContent === said : said.test(el.textContent ?? ''))
