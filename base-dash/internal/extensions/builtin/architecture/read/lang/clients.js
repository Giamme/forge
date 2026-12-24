// clients.js: the addresses code calls: through the usual libraries, through the clients a generator writes from the
// description of an interface, through a project's own helpers with the method in their name, and from the forms of a
// page. Which file answers an address is known once all are read: wires.js finds it.
import { each } from './each.js'

// An address in quotes, up to the first thing it fills in that is a call with braces of its own. What stands before it
// may be a base it is put after: base + '/orders', format!("{}/orders", base).
const SAID = String.raw`(?:&?(?:fmt\.Sprintf|format!|String\.format|Uri\.parse|URL)\(\s*(?:string:\s*)?)?(?:[\w.$]+(?:\(\))?\s*\+\s*)?[frb$@]*(?<quote>['"\x60])(?<path>(?:\$\{[^{}\n]*\}|[^'"\x60\n$]|\$(?!\{))*)`
const TYPES = String.raw`(?:<[^()]{0,400}?>)?`
const METHOD = '(?<method>get|post|put|patch|delete)'
const all = (...patterns) => patterns.map((pattern) => new RegExp(pattern, 'g'))

// What is simpler to see, and stands wherever one of the patterns fits: by language, one for each.
const HINTS = {
  js: [/\.\s*(?:get|post|put|patch|delete)\s*[<(]/, /(?:equest|etch|pi|ttp)(?:Get|Post|Put|Patch|Delete)\s*[<(]/, /['"](?:GET|POST|PUT|PATCH|DELETE)['"]\s*,/, /\burl\s*:/, /\bmethod\s*:/],
  java: [null, /est\w*\.(?:get|post|put|delete|patch)/],
  go: [null, null, /lient\.(?:Get|Post|Put|Patch|Delete)\(/],
  rs: [/reqwest|client/],
  dart: [/(?:http|dio|client|api)\./],
}
const CLIENTS = {
  js: all(
    // axios.get('/x'), api().post('/x'), ordersApi.delete(`/x/${id}`)
    String.raw`\b(?:axios|api|client|\$?http|request|ky|got|superagent|\w+(?:Api|Client|Http|Axios))(?:\([^()\n]*\))?\s*\.\s*${METHOD}\s*${TYPES}\(\s*${SAID}`,
    // apiRequestPost('v1/x'), httpGet('/x')
    String.raw`\b\w*(?:[rR]equest|[fF]etch|[aA]pi|[hH]ttp)(?<method>Get|Post|Put|Patch|Delete)\s*${TYPES}\(\s*${SAID}`,
    // request('POST', '/x')
    String.raw`\b(?:request|call|fetcher|\w*[aA]pi\w*)\s*${TYPES}\(\s*['"](?<method>GET|POST|PUT|PATCH|DELETE)['"]\s*,\s*${SAID}`,
    // client.post<...>({ ..., url: '/x' }), as hey-api writes it
    String.raw`\.${METHOD}\s*${TYPES}\(\s*\{(?:(?!\burl\s*:|\}\s*\))[\s\S]){0,400}?\burl\s*:\s*${SAID}`,
    // { method: 'GET', url: '/x' }, of axios and of older generators
    String.raw`\bmethod\s*:\s*['"](?<method>\w+)['"]\s*,\s*(?:\w+\s*:\s*[^,\n]+,\s*)?url\s*:\s*${SAID}`,
  ),
  py: all(
    String.raw`\b(?:requests|httpx|client|session|http|_?api|_?http_client)\.${METHOD}\(\s*${SAID}`,
    String.raw`\b(?:requests|httpx|client|session)\.request\(\s*['"](?<method>\w+)['"]\s*,\s*${SAID}`,
  ),
  java: all(
    // Retrofit asks with the words others answer with: @GET("orders/{id}").
    String.raw`@(?<method>GET|POST|PUT|PATCH|DELETE)\(\s*(?:value\s*=\s*)?${SAID}`,
    String.raw`\b\w*[rR]est\w*\.(?<method>get|post|put|delete|patch)\w*\(\s*${SAID}`,
    String.raw`\.${METHOD}\(\)\s*\.uri\(\s*${SAID}`,
    String.raw`\b(?:client|httpClient|http)\.${METHOD}\s*${TYPES}\(\s*${SAID}`,
  ),
  go: all(String.raw`\bhttp\.(?<method>Get|Post|Head|PostForm)\(\s*${SAID}`, String.raw`\bNewRequest(?:WithContext)?\(\s*(?:\w[\w.()]*\s*,\s*)?(?:"|http\.Method)(?<method>\w+)"?\s*,\s*${SAID}`, String.raw`\b\w*[cC]lient\.(?<method>Get|Post|Put|Patch|Delete)\(\s*(?:ctx\s*,\s*)?${SAID}`),
  rs: all(String.raw`\b(?:reqwest(?:::blocking)?::|\w*client(?:\(\))?\s*\.)${METHOD}\(\s*${SAID}`),
  dart: all(String.raw`\b\w*(?:http|dio|client|api)\.${METHOD}\s*${TYPES}\(\s*${SAID}`),
  swift: all(String.raw`\bURL\(\s*string:\s*${SAID}`, String.raw`\bAF\.request\(\s*${SAID}`),
  rb: all(String.raw`\b(?:HTTParty|Faraday|RestClient|HTTP|connection|conn|client|http)\.${METHOD}\(?\s*${SAID}`),
  php: all(String.raw`\bHttp::(?:\w+\([^()]*\)\s*->\s*)*${METHOD}\(\s*${SAID}`, String.raw`->request\(\s*['"](?<method>\w+)['"]\s*,\s*${SAID}`),
}
const FAMILY = { ts: 'js', vue: 'js', svelte: 'js', astro: 'js', html: 'js', kt: 'java', scala: 'java', groovy: 'java' }

// fetch('/x', { method: 'POST' }): what it does stands after the address, or nowhere.
const FETCH = new RegExp(String.raw`\b(?:\$?fetch(?:Json|Text|Blob)?|axios|request|use(?:SWR|Fetch)|\w+Fetch)\s*${TYPES}\(\s*${SAID}`, 'g')
const FETCHES = /(?:etch(?:Json|Text|Blob)?|axios|request|useSWR)\s*[<(]/
const methodAfter = (rest, quote) => {
  const said = rest.slice(0, rest.slice(1).search(/\b\w*fetch\w*\s*[<(]|\bfunction\b|\n\s*\n/) + 1 || undefined)
  const [, method] = /\bmethod\s*:\s*['"](\w+)['"]/.exec(said) ?? []
  // A second argument that is not written out may say it.
  return method ?? (new RegExp(`^[^\\n]*?${quote}\\s*,(?!\\s*\\{)`).test(said) ? 'any' : 'get')
}

// A page asks by its forms, and with htmx by any part of it.
const FORM = /<form\b(?=[^>]*?\b(?:th:)?action\s*=\s*["']\s*(?:@\{)?([^"'>\s}]+))(?:(?=[^>]*?\bmethod\s*=\s*["'](\w+)["'])|)/gi
const HTMX = /\bhx-(get|post|put|patch|delete)\s*=\s*["']([^"'\n]+)["']/g

// In C# an address is put together in a variable first.
function sharp(text, lines, out) {
  const strings = new Map()
  const whole = (said) => said.replace(/\{(\w+)\}/g, (one, name) => strings.get(name) ?? one)
  each(text, lines, /\b(\w+)\s*=(?!=)\s*(?:[$@]*"([^"\n]*)")?|\.(Get|Post|Put|Patch|Delete)\w*Async\s*(?:<[^()\n]*>)?\(\s*(?:[$@]*"([^"\n]*)"|(\w+))|\bnew\s+HttpRequestMessage\(\s*(?:HttpMethod|HttpVerbs)\.(\w+)\s*,\s*(?:[$@]*"([^"\n]*)"|(\w+))/g, (m, line) => {
    if (m[1]) m[2] === undefined ? strings.delete(m[1]) : strings.set(m[1], whole(m[2]))
    else {
      const path = whole(m[4] ?? m[7] ?? strings.get(m[5] ?? m[8]) ?? '')
      if (path.includes('/')) out.call(line, m[3] ?? m[6], path)
    }
  })
}

export function clients(language, text, lines, out) {
  if (language === 'cs' || language === 'razor') return sharp(text, lines, out)
  const family = FAMILY[language] ?? language
  const calls = ({ groups: { method = 'any', path } }, line) => {
    // Retrofit has a base of its own and says orders/{id}; elsewhere an address without a stroke is a word.
    if (path.includes('/') || (family === 'java' && /^[\w-]+$/.test(path) && /[A-Z]/.test(method))) out.call(line, method, path)
  }
  CLIENTS[family]?.forEach((pattern, i) => each(text, lines, pattern, calls, HINTS[family]?.[i]))
  if (family === 'js') {
    each(text, lines, FETCH, ({ 0: all, index, groups: { quote, path } }, line) => path.includes('/') && out.call(line, methodAfter(text.slice(index + all.length, index + all.length + 500), quote), path), FETCHES)
  }
  if (/<\w/.test(text)) {
    each(text, lines, FORM, ([, path, method = 'get'], line) => path.includes('/') && out.call(line, method, path))
    each(text, lines, HTMX, ([, method, path], line) => path.includes('/') && out.call(line, method, path))
  }
}
