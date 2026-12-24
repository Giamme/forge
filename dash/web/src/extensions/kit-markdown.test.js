// The kit's Markdown (markdown.js), which <fd-markdown> shows: what people write on GitHub, as elements, from
// texts nobody has checked.
import { describe, expect, it, vi } from 'vitest'
import '../../../internal/extensions/kit/elements.js'
import { markdown, tasksIn, tick } from '../../../internal/extensions/kit/markdown.js'

const html = (text, options) => {
  const box = document.createElement('div')
  box.append(...markdown(text, options))
  return box.innerHTML
}
const comment = (text, options) => html(text, { comment: true, ...options })
const code = (text) => `<div class="fd-code"><pre tabindex="0"><code>${text}</code></pre><button type="button" class="fd-copy" aria-label="Copy this code">Copy</button></div>`

describe('blocks', () => {
  it('reads headings of both kinds, one lower than written', () => {
    expect(html('# A\n## B ##\n###### F\nBig\n===\nSmall\n---\n#no')).toBe('<h2>A</h2><h3>B</h3><h6>F</h6><h2>Big</h2><h3>Small</h3><p>#no</p>')
  })

  it('reads lists in lists, however far in they are written', () => {
    expect(html('- a\n  - b\n    - c\n- d')).toBe('<ul><li>a<ul><li>b<ul><li>c</li></ul></li></ul></li><li>d</li></ul>')
    expect(html('1. a\n  - b\n2. c')).toBe('<ol><li>a<ul><li>b</li></ul></li><li>c</li></ol>')
    expect(html('1. a\n   ```\n   x\n   ```\n2. c')).toBe(`<ol><li>a${code('x')}</li><li>c</li></ol>`)
    expect(html('3) a\n4) b')).toBe('<ol start="3"><li>a</li><li>b</li></ol>')
  })

  it('sets apart the items of a list with empty lines, and lets their words go on', () => {
    expect(html('- a\n\n- b\ngoes on')).toBe('<ul><li><p>a</p></li><li><p>b\ngoes on</p></li></ul>')
    expect(html('- a\n\n  more\n- b')).toBe('<ul><li><p>a</p><p>more</p></li><li><p>b</p></li></ul>')
    expect(html('- a\n\n  - b\n- c')).toBe('<ul><li>a<ul><li>b</li></ul></li><li>c</li></ul>')
    expect(html('- a\n\nafter')).toBe('<ul><li>a</li></ul><p>after</p>')
  })

  it('runs from right to left where the letters do, each block by its own', () => {
    expect(html('# السلة\n\nPlain words.\n\n- מצב\n- two\n\n> `x`')).toBe('<h2 dir="auto">السلة</h2><p dir="auto">Plain words.</p><ul dir="auto"><li>מצב</li><li>two</li></ul><blockquote dir="auto"><p dir="auto"><code>x</code></p></blockquote>')
    expect(html('Only `x` → y, 日本語')).not.toContain('dir=')
  })

  it('does not take a year for a list', () => {
    expect(html('It was built in\n1998. It still stands.')).toBe('<p>It was built in\n1998. It still stands.</p>')
  })

  it('reads tasks, with the line each is on', () => {
    expect(html('Do:\n\n- [x] **one**\n- [ ] two\n  - [X] three')).toBe(
      '<p>Do:</p><ul><li class="fd-task"><input type="checkbox" checked="" disabled="" data-line="2" aria-label="one"><strong>one</strong></li>' +
        '<li class="fd-task"><input type="checkbox" disabled="" data-line="3" aria-label="two">two<ul><li class="fd-task"><input type="checkbox" checked="" disabled="" data-line="4" aria-label="three">three</li></ul></li></ul>',
    )
    expect(html('- [ ] a', { tasks: true })).not.toContain('disabled')
    expect(html('- [link](https://a.b)')).not.toContain('input')
  })

  it('reads tables, with how their columns stand', () => {
    expect(html('| a | b |\n|:-:|--:|\n| 1 | `x \\| y` |\n| 2 |\n\nafter')).toBe(
      '<div class="fd-table-box" tabindex="0" role="group" aria-label="Table"><table><thead><tr><th data-align="center" scope="col">a</th><th data-align="right" scope="col">b</th></tr></thead>' +
        '<tbody><tr><td data-align="center">1</td><td data-align="right"><code>x | y</code></td></tr><tr><td data-align="center">2</td></tr></tbody></table></div><p>after</p>',
    )
    expect(html('words\na | b\n--|--\n1 | 2')).toContain('<p>words</p><div class="fd-table-box"')
    expect(html('a | b\nnot a table')).toBe('<p>a | b\nnot a table</p>')
  })

  it('reads code, fenced and set in', () => {
    expect(html('```js\nconst a = "<b>"\n\n# no\n```\nafter')).toBe(`${code('const a = "&lt;b&gt;"\n\n# no').replace('<code>', '<code data-language="js">')}<p>after</p>`)
    expect(html('~~~\n```\n~~~')).toBe(code('```'))
    expect(html('    a\n\n      b\n\nc')).toBe(`${code('a\n\n  b')}<p>c</p>`)
    expect(html('```\nnever closed')).toBe(code('never closed'))
    expect(html('```diff\n-a\n+b\n c\n```')).toContain('<span data-line="del">-a\n</span><span data-line="add">+b\n</span><span> c\n</span>')
  })

  it('reads quotes and alerts', () => {
    expect(html('> a\ngoes on\n>\n> - b')).toBe('<blockquote><p>a\ngoes on</p><ul><li>b</li></ul></blockquote>')
    expect(html('> [!WARNING]\n> Careful **now**.')).toBe('<div class="fd-alert" role="note" data-kind="warning"><p class="fd-alert-title">Warning</p><p>Careful <strong>now</strong>.</p></div>')
  })

  it('reads notes at the foot, and links defined apart', () => {
    expect(html('One[^a] and two[^b].\n\n[^a]: The first.\n[^b]: The *second*.')).toBe(
      '<p>One<sup class="fd-note">1</sup> and two<sup class="fd-note">2</sup>.</p><section class="fd-notes"><ol><li>The first.</li><li>The <em>second</em>.</li></ol></section>',
    )
    expect(html('[The guide][g], [g] and [none].\n\n[g]: https://a.b/c "How to"')).toBe(
      '<p><a href="https://a.b/c" title="How to" data-outside="">The guide</a>, <a href="https://a.b/c" title="How to" data-outside="">g</a> and [none].</p>',
    )
  })
})

