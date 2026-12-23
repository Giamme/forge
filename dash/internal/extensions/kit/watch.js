// watch.js: the app puts this script at the head of each page of an extension, before any of the page's own. A module with a
// mistake in it never runs, nor does anything it imports, the kit included: the page stays empty, and nothing else in it
// could say why. This tells the app around it, on the window; once the kit runs, it tells the rest (window.forgeWatch).
// What only got lost on its way is not this script's: the one before it has the app load the page again
// (internal/server/watch.js).
{
  const base = /^.*?\/ext\/[^/]+\/[^/]+\//.exec(location.href)?.[0] ?? new URL('.', location.href).href
  const short = (text) => String(text ?? '').replaceAll(base, '')
  const nameOf = (address) => short(address).replace(/[?#].*$/, '')
  let told = 0
  const post = (problem) => parent !== window && parent.postMessage({ forge: 'broken', ...problem }, '*')
  let tell = post
  window.forgeWatch = (other) => (tell = other)

  // say tells one problem: what it is, where, and whether it kept the page from running at all. Ten are enough.
  const say = (message, where = '', stopped = false) => {
    if (told++ >= 10) return
    const problem = { message: (short(message) || 'an error').slice(0, 300), where: where.slice(0, 200) }
    tell({ ...problem, stopped })
    if (!stopped) nothing(problem)
  }

  // nothing tells the app when a page shows nothing after its first error, and when it shows something after all: to who
  // looks at it, it did not start either.
  const SHOWN = 'canvas, svg, img, video, input, button, textarea, select, iframe'
  const empty = () => !document.body?.innerText.trim() && !document.querySelector(SHOWN)
  let looking = false
  function nothing(problem) {
    if (looking) return
    looking = true
    setTimeout(() => {
      if (!empty()) return
      post({ ...problem, empty: true })
      const look = setInterval(() => {
        if (empty()) return
        clearInterval(look)
        post({ empty: false })
      }, 300)
    }, 700)
  }

  // wrong looks for the import that is not there, in a module and the ones it imports: the browser says that there is one,
  // and not which. null says that none is: what has no answer now may have one soon.
  const IMPORT = /(?:^|[\n;])\s*(?:import\s*|(?:import|export)\b[^'"`;]*?\bfrom\s*)(['"])([^'"\n]+)\1/g
  async function wrong(address, by = '', seen = new Set()) {
    if (seen.has(address)) return null
    seen.add(address)
    const answer = await fetch(address).catch(() => null)
    if (!answer) return null
    if (!answer.ok) return `${nameOf(address)}${by && `, which ${by} imports,`} is not there`
    for (const [, , from] of (await answer.text()).matchAll(IMPORT)) {
      if (!/^(\.{0,2}\/|\w+:)/.test(from)) return `${nameOf(address)} imports "${from}", which is no file: put it in the extension's folder and import it as ./${from.split('/').pop()}.js`
      const found = await wrong(new URL(from, address).href, nameOf(address), seen)
      if (found) return found
    }
    return null
  }
  const lost = async (scripts, otherwise = '') => {
    for (const { src } of scripts) {
      const found = src && (await wrong(src))
      if (found) return say(found, '', true)
    }
    if (otherwise) say(otherwise, '', true)
  }

  // ownPlace is where in the page's own files an error comes from, when it was thrown in the kit.
  function ownPlace(error) {
    for (const line of String(error?.stack ?? '').split('\n')) {
      const [, file, at] = /([^\s(@]+):(\d+):\d+\)?$/.exec(line) ?? []
      if (file?.startsWith(base) && !nameOf(file).startsWith('~')) return `${nameOf(file)}:${at}`
    }
    return ''
  }

  window.addEventListener('error', (event) => {
    const { target, error } = event
    if (target instanceof HTMLScriptElement) return void lost([target])
    if (target !== window || error?.kind === 'cancelled') return
    const message = String(event.message ?? '').replace(/^Uncaught (?=\w*Error: )/, '')
    if (/module specifier/.test(message)) return void lost(document.querySelectorAll('script[type="module"]'), message)
    const place = event.filename ? `${nameOf(event.filename)}:${event.lineno}` : ''
    say(message, (place.startsWith('~') && ownPlace(error)) || place, error instanceof SyntaxError)
  }, true)
  window.addEventListener('unhandledrejection', ({ reason }) => {
    if (reason?.kind === 'cancelled') return // the person said no, or left the page: nothing is wrong with it
    say(`a promise nobody caught: ${reason?.kind ? `${reason.kind}: ` : ''}${reason?.message ?? reason}`, ownPlace(reason))
  })
}
