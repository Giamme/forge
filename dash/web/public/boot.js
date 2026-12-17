// Runs before the page paints: applies the theme, the text size and the motion the app last used, so a
// light desk does not open dark for a moment, nor a large one small. The app's settings on disk stay the
// record (src/theme/theme.ts); this is their copy.
try {
  var root = document.documentElement
  var theme = window.localStorage.getItem('forge-dash-theme')
  if (theme === 'dark' || theme === 'light') root.setAttribute('data-theme', theme)
  var look = JSON.parse(window.localStorage.getItem('forge-dash-appearance') || '{}')
  if (typeof look.zoom === 'number' && look.zoom !== 1 && look.zoom >= 0.5 && look.zoom <= 2) root.style.setProperty('--fd-zoom', String(look.zoom))
  if (look.motion === 'less') root.setAttribute('data-motion', 'less')
} catch {
  // No storage, or a copy that does not read: the system theme and the normal size apply until the
  // settings load.
}