describe('words', () => {
  it('reads emphasis as CommonMark does', () => {
    expect(html('*a* **b** ***c*** _d_ __e__ ~~f~~')).toBe('<p><em>a</em> <strong>b</strong> <em><strong>c</strong></em> <em>d</em> <strong>e</strong> <del>f</del></p>')
    expect(html('snake_case_name 2*3*4 a * b')).toBe('<p>snake_case_name 2<em>3</em>4 a * b</p>')
    expect(html('**bold *and* more**')).toBe('<p><strong>bold <em>and</em> more</strong></p>')
    expect(html('**not closed and *this* is')).toBe('<p>**not closed and <em>this</em> is</p>')
    expect(html('a\\*b\\* &amp; &lt;b&gt; &#169; &nope;')).toBe('<p>a*b* &amp; &lt;b&gt; © &amp;nope;</p>')
  })

  it('reads code before anything else', () => {
    expect(html('`*a*` ``b ` c`` `never')).toBe('<p><code>*a*</code> <code>b ` c</code> `never</p>')
  })

  it('makes links of http, https and mailto only', () => {
    expect(html('[a](https://x.y/z "T") [b](javascript:alert(1)) [c](data:text/html,x) [d](/e) <mailto:a@b.c>')).toBe(
      '<p><a href="https://x.y/z" title="T" data-outside="">a</a> b c d <a href="mailto:a@b.c" data-outside="">a@b.c</a></p>',
    )
    expect(html('[a](https://x.y/a_(b)) [in [here]](<https://x.y/a b>)')).toBe('<p><a href="https://x.y/a_(b)" data-outside="">a</a> <a href="https://x.y/a b" data-outside="">in [here]</a></p>')
    expect(html('[d](/e)', { link: (address) => `https://x.y${address}` })).toContain('href="https://x.y/e"')
    expect(html('[d](/e)', { link: () => 'javascript:alert(1)' })).toBe('<p>d</p>')
  })

  it('makes links of bare addresses, without the sentence around them', () => {
    expect(html('See https://x.y/a?b=1&c=2, (www.x.y/z) and https://x.y/a_(b).')).toBe(
      '<p>See <a href="https://x.y/a?b=1&amp;c=2" data-outside="">https://x.y/a?b=1&amp;c=2</a>, (<a href="https://www.x.y/z" data-outside="">www.x.y/z</a>) and <a href="https://x.y/a_(b)" data-outside="">https://x.y/a_(b)</a>.</p>',
    )
    expect(html('http:// www. https://.')).toBe('<p>http:// www. https://.</p>')
  })

  it('knows what the page knows by name', () => {
    const reference = ({ kind, login, repo, number, sha, address }) => {
      if (kind === 'person') return login === 'ada' ? { href: 'https://h/ada', title: 'Ada' } : null
      if (kind === 'issue') return { href: `https://h/${repo ?? 'own'}/${number}` }
      if (kind === 'commit') return sha.startsWith('abc') ? { href: `https://h/${sha}`, text: sha.slice(0, 7) } : null
      return address.endsWith('/7') ? { href: address, text: '#7', ref: { kind: 'issue', number: 7 } } : null
    }
    const links = (text) => {
      const box = document.createElement('div')
      box.append(...markdown(text, { reference }))
      return [...box.querySelectorAll('a')].map((a) => [a.textContent, a.getAttribute('href'), a.dataset.ref && JSON.parse(a.dataset.ref).kind])
    }
    expect(links('@ada, @bob, a@ada.com and @ada/x fix #12 (#13), o/r#14, PR#15, #16x')).toEqual([
      ['@ada', 'https://h/ada', 'person'],
      ['#12', 'https://h/own/12', 'issue'],
      ['#13', 'https://h/own/13', 'issue'],
      ['o/r#14', 'https://h/o/r/14', 'issue'],
    ])
    expect(links('abcdef1234 was deadbeef; https://h/x/7 and https://h/x/8')).toEqual([
      ['abcdef1', 'https://h/abcdef1234', 'commit'],
      ['#7', 'https://h/x/7', 'issue'],
      ['https://h/x/8', 'https://h/x/8', undefined],
    ])
    expect(links('_see #12_ and `#13`')).toEqual([['#12', 'https://h/own/12', 'issue']])
    expect(html('_see #12_', { reference })).toContain('<em>see <a')
  })
})

