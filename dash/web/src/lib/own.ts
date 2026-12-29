// own is what a plain object holds under a name that came from outside, an extension's id for one. Every object
// answers to "constructor" with what it inherits: an extension may be called that, and has nothing there.
export const own = <T>(record: Readonly<Record<string, T>> | undefined, name: string): T | undefined => (record && Object.hasOwn(record, name) ? record[name] : undefined)
