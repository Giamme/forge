package server

import "testing"

func TestInScheme(t *testing.T) {
	const css = `:root { color-scheme: light dark; --a: #fff }
@media (prefers-color-scheme: dark) { :root { --a: #000 } }
@media (min-width: 600px) and (prefers-color-scheme:light) { p { color: red } }
.paper { color-scheme: light; }`
	const page = `<meta name="color-scheme" content="light dark"><style>p { color-scheme: dark }</style>
<script>matchMedia('(prefers-color-scheme: dark)').matches</script>`
	for _, c := range []struct{ name, scheme, in, want string }{
		{"a stylesheet in the dark", "dark", css, `:root { color-scheme:only dark; --a: #fff }
@media (min-width:0) { :root { --a: #000 } }
@media (min-width: 600px) and (max-width:0) { p { color: red } }
.paper { color-scheme: light; }`},
		{"and in the light", "light", css, `:root { color-scheme:only light; --a: #fff }
@media (max-width:0) { :root { --a: #000 } }
@media (min-width: 600px) and (min-width:0) { p { color: red } }
.paper { color-scheme:only light; }`},
		{"a page", "light", page, `<meta name="color-scheme" content="only light"><style>p { color-scheme: dark }</style>
<script>matchMedia('(max-width:0)').matches</script>`},
		{"what says nothing of it", "dark", `<p>color-scheme: what a word</p>`, `<p>color-scheme: what a word</p>`},
	} {
		if got := string(inScheme([]byte(c.in), c.scheme)); got != c.want {
			t.Errorf("%s:\n%s\nwant\n%s", c.name, got, c.want)
		}
	}
}