describe('a comment', () => {
  it('keeps its lines', () => {
    expect(comment('a\nb')).toBe('<p>a<br>b</p>')
    expect(html('a\nb')).toBe('<p>a\nb</p>')
    expect(html('a  \nb\\\nc')).toBe('<p>a<br>b<br>c</p>')
  })

  it('draws the tags people write, and of others the words', () => {
    expect(comment('<kbd>Ctrl</kbd> H<sub>2</sub>O<br>x <span style="color:red" onclick="a()">y</span> Array<string>')).toBe('<p><kbd>Ctrl</kbd> H<sub>2</sub>O<br>x y Array&lt;string&gt;</p>')
    expect(comment('<!-- hidden\nstill --> shown <!-- and --> here')).toBe('<p>shown  here</p>')
    expect(comment('<h1 align="center">T</h1>\n<p align="center"><b>x</b></p>')).toBe('<h2 data-align="center">T</h2><p data-align="center"><b>x</b></p>')
    expect(comment('<table><tr><td colspan="2">1</td></tr></table>')).toContain('<table><tbody><tr><td colspan="2">1</td></tr></tbody></table>')
    expect(comment('Done :tada: at 10:30:45 :nope:')).toBe('<p>Done 🎉 at 10:30:45 :nope:</p>')
  })

  it('folds details, with Markdown in them', () => {
    expect(comment('<details>\n<summary>The <b>log</b></summary>\n\n- [ ] a\n\n<details><summary>In it</summary>\n\nb\n</details>\n</details>\n\nafter')).toBe(
      '<details><summary>The <b>log</b></summary><ul><li class="fd-task"><input type="checkbox" disabled="" data-line="3" aria-label="a">a</li></ul><details><summary>In it</summary><p>b</p></details></details><p>after</p>',
    )
    expect(comment('<details open><summary>S</summary>x</details>')).toBe('<details open=""><summary>S</summary><p>x</p></details>')
  })

  it('lets nothing run or load', () => {
    const evil = [
      '<script>window.hit = 1</script><img src=x onerror="window.hit=1">',
      '<div onclick="window.hit=1"><style>*{display:none}</style><svg onload="window.hit=1"></svg><iframe src="https://e.v"></iframe></div>',
      '<a href="javascript:window.hit=1">a</a> <a href=" javascript:x">b</a> [c](JaVaScRiPt:x) <form action="https://e.v"><input name=a></form>',
      '<p><math><mtext><table><mglyph><style><!--</style><img title="--&gt;&lt;img src=1 onerror=window.hit=1&gt;"></math></p>',
      '![x](javascript:alert(1)) ![y](data:text/html,x) <img src="javascript:x" alt="z">',
    ]
    const box = document.createElement('div')
    document.body.append(box)
    for (const text of evil) for (const options of [{}, { comment: true }]) box.append(...markdown(text, options))
    expect(box.querySelector('script, style, svg, iframe, form, math, [onclick], [onerror], [onload], [style]')).toBeNull()
    expect(new Set([...box.querySelectorAll('a')].map((a) => a.href))).toEqual(new Set(['https://e.v/']))
    expect([...box.querySelectorAll('img')].map((image) => image.getAttribute('src')).filter((src) => src !== 'x' && src !== '1')).toEqual([])
    expect(window.hit).toBeUndefined()
    box.remove()
  })
})

