// Runs before the page paints: applies the theme the app last used, so a light desk does not open dark
// for a moment. The app's settings on disk stay the record (src/theme/theme.ts); this is their copy.
try {
  var theme = window.localStorage.getItem('forge-dash-theme')
  if (theme === 'dark' || theme === 'light') document.documentElement.setAttribute('data-theme', theme)
} catch {
  // No storage: the system theme applies until the settings load.
}
