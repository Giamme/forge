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