describe('pictures', () => {
  const address = 'https://github.com/user-attachments/assets/1'

  it('are links while the page loads none', () => {
    expect(html(`![The form](${address})`)).toBe(`<p><a class="fd-picture" href="${address}" data-outside="">The form</a></p>`)
    expect(comment(`<a href="https://ci.x/1"><img src="${address}" alt="build"></a>`)).toBe('<p><a href="https://ci.x/1" data-outside=""><span class="fd-picture">build</span></a></p>')
  })

  it('stand where they were once the page has them', async () => {
    const box = document.createElement('div')
    const picture = vi.fn(async (asked) => (asked === address ? 'blob:here' : null))
    box.append(...markdown(`<img src="${address}" alt="A" width="300px"> ![B](https://x.y/b.png) ![C](//x.y/c.png)`, { comment: true, picture }))
    expect(picture.mock.calls.map(([asked]) => asked)).toEqual([address, 'https://x.y/b.png', 'https://x.y/c.png'])
    expect(box.querySelectorAll('[data-waits]')).toHaveLength(3)
    await vi.waitFor(() => expect(box.querySelectorAll('[data-waits]')).toHaveLength(1))
    expect([...box.querySelectorAll('a')].map((a) => a.textContent)).toEqual(['B', 'C'])
  })

  it('are the ones for the theme the page has', () => {
    document.documentElement.dataset.theme = 'light'
    const text = '<picture>\n<source media="(prefers-color-scheme: dark)" srcset="https://x.y/dark.png">\n<source media="(prefers-color-scheme: light)" srcset="https://x.y/light.png 2x">\n<img alt="L" src="https://x.y/any.png">\n</picture>'
    expect(comment(text)).toContain('href="https://x.y/light.png"')
    delete document.documentElement.dataset.theme
  })
})

describe('tasks', () => {
  it('count, and are ticked on their line', () => {
    const text = 'Do\r\n- [x] a\r\n- [ ] b\r\n```\r\n- [ ] c\r\n```\r\n> 1. [ ] d'
    expect(tasksIn(text)).toEqual({ all: 3, done: 1 })
    expect(tasksIn(null)).toEqual({ all: 0, done: 0 })
    expect(tick(text, 2, true)).toBe(text.replace('[ ] b', '[x] b'))
    expect(tick(text, 1, false)).toBe(text.replace('[x] a', '[ ] a'))
  })
})

