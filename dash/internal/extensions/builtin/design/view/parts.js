// parts.js: what a person can put on a page without drawing it: the parts most screens are made of. They
// take the board's own tokens where it has them, so that a new button looks like one of the board's. Those that a screen has
// several of (own) are a component of the board from their first use on, and more of them its copies.
import { SHARED } from '../doc/board.js'
import { canPut, putReady } from '../doc/ready.js'
import { tokensIn } from '../doc/tokens.js'

// use finds a token of the board for a part's need, and falls back on a plain value.
const use = (tokens, kind, names, plain) => {
  const token = names.map((name) => tokens.find((t) => t.kind === kind && name.test(t.name))).find(Boolean)
  return token ? `var(${token.name})` : plain
}

export function partsOf({ list }) {
  const accent = use(list, 'color', [/accent(?!.*(text|on|ink|quiet|soft))/, /primary(?!.*(text|on|ink|fore))/, /brand/], '#2f5fd0')
  const onAccent = use(list, 'color', [/accent.*(text|on|ink)/, /on-(accent|primary)/, /primary.*(text|on|ink|fore)/], '#ffffff')
  const raised = use(list, 'color', [/surface-(raised|2)/, /raised/, /card/, /panel/], '#f6f6f7')
  const field = use(list, 'color', [/field/, /input/, /^--(surface|background|bg)$/], '#ffffff')
  const line = use(list, 'color', [/border/, /line/, /rule/, /divider/], '#d9d9de')
  const quiet = use(list, 'color', [/quiet/, /muted/, /secondary/, /text-2/, /ink-2/], '#5d5d66')
  const round = use(list, 'radius', [/^--radius$/, /radius-(md|2|base)/, /radius/], '8px')
  const [s1, s2, s3, s4] = [
    [/space-(1|xs)$/, '4px'],
    [/space-(2|sm)$/, '8px'],
    [/space-(3|md)$/, '12px'],
    [/space-(4|lg)$/, '16px'],
  ].map(([name, plain]) => use(list, 'space', [name], plain))
  const small = use(list, 'size', [/(text|font|size)-sm$/, /small/], '14px')
  const large = use(list, 'size', [/(text|font|size)-xl$/, /(text|font|size)-(lg|2xl)$/], '28px')

  const key = `display: inline-flex; align-items: center; justify-content: center; gap: ${s2}; padding: ${s2} ${s4}; border-radius: ${round}; font: inherit; font-weight: 600; cursor: pointer`
  const input = `width: 100%; box-sizing: border-box; padding: ${s2} ${s3}; border: 1px solid ${line}; border-radius: ${round}; background: ${field}; color: inherit; font: inherit`
  const row = `display: flex; align-items: center; gap: ${s2}`
  const button = `<button type="button" style="${key}; border: 0; background: ${accent}; color: ${onAccent}">Go on</button>`
  const outlined = { border: `1px solid ${line}`, background: 'transparent', color: 'inherit' }
  const ring = [':focus-visible', { outline: `2px solid ${accent}`, 'outline-offset': '2px' }]
  // In a card there is room for more: its slot, which takes none as long as it is empty.
  const card = `<article style="display: grid; gap: ${s2}; padding: ${s4}; border: 1px solid ${line}; border-radius: ${round}; background: ${raised}">\n  <h3 style="margin: 0; font-size: 1.1em">A card</h3>\n  <p style="margin: 0; color: ${quiet}">What it is about, in a line or two.</p>\n  <div data-slot="content" style="display: grid; gap: ${s2}"></div>\n</article>`
  const buttons = { name: 'button', base: button, says: { border: '1px solid transparent' }, more: [[':hover', { filter: 'brightness(1.06)' }], ring], variants: [[['data-kind', 'quiet'], outlined]] }
  const inField = [['& :focus-visible', ring[1]]]
  return [
    { id: 'heading', title: 'Heading', icon: 'heading', html: `<h2 style="margin: 0; font-size: ${large}; line-height: 1.2">A heading</h2>` },
    { id: 'text', title: 'Text', icon: 'type', html: '<p style="margin: 0; line-height: 1.5">A few words that say what this is about.</p>' },
    { id: 'button', title: 'Button', icon: 'square-mouse-pointer', html: button, own: buttons },
    { id: 'quiet', title: 'Quiet button', icon: 'rectangle-horizontal', html: `<button type="button" style="${key}; border: 1px solid ${line}; background: transparent; color: inherit">Not now</button>`, own: { ...buttons, variant: 'quiet' } },
    { id: 'link', title: 'Link', icon: 'link', html: `<a href="#" style="color: ${accent}">Read more</a>` },
    { id: 'field', title: 'Field', icon: 'text-cursor-input', html: `<label style="display: grid; gap: ${s1}; font-size: ${small}">\n  <span>Name</span>\n  <input type="text" placeholder="Ada Lovelace" style="${input}" />\n</label>`, own: { name: 'field', calls: { span: 'label' }, more: inField } },
    { id: 'choice', title: 'Choice', icon: 'chevrons-up-down', html: `<label style="display: grid; gap: ${s1}; font-size: ${small}">\n  <span>Country</span>\n  <select style="${input}">\n    <option>Italy</option>\n    <option>Portugal</option>\n  </select>\n</label>`, own: { name: 'choice', calls: { span: 'label', select: 'list' }, more: inField } },
    { id: 'words', title: 'Long text', icon: 'text', html: `<label style="display: grid; gap: ${s1}; font-size: ${small}">\n  <span>Message</span>\n  <textarea rows="4" style="${input}; resize: vertical"></textarea>\n</label>`, own: { name: 'long-text', calls: { span: 'label', textarea: 'words' }, more: inField } },
    { id: 'check', title: 'Checkbox', icon: 'square-check', html: `<label style="${row}"><input type="checkbox" checked style="width: 18px; height: 18px; margin: 0; accent-color: ${accent}" /><span>Keep me signed in</span></label>`, own: { name: 'checkbox', calls: { input: 'box' }, more: inField } },
    { id: 'card', title: 'Card', icon: 'panel-top', html: `<article style="display: grid; gap: ${s2}; padding: ${s4}; border: 1px solid ${line}; border-radius: ${round}; background: ${raised}">\n  <h3 style="margin: 0; font-size: 1.1em">A card</h3>\n  <p style="margin: 0; color: ${quiet}">What it is about, in a line or two.</p>\n</article>`, own: { name: 'card', base: card, calls: { h3: 'title', p: 'words', div: 'more' }, more: [['& > [data-slot]:empty', { 'margin-top': s2.startsWith('var') ? `calc(-1 * ${s2})` : `-${s2}` }]] } },
    { id: 'row', title: 'Row', icon: 'columns', html: `<div style="display: flex; align-items: center; gap: ${s4}; min-height: 48px"></div>` },
    { id: 'column', title: 'Column', icon: 'rows', html: `<div style="display: flex; flex-direction: column; gap: ${s4}; min-height: 48px"></div>` },
    { id: 'list', title: 'List', icon: 'list', html: `<ul style="display: grid; margin: 0; padding: 0; list-style: none">\n${['Inbox', 'Drafts', 'Sent'].map((name) => `  <li style="${row}; justify-content: space-between; padding: ${s3} 0; border-bottom: 1px solid ${line}"><span>${name}</span><span style="color: ${quiet}">12</span></li>`).join('\n')}\n</ul>`, own: { name: 'list', calls: { li: 'item', span: 'note' } } },
    { id: 'table', title: 'Table', icon: 'table', html: `<table style="width: 100%; border-collapse: collapse; text-align: left; font-size: ${small}">\n  <thead>\n    <tr>${['Name', 'State', 'Amount'].map((name) => `<th style="padding: ${s2} ${s3}; border-bottom: 1px solid ${line}; color: ${quiet}; font-weight: 500">${name}</th>`).join('')}</tr>\n  </thead>\n  <tbody>\n${[['Invoice 14', 'Paid', '€120'], ['Invoice 15', 'Open', '€80']].map((cells) => `    <tr>${cells.map((cell) => `<td style="padding: ${s2} ${s3}; border-bottom: 1px solid ${line}">${cell}</td>`).join('')}</tr>`).join('\n')}\n  </tbody>\n</table>`, own: { name: 'table', calls: { th: 'head', td: 'cell' } } },
    { id: 'nav', title: 'Navigation', icon: 'app-window', html: `<header style="display: flex; align-items: center; justify-content: space-between; gap: ${s4}; padding: ${s3} ${s4}; border-bottom: 1px solid ${line}">\n  <strong>Name</strong>\n  <nav style="display: flex; gap: ${s4}">${['Home', 'Work', 'About'].map((name) => `<a href="#" style="color: inherit; text-decoration: none">${name}</a>`).join('')}</nav>\n</header>`, own: { name: 'navigation', calls: { nav: 'links', a: 'link' } } },
    { id: 'badge', title: 'Badge', icon: 'tag', html: `<span style="display: inline-block; padding: 2px ${s2}; border-radius: 99px; background: ${raised}; color: ${quiet}; font-size: 12px; font-weight: 600">New</span>`, own: { name: 'badge' } },
    { id: 'avatar', title: 'Avatar', icon: 'user', html: `<span style="display: inline-grid; place-items: center; width: 40px; height: 40px; border-radius: 50%; background: ${accent}; color: ${onAccent}; font-weight: 600">AL</span>`, own: { name: 'avatar' } },
    { id: 'picture', title: 'Picture', icon: 'image', html: `<div role="img" aria-label="A picture" style="display: grid; place-items: center; width: 100%; height: 200px; border-radius: ${round}; background: ${raised}; color: ${quiet}">Picture</div>` },
    { id: 'line', title: 'Line', icon: 'minus', html: `<hr style="width: 100%; margin: ${s4} 0; border: 0; border-top: 1px solid ${line}" />` },
  ]
}

// thingOf is a part as what goes on a page (gestures.js): a copy of its component. One of the design system takes the tokens of
// that, for other boards do not have this one's.
export function thingOf(board, part) {
  if (!part.own) return part
  const one = board.system ? partsOf(tokensIn(board, `${SHARED}tokens.css`)).find(({ id }) => id === part.id) : part
  return { ...one, unpack: (draft, file, parent, index) => putReady(draft, file, parent, index, one), fits: (file) => canPut(board, one.own, file) }
}
