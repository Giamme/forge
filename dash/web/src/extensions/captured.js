// captured.js: a capture of a small app, as `forge screens capture` writes one, for the tests of what makes a board of it.
import { Page, walk } from '../../../internal/extensions/builtin/design/doc/markup.js'

const page = (body, { attrs = 'lang="en"', title = 'Shop' } = {}) =>
  `<!doctype html>\n<html ${attrs}>\n  <head>\n    <meta charset="utf-8" />\n    <meta name="viewport" content="width=device-width, initial-scale=1" />\n    <title>${title}</title>\n  </head>\n  <body>\n    ${body}\n  </body>\n</html>\n`

// captureOf writes the folder: screens are [{id, route, title, views: [{width, scheme, body, css, attrs}]}], and answers
// {read, bytes, files, data}, as doc/landing.js reads one. files are more of it, by their paths.
export function captureOf(screens, { from = 'http://localhost:3000', files = {}, ...about } = {}) {
  const all = new Map(Object.entries(files))
  const data = {
    forge_capture: 1,
    from,
    at: '2026-11-20T10:00:00Z',
    commit: 'a'.repeat(40),
    screens: screens.map(({ id, route = '/', title = 'Shop', views, ...more }) => ({
      id,
      route,
      title,
      url: from + route,
      links: [],
      hints: [],
      ...more,
      views: views.map(({ width = 1280, height = 800, scheme = 'light', body, css = '', attrs, ...rest }) => {
        const at = `views/${id}/${width}-${scheme}`
        all.set(`${at}.html`, page(body, { attrs, title }))
        all.set(`${at}.css`, css)
        all.set(`${at}.webp`, `picture of ${at}`)
        return { width, height, window: 800, scheme, html: `${at}.html`, css: `${at}.css`, picture: `${at}.webp`, match: 1, ...rest }
      }),
    })),
    scrubbed: {},
    kept: [],
    problems: [],
    ...about,
  }
  all.set('capture.json', JSON.stringify(data))
  return { data, files: all, read: async (path) => all.get(path) ?? null, bytes: async (path) => (all.has(path) ? new TextEncoder().encode(all.get(path)) : null) }
}

// elementsOf are the elements of an HTML text, for a test to ask.
export const elementsOf = (text) => [...walk(Page.of(text).root)].filter(({ type }) => type === 'element')