describe('<fd-markdown>', () => {
  const shown = (text, attributes = {}) => {
    const el = document.createElement('fd-markdown')
    for (const name of Object.keys(attributes)) el.setAttribute(name, '')
    document.body.append(el)
    el.text = text
    return el
  }

  it('keeps what is folded open while its text is the same', () => {
    const el = shown('<details><summary>a</summary>b</details>', { comment: true })
    const details = el.querySelector('details')
    el.text = String('<details><summary>a</summary>b</details>')
    expect(el.querySelector('details')).toBe(details)
    el.remove()
  })

  it('tells the page of a box, which stays as it was', () => {
    const el = shown('- [ ] a\n- [x] b', { tasks: true })
    const told = vi.fn()
    el.addEventListener('task', (event) => told(event.detail))
    const [, second] = el.querySelectorAll('input')
    second.click()
    expect(told).toHaveBeenCalledWith({ line: 1, on: false, text: '- [ ] a\n- [ ] b' })
    expect(second.checked).toBe(true)
    el.remove()
  })

  it('asks the page before it opens what the page knows', () => {
    const el = shown('')
    el.reference = ({ kind, number }) => (kind === 'issue' ? { href: `https://h/${number}` } : null)
    el.text = 'See #12'
    const told = vi.fn((event) => event.preventDefault())
    el.addEventListener('reference', told)
    el.querySelector('a').click()
    expect(told.mock.calls[0][0].detail).toEqual({ kind: 'issue', repo: null, number: 12, href: 'https://h/12' })
    el.remove()
  })
})

// A text may come from anybody: none may hold the page up. Each of these once took long in one reader or other.
describe('a text made to be slow', () => {
  const n = 60_000
  const all = {
    'spaces': `a${' '.repeat(n)}b`,
    'a heading of spaces': `# ${' '.repeat(n)}x`,
    'a fence': `\`\`\`${'a'.repeat(n)}\``,
    'brackets': '['.repeat(n),
    'brackets that close': '['.repeat(n / 2) + ']'.repeat(n / 2),
    'links that do not end': '[a](x '.repeat(n / 6),
    'titles that do not end': '[a](x ('.repeat(n / 7),
    'addresses that do not end': '[a](<'.repeat(n / 5),
    'stars': '*'.repeat(n / 2) + 'a' + '*'.repeat(n / 2),
    'emphasis in emphasis': '**a '.repeat(n / 8) + ' b**'.repeat(n / 8),
    'openers': '*a _b '.repeat(n / 6),
    'ticks': Array.from({ length: 340 }, (_, i) => '`'.repeat(i + 1)).join(' '),
    'quotes': '>'.repeat(n),
    'lists in lists': Array.from({ length: 340 }, (_, i) => `${' '.repeat(i * 2)}- a`).join('\n'),
    'empty lines in a list': `- a${'\n'.repeat(n)}  b`,
    'a table of columns': `${'a|'.repeat(n / 6)}a\n${'-|'.repeat(n / 6)}-\n${'a\n'.repeat(n / 6)}`,
    'an address': `https://a.b/${')'.repeat(n)}`,
    'an address of dots': `https://a.b/${'.'.repeat(n)}c`,
    'tags': '<b>'.repeat(n / 3),
    'tags that close': '<b><i>'.repeat(n / 13) + '</i></b>'.repeat(n / 13),
    'details': '<details>\n'.repeat(n / 10),
    'details in a line': '<details'.repeat(n / 8),
    'entities': '&a'.repeat(n / 2),
    'names': '@a#1 '.repeat(n / 5),
    'notes': Array.from({ length: 3000 }, (_, i) => `[^${i}]`).join('') + Array.from({ length: 3000 }, (_, i) => `\n[^${i}]: x`).join(''),
  }
  for (const [name, text] of Object.entries(all)) {
    it(`of ${name}`, () => {
      const from = performance.now()
      const nodes = markdown(text, { comment: true, reference: () => null })
      expect(performance.now() - from).toBeLessThan(3000)
      let deep = 0
      for (let level = nodes; level.length; level = level.flatMap((node) => [...node.childNodes])) deep++
      expect(deep).toBeLessThan(400)
    })
  }
})
