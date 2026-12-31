// services.js: which service a call goes to that nothing in the project answers. The code seldom writes its address: it
// comes from a setting, and the setting, or the name it was given in the code, says whose it is. BLENDS_API_URL,
// blendsBaseUrl() and blendsUrl are all the address of blends.

// What such a name says besides the service: that it is an address, where it is from, and what is done with it.
const PLAIN = new Set(
  'get api apis url urls uri base service services server host hostname endpoint origin origins internal external public private next vite nuxt react expo app env process import meta backend frontend http https rest client address addr root path prefix domain remote local localhost dev prod production staging test default current target this self config settings options opts props params my the of for to web site webhook callback allowed trusted issuer oidc oauth auth proxy gateway upstream'.split(' '),
)
const ADDRESS = /(?:^|_)(?:URL|URI|HOST|ENDPOINT|ORIGIN|ISSUER|BASE)(?:_|$)|(?:Url|Uri|Host|Endpoint|Origin)(?=[A-Z]|$)/

// wordsOf cuts a name into its words: getTaxBaseUrl -> get tax base url.
const wordsOf = (name) =>
  name
    .replace(/([a-z\d])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z\d]+/)
    .filter(Boolean)

// serviceIn is the service a name speaks of, '' where it only says that it is an address. gateway and auth say little,
// but where nothing else is said that is what the service is called.
export function serviceIn(name) {
  const words = wordsOf(name)
  const own = words.filter((word) => !PLAIN.has(word) && !/^\d+$/.test(word))
  return (own.length ? own : words.filter((word) => word === 'gateway' || word === 'auth').slice(0, 1)).join(' ')
}
export const isAddress = (setting) => ADDRESS.test(setting)

// baseOfCall is the name an address begins with, where the code puts one before it: '${process.env.SHOP_URL?.trim()}/x' ->
// SHOP_URL; '' where it begins with something else.
export function baseOfCall(address) {
  const [, inner] = /^\$?\{((?:[^{}]|\{[^}]*\})*)\}|^\$(\w+)/.exec(address) ?? []
  const said = inner ?? /^\$(\w+)/.exec(address)?.[1] ?? ''
  return /^\s*(?:(?:await|this|process|import|meta|env|config|settings|os|environ)\b[\s.[('"]*)*([A-Za-z_]\w*)/.exec(said)?.[1] ?? ''
}

// settingsOf are the settings of a file that hold an address, by the service each speaks of: Map(service -> [[line, name]]).
export function settingsOf(said) {
  const out = new Map()
  for (const [line, kind, name] of said.offers) {
    if (kind !== 'setting' || !isAddress(name)) continue
    const service = serviceIn(name)
    if (service) out.get(service)?.push([line, name]) ?? out.set(service, [[line, name]])
  }
  return out
}

// serviceOf is the service one call of a file goes to: by the name its address begins with, and where that only says
// "base", by the one service whose address the file asks for. own is what the project itself is called: it knows its own
// address too, and that says nothing of another.
export function serviceOf(address, said, own = '') {
  const base = baseOfCall(address)
  if (!base) return ''
  const named = serviceIn(base)
  if (named) return isOf(own, named) ? '' : named
  const asked = [...settingsOf(said).keys()].filter((service) => !isOf(own, service))
  return asked.length === 1 ? asked[0] : ''
}

// isOf says whether a repository goes by the name of a service: tea-tools-pay is pay, tea-shop-api is the shop.
export function isOf(repository, service) {
  if (!repository || !service) return false
  const plain = (words) => words.filter((word) => !PLAIN.has(word))
  const [all, own] = [wordsOf(repository), service.split(' ')]
  const [short, some] = [plain(all), plain(own).length ? plain(own) : own]
  const ends = (words) => words.length >= some.length && some.every((word, i) => words[words.length - some.length + i] === word)
  return ends(all) || ends(short)
}

// titleOfService is how it is called where people read it.
export const titleOfService = (service) => service.charAt(0).toUpperCase() + service.slice(1)
