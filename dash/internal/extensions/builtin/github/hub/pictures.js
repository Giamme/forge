// pictures.js: the pictures in descriptions and comments. A frame loads nothing from another host by itself: the
// app fetches each, from the hosts the manifest names, and it shows here from this computer's memory. What was
// uploaded to a private repository has an address nobody can read; GitHub gives a signed one for a while, in the
// text as it draws it, which gh can ask for.
const HOSTS = new Set(['github.com', 'raw.githubusercontent.com', 'user-images.githubusercontent.com', 'private-user-images.githubusercontent.com', 'camo.githubusercontent.com', 'github-production-user-asset-6210df.s3.amazonaws.com', 'img.shields.io'])
const UPLOAD = /^https:\/\/github\.com\/(?:user-attachments\/assets|[^/]+\/[^/]+\/assets\/\d+)\/([0-9a-f-]{36})/
const TYPES = /^image\/(png|jpe?g|gif|webp|avif|svg\+xml|bmp)\b/
const TRIES = 20

// signedIn finds the signed addresses in a text as GitHub draws it: a picture's own name -> its address.
function signedIn(html) {
  const found = new Map()
  for (const [address, name] of html.matchAll(/https:\/\/private-user-images\.githubusercontent\.com\/[^"'\s<>]*?([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})[^"'\s<>]*/g)) found.set(name, address.replaceAll('&amp;', '&'))
  return found
}

export class Pictures {
  // desk is where the repository, gh and what is open are; on says whether the person wants pictures.
  constructor(forge, desk, { on = true } = {}) {
    Object.assign(this, { forge, desk, on, held: new Map(), signs: new Map(), last: Promise.resolve() })
  }

  // of answers a picture's address in this page, or null where it stays a link.
  of = (address) => {
    if (!this.on || !URL.canParse(address) || !HOSTS.has(new URL(address).hostname)) return null
    if (!this.held.has(address)) {
      // One after the other: the app has four places for all the pages of an extension.
      const work = this.last.then(() => this.fetch(address))
      this.last = work.catch(() => {})
      this.held.set(address, work.catch(() => null))
    }
    return this.held.get(address)
  }

  async fetch(address) {
    const upload = this.desk.repo?.hidden && UPLOAD.exec(address)
    const url = upload ? ((await this.signatures()).get(upload[1]) ?? address) : address
    const answer = await this.ask(url)
    const type = answer.headers['content-type'] ?? ''
    if (answer.status !== 200 || !TYPES.test(type)) return null
    const bytes = answer.base64 ? Uint8Array.from(atob(answer.body), (c) => c.charCodeAt(0)) : answer.body
    return URL.createObjectURL(new Blob([bytes], { type }))
  }

  async ask(url) {
    for (let i = 0; ; i++) {
      try {
        return await this.forge.net.fetch({ url })
      } catch (error) {
        if (error.kind !== 'busy' || i >= TRIES) throw error
        await new Promise((resolve) => setTimeout(resolve, 250))
      }
    }
  }

  // signatures are the signed addresses of what is open, asked for once.
  signatures() {
    const { repo, shown, gh } = this.desk
    if (!shown?.number) return Promise.resolve(new Map())
    if (!this.signs.has(shown.number)) this.signs.set(shown.number, this.signed(gh, repo, shown))
    return this.signs.get(shown.number)
  }

  async signed(gh, repo, { kind, number }) {
    const all = new Map()
    const paths = [`issues/${number}`, `issues/${number}/comments?per_page=100`, ...(kind === 'pr' ? [`pulls/${number}/comments?per_page=100`, `pulls/${number}/reviews?per_page=100`] : [])]
    for (const path of paths) {
      const read = await gh.read('pictures', { host: repo.host, repo: repo.slug, path }).catch(() => [])
      for (const { body_html: html = '' } of [read].flat()) for (const [name, address] of signedIn(html ?? '')) all.set(name, address)
    }
    return all
  }
}
