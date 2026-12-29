// Runs before the page paints: applies light or dark, the theme's palette, the interface size and the
// motion the app last used, so a light desk does not open dark for a moment, nor a large one small. The
// app's settings on disk stay the record (src/theme/theme.ts, palettes.ts); this is their copy.
try {
  var root = document.documentElement
  var theme = window.localStorage.getItem('forge-dash-theme')
  if (theme === 'dark' || theme === 'light') root.setAttribute('data-theme', theme)
  var look = JSON.parse(window.localStorage.getItem('forge-dash-appearance') || '{}')
  if (typeof look.zoom === 'number' && look.zoom !== 1 && look.zoom >= 0.5 && look.zoom <= 2) root.style.setProperty('--fd-zoom', String(look.zoom))
  if (look.motion === 'less') root.setAttribute('data-motion', 'less')
  // The theme's palette: its stylesheet as the app last made it (src/theme/palettes.ts).
  var palette = JSON.parse(window.localStorage.getItem('forge-dash-palette') || 'null')
  if (palette && typeof palette.id === 'string' && typeof palette.css === 'string' && !/[<\\]/.test(palette.css)) {
    var style = document.createElement('style')
    style.id = 'fd-palette'
    style.textContent = palette.css
    document.head.appendChild(style)
    root.setAttribute('data-palette', palette.id)
  }
} catch {
  // No storage, or a copy that does not read: the system theme and the normal size apply until the
  // settings load.
}

// Forge's mark stands on the page until the desk is drawn (#opening in src/index.css). The app's own window is there before its
// page is, so the mark comes at once in it. While the app started, the window had it on a page of its own (dash/window/opening.html),
// and says since when: this page goes on with it from where it was, and takes the word out of its address.
try {
  var asked = new URLSearchParams(window.location.search)
  var since = Number(asked.get('opening'))
  if (since || window._wails || (window.webkit && window.webkit.messageHandlers) || (window.chrome && window.chrome.webview)) {
    document.documentElement.style.setProperty('--since', Math.min(0, since && since - Date.now()) + 'ms')
  }
  if (since) {
    asked.delete('opening')
    window.history.replaceState(null, '', window.location.pathname + (String(asked) && '?' + asked) + window.location.hash)
  }
} catch {
  // It comes as in a browser then: after a moment.
}

// A file of the app that did not come may be there a moment later: a browser drops what it asks for while the computer's
// network changes, and a window that opens as a laptop wakes would stay empty. Three times in a minute the page loads
// itself again, and says whether it does.
function loadAgain() {
  try {
    var before = JSON.parse(window.sessionStorage.getItem('forge-dash-loads') || '[]').filter(function (at) {
      return Date.now() - at < 60000
    })
    if (before.length >= 3) return false
    window.sessionStorage.setItem('forge-dash-loads', JSON.stringify(before.concat(Date.now())))
    window.setTimeout(function () {
      window.location.reload()
    }, 200 * Math.pow(4, before.length))
    return true
  } catch {
    return false
  }
}

// The app's code may not run at all: a file of it did not come, or the browser is older than the app is made for. The
// window would stay empty, so it says so here. Once the app has drawn anything, it has a page of its own for what goes
// wrong (src/workbench/AppStopped.tsx).
var loading = false
window.addEventListener(
  'error',
  function (event) {
    var root = document.getElementById('root')
    if (!root || root.firstChild || loading) return
    var element = event.target && event.target.tagName // the one whose file did not come; an error of the code has none
    if (element && element !== 'SCRIPT' && event.target.rel !== 'stylesheet') return // a typeface: the app starts without it
    if (element && (loading = loadAgain())) return
    var page = document.createElement('div')
    page.setAttribute('role', 'alert')
    page.style.cssText = 'box-sizing:border-box;max-width:640px;padding:48px 40px;display:flex;flex-direction:column;align-items:flex-start;gap:12px'
    var add = function (tag, text, font) {
      var part = document.createElement(tag)
      part.textContent = text
      part.style.margin = '0'
      part.style.font = font || '14px/1.5 system-ui, sans-serif'
      page.appendChild(part)
      return part
    }
    add('h1', 'The app did not start in this window', '600 20px/1.3 system-ui, sans-serif')
    add('p', element ? 'A file of it did not come: ' + (event.target.src || event.target.href) : event.message || 'It gave no reason.')
    add('p', 'If loading it again does not help, the browser of this window may be too old for the app. In a terminal, forge dash open --tab opens it in your own browser.')
    add('button', 'Load it again').onclick = function () {
      window.location.reload()
    }
    root.appendChild(page)
  },
  true,
)
