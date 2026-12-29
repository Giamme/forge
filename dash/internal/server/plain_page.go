package server

import "net/url"

// cube is Forge's mark, as in the window's icon (web/public/favicon.svg).
const cube = `<path d="M12 11.9v9.6l-8.5-4.7V7.2z" fill="#c96a10"/><path d="M12 2.5l8.5 4.7-8.5 4.7-8.5-4.7z" fill="#ffcb98"/>` +
	`<path d="M12 11.9l8.5-4.7v9.6L12 21.5z" fill="#ff9d3c"/></svg>`

// plainPage is what a browser shows where the app's own page is not there: a request the app refuses, or a binary built
// without its front end. It is whole in itself, in the colours of the Forge theme (web/src/theme/tokens.json), dark or
// light as the system is. A click on a command picks all of it.
func plainPage(title, words string) string {
	return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<meta name="color-scheme" content="dark light"><title>Forge</title>
<link rel="icon" href="data:image/svg+xml,` + url.PathEscape(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="2 2 20 20">`+cube) + `">
<style>
:root{--desk:#090c0b;--sheet:#131614;--line:#2f3532;--strong:#f5f6f3;--text:#b6bcb8}
@media(prefers-color-scheme:light){:root{--desk:#ebeeeb;--sheet:#fcfdfc;--line:#ccd1cc;--strong:#0c0f0d;--text:#414844}}
body{margin:0;min-height:100vh;display:grid;place-items:center;background:var(--desk);color:var(--text);font:14px/1.6 Inter,system-ui,sans-serif}
main{box-sizing:border-box;max-width:32rem;padding:2rem}
svg{display:block;margin:0 0 .9rem -4px}
h1{margin:0 0 .3rem;color:var(--strong);font-size:20px;font-weight:600;line-height:1.3;letter-spacing:-.01em}
p{margin:0}
code{padding:2px 6px;border-radius:5px;background:var(--sheet);box-shadow:inset 0 0 0 1px var(--line);color:var(--strong);font:12.5px/1.4 "JetBrains Mono",ui-monospace,monospace;white-space:nowrap;-webkit-user-select:all;user-select:all}
</style></head><body><main>
<svg width="36" height="36" viewBox="2 2 20 20" aria-hidden="true">` + cube + `
<h1>` + title + `</h1><p>` + words + `</p></main></body></html>
`
}
