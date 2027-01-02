// boards.mjs: what the tasks of the benchmark begin with: a tea shop with a design system and a board of a few screens, the same with
// faults, a board as an import leaves one, and a small project in code that has no board yet. A project is {path: text}.
const TOKENS = `/* The tea shop's tokens. */
:root {
  color-scheme: light dark;

  --surface: #ffffff; /* Behind all */
  --surface-raised: #f6f5f1; /* Cards, and what stands on the ground */
  --border: #e2dfd6;
  --text: #1c1b18;
  --text-quiet: #5f5b52; /* What is said beside something */
  --accent: #1f6f5c; /* What can be pressed */
  --accent-text: #ffffff; /* On the accent */
  --danger: #b3261e;

  --font-sans: system-ui, sans-serif;

  --text-sm: 14px;
  --text-md: 16px;
  --text-lg: 20px;
  --text-xl: 28px;

  --space-1: 4px;
  --space-2: 8px;
  --space-3: 12px;
  --space-4: 16px;
  --space-6: 24px;
  --space-8: 32px;

  --radius: 8px;
}

@media (prefers-color-scheme: dark) {
  :root {
    --surface: #161714;
    --surface-raised: #20221e;
    --border: #35382f;
    --text: #eeede6;
    --text-quiet: #aaa89c;
    --accent: #7fd1bb;
    --accent-text: #0c211b;
    --danger: #ff8a7a;
  }
}

* {
  box-sizing: border-box;
}

body {
  margin: 0;
  font-family: var(--font-sans);
  font-size: var(--text-md);
  line-height: 1.5;
  color: var(--text);
  background: var(--surface);
}
`
const COMPONENTS = `.button {
  min-height: 44px;
  padding: 0 var(--space-4);
  border: 1px solid var(--accent);
  border-radius: var(--radius);
  background: var(--accent);
  color: var(--accent-text);
  font: inherit;
}
.button:focus-visible {
  outline: 2px solid var(--text);
  outline-offset: 2px;
}
.button[data-kind="quiet"] {
  background: none;
  color: var(--accent);
}
.tea {
  display: grid;
  gap: var(--space-2);
  padding: var(--space-4);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--surface-raised);
}
.tea-name {
  margin: 0;
  font-size: var(--text-lg);
}
.tea-price {
  margin: 0;
  color: var(--text-quiet);
}
.row {
  display: flex;
  justify-content: space-between;
  gap: var(--space-4);
  padding: var(--space-3) 0;
  border-bottom: 1px solid var(--border);
}
.top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-6);
  padding: var(--space-4) var(--space-6);
  border-bottom: 1px solid var(--border);
}
.top a {
  display: inline-flex;
  align-items: center;
  min-height: 24px;
  color: var(--text);
}
`
export const PARTS = {
  button: '<button class="button" type="button">Add</button>',
  tea: '<article class="tea"><h2 class="tea-name">Sencha</h2><p class="tea-price">12 €</p><button class="button" type="button" data-component="button">Add</button></article>',
  row: '<li class="row"><span class="row-name">Sencha</span><span class="row-price">12 €</span></li>',
  top: '<header class="top"><a href="shelf.html">Harbour Tea</a><nav aria-label="Main"><a href="bag.html">Bag</a></nav></header>',
}
const ABOUT = {
  button: { about: 'Does something here', use: 'For what a person does on this screen. One loud one for each view.', avoid: 'For what leads elsewhere: that is a link.', status: 'ready' },
  tea: { about: 'One tea on the shelf', use: 'In grids of teas', status: 'ready' },
  row: { about: 'One line of a list, with an amount', use: 'In the bag and in orders', status: 'ready' },
  top: { about: 'The head of every screen', use: 'First on each screen, once', status: 'ready' },
}
const as = (name, html) => html.replace(/^<(\w+)/, `<$1 data-component="${name}"`)
const top = as('top', PARTS.top)
export const tea = (name, price) => as('tea', PARTS.tea).replace('Sencha', name).replace('12 €', price)
export const row = (name, price) => as('row', PARTS.row).replace('Sencha', name).replace('12 €', price)
const button = (words, { kind, to } = {}) => (to ? `<a class="button" data-component="button"${kind ? ` data-kind="${kind}"` : ''} href="${to}.html">${words}</a>` : `<button class="button" type="button" data-component="button"${kind ? ` data-kind="${kind}"` : ''}>${words}</button>`)

const LINKS = '<link rel="stylesheet" href="../../../system/tokens.css">\n    <link rel="stylesheet" href="../../../system/components.css">\n    <link rel="stylesheet" href="../tokens.css">'
export const page = (title, body, css = '', links = LINKS) => `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${title}</title>
    ${links}
${css ? `    <style>\n${css}\n    </style>\n` : ''}  </head>
  <body>
${body}
  </body>
</html>
`
const json = (what) => `${JSON.stringify(what, null, 2)}\n`
const part = (html) => page('Component', `    ${html}`, '', '<link rel="stylesheet" href="../tokens.css">\n    <link rel="stylesheet" href="../components.css">')

export const system = ({ tokens = TOKENS, components = COMPONENTS, about = ABOUT } = {}) => ({
  'design/system/board.json': json({ forge_design_board: 1, kind: 'system', name: 'Design system', tokens: 'tokens.css', frames: [] }),
  'design/system/tokens.css': tokens,
  'design/system/components.css': components,
  'design/system/components.json': json({ forge_design_components: 1, components: about }),
  ...Object.fromEntries(Object.entries(PARTS).map(([name, html]) => [`design/system/components/${name}.html`, part(html)])),
})

const WRAP = '      main { max-width: 1040px; margin: 0 auto; padding: var(--space-6); }\n      h1 { margin: 0 0 var(--space-4); font-size: var(--text-xl); }'
export const TEAS = [['Sencha', '12 €'], ['Assam', '9 €'], ['Oolong', '14 €'], ['Rooibos', '8 €'], ['Matcha', '24 €'], ['Earl Grey', '10 €']]
const SHELF = page('Shelf', `    ${top}\n    <main>\n      <h1>Teas</h1>\n      <div class="shelf">\n${TEAS.map(([name, price]) => `        ${tea(name, price)}`).join('\n')}\n      </div>\n    </main>`, `${WRAP}\n      .shelf { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--space-4); }`)
const BAG = page('Bag', `    ${top}\n    <main>\n      <h1>Your bag</h1>\n      <ul class="list">\n        ${row('Sencha', '12 €')}\n        ${row('Assam', '9 €')}\n      </ul>\n      <p class="sum">Total 21 €</p>\n      ${button('Pay')}\n    </main>`, `${WRAP}\n      .list { margin: 0; padding: 0; list-style: none; }\n      .sum { font-size: var(--text-lg); }`)
const PAY = page('Pay', `    ${top}\n    <main>\n      <h1>How do you want to pay?</h1>\n      <p class="hint">Your card is charged when we send the tea.</p>\n      ${button('Send the order')}\n    </main>`, `${WRAP}\n      .hint { color: var(--text-quiet); }`)
const THANKS = page('Thanks', `    ${top}\n    <main>\n      <h1>Thank you</h1>\n      <p>Your tea leaves tomorrow. The number is 1,284.</p>\n      ${button('Back to the teas', { kind: 'quiet' })}\n    </main>`, WRAP)

const FRAMES = { shelf: 'Shelf', bag: 'Bag', pay: 'Pay', thanks: 'Thanks' }
export const boardOf = (pages, { name = 'Shop', more = {}, frames = {}, tokens = ':root {\n}\n' } = {}) => ({
  'design/boards/shop/board.json': json({ forge_design_board: 1, name, about: 'A shop for tea: find one, buy it.', system: true, tokens: 'tokens.css', ...more, frames: Object.keys(pages).map((id, i) => ({ id, title: FRAMES[id] ?? id, file: `frames/${id}.html`, x: i * 1400, y: 0, width: 1280, height: 800, ...frames[id] })) }),
  'design/boards/shop/tokens.css': tokens,
  'design/boards/shop/components.css': '',
  ...Object.fromEntries(Object.entries(pages).map(([id, text]) => [`design/boards/shop/frames/${id}.html`, text])),
})
const README = { 'README.md': '# Harbour Tea\n\nA shop for tea. People find one, put it in their bag and pay.\n' }

export const shop = () => ({ ...README, ...system(), ...boardOf({ shelf: SHELF, bag: BAG, pay: PAY, thanks: THANKS }) })
export const shelfAlone = () => ({ ...README, ...system(), ...boardOf({ shelf: SHELF }) })

// A system that is out of order in five ways, each of which has a name that an answer can say.
export const UNTIDY = ['--teal-old', '--line', '--text-faint', 'tag', '--gap-9']
export const untidy = () => ({
  ...README,
  ...system({
    tokens: TOKENS.replace('  --border: #e2dfd6;', '  --border: #e2dfd6;\n  --line: #e3e0d7;\n  --teal-old: #2a7d6a;\n  --text-faint: #b9b5aa; /* Small print */\n  --gap-9: 37px;'),
    components: `${COMPONENTS}.tag {\n  color: var(--text-faint);\n  background: #fffef9;\n  border-bottom: 1px solid var(--line);\n}\n`,
    about: ABOUT,
  }),
  'design/system/components/tag.html': part('<span class="tag">New</span>'),
  ...boardOf({ shelf: SHELF.replace('<h1>Teas</h1>', '<h1>Teas</h1>\n      <span class="tag" data-component="tag">New</span>'), bag: BAG }),
})

// What a check has to say of it: words that are hard to read, a key without a name, a small target, a dead link, a field with no label.
export const faulty = () => ({
  ...README,
  ...system(),
  ...boardOf({
    shelf: SHELF,
    bag: BAG.replace('<p class="sum">Total 21 €</p>', '<p class="sum">Total 21 €</p>\n      <p class="faint">Free from 30 €</p>\n      <button class="close" type="button"><svg data-icon="x" viewBox="0 0 24 24" width="12" height="12"><path d="M18 6 6 18M6 6l12 12"/></svg></button>\n      <input class="code" type="text" placeholder="Code">\n      <a href="nowhere.html">Delivery</a>').replace('      .sum {', '      .faint { color: #c9c9c9; }\n      .close { width: 14px; height: 14px; padding: 0; border: 0; background: none; }\n      .sum {'),
  }),
})

// Words that are not the product's: two names for one thing, and keys that say nothing.
export const wordy = () => ({
  ...README,
  ...system(),
  ...boardOf({
    shelf: SHELF.replaceAll('>Add<', '>OK<').replaceAll('>Bag<', '>Basket<'),
    bag: BAG.replace('Your bag', 'Your basket').replaceAll('>Bag<', '>Basket<').replace('>Pay<', '>Submit<'),
    pay: PAY.replaceAll('>Bag<', '>Basket<').replace('>Send the order<', '>Submit<').replace('Your card is charged', 'Please simply note that your card is charged'),
  }),
})

// A board as an app's screens come in: addresses for titles, classes that say how it looks, colours that nobody can tell apart.
const LOOKS = '    <link rel="stylesheet" href="../tokens.css">'
const line = (who, sum, shade) => `<div class="css-1x flex items-center" style="background: ${shade}"><span class="css-2">${who}</span><span class="css-3">${sum}</span></div>`
const APP = '      .css-1x { display: flex; justify-content: space-between; padding: 12px 16px; border-bottom: 1px solid #e4e4e7; }\n      .css-2 { color: #18181b; }\n      .css-3 { color: #18191b; font-variant-numeric: tabular-nums; }\n      .css-9 { margin: 0; font-size: 28px; color: #18181b; }\n      .css-key { min-height: 40px; padding: 0 16px; border: 0; border-radius: 8px; background: #2f5fd0; color: #ffffff; }\n      .css-key2 { min-height: 40px; padding: 0 16px; border: 0; border-radius: 8px; background: #2f60d1; color: #fff; }\n      main { padding: 24px; }'
export const imported = () => ({
  ...README,
  'src/pages/Orders.tsx': 'import { OrderRow } from "../components/OrderRow"\nexport function Orders() { return <main><h1>Orders</h1></main> }\n',
  'src/pages/Customers.tsx': 'import { OrderRow } from "../components/OrderRow"\nexport function Customers() { return <main><h1>Customers</h1></main> }\n',
  'src/components/OrderRow.tsx': '/** One order: who, and how much. */\nexport function OrderRow({ name, total }: { name: string; total: string }) { return <div className="flex items-center"><span>{name}</span><span>{total}</span></div> }\n',
  ...boardOf(
    {
      'localhost-3000-orders': page('Orders', `    <main>\n      <h1 class="css-9">Orders</h1>\n      ${[['Ann Bell', '21 €'], ['Bob Stone', '9 €'], ['Cid Marsh', '44 €'], ['Dora Finch', '12 €']].map(([who, sum]) => line(who, sum, '#ffffff')).join('\n      ')}\n      <button class="css-key" type="button">New order</button>\n    </main>`, APP, LOOKS.trim()),
      'localhost-3000-customers': page('Customers', `    <main>\n      <h1 class="css-9">Customers</h1>\n      ${[['Ann Bell', '3 orders'], ['Bob Stone', '1 order'], ['Eve Moor', '7 orders']].map(([who, sum]) => line(who, sum, '#fefefe')).join('\n      ')}\n      <button class="css-key2" type="button">New customer</button>\n    </main>`, APP, LOOKS.trim()),
    },
    {
      name: 'localhost:3000',
      more: { system: undefined },
      tokens: ':root {\n  --c1: #18181b;\n}\n\nbody {\n  margin: 0;\n  font-family: system-ui, sans-serif;\n}\n',
      frames: {
        'localhost-3000-orders': { title: 'localhost:3000/orders', source: { url: 'http://localhost:3000/orders', route: '/orders' } },
        'localhost-3000-customers': { title: 'localhost:3000/customers', source: { url: 'http://localhost:3000/customers', route: '/customers' } },
      },
    },
  ),
})

// The picture that one task has to come near to.
export const picture = () => ({
  ...shelfAlone(),
  'reference/receipt.svg': '<svg xmlns="http://www.w3.org/2000/svg" width="390" height="844" viewBox="0 0 390 844" font-family="system-ui, sans-serif"><rect width="390" height="844" fill="#ffffff"/><text x="24" y="60" font-size="28" font-weight="700" fill="#1c1b18">Receipt</text><text x="24" y="88" font-size="14" fill="#5f5b52">12 March, number 1,284</text><g font-size="16" fill="#1c1b18"><text x="24" y="140">Sencha</text><text x="366" y="140" text-anchor="end">12 €</text><text x="24" y="188">Assam</text><text x="366" y="188" text-anchor="end">9 €</text></g><g stroke="#e2dfd6"><path d="M24 158h342M24 206h342"/></g><text x="24" y="244" font-size="20" font-weight="700" fill="#1c1b18">Total</text><text x="366" y="244" font-size="20" font-weight="700" text-anchor="end" fill="#1c1b18">21 €</text><rect x="24" y="776" width="342" height="44" rx="8" fill="#1f6f5c"/><text x="195" y="803" font-size="16" text-anchor="middle" fill="#ffffff">Save as PDF</text></svg>\n',
})

// A project with an interface in code and nothing of Design: what it has of its own is to be found, and not to be asked for.
export const OWN = {
  tokens: ['--color-ink', '--color-paper', '--color-line', '--color-quiet', '--color-brand', '--color-on-brand', '--color-danger', '--radius-card', '--font-sans'],
  components: { button: { file: 'src/components/Button.tsx', variants: ['primary', 'quiet', 'danger'] }, card: { file: 'src/components/ProductCard.tsx', variants: [] } },
}
export const inCode = () => ({
  ...README,
  'package.json': json({ name: 'harbour-tea', private: true, scripts: { dev: 'vite' }, dependencies: { react: '^19.0.0', 'lucide-react': '^0.500.0' }, devDependencies: { tailwindcss: '^4.1.0', vite: '^7.0.0' } }),
  'index.html': '<!doctype html>\n<html lang="en"><head><title>Harbour Tea</title></head><body><div id="root"></div><script type="module" src="/src/main.tsx"></script></body></html>\n',
  'src/main.tsx': "import './styles/app.css'\nimport { createRoot } from 'react-dom/client'\nimport { Shelf } from './pages/Shelf'\ncreateRoot(document.getElementById('root')!).render(<Shelf />)\n",
  'src/styles/app.css': '@import "tailwindcss";\n@import "./theme.css";\n\n@layer base {\n  body {\n    @apply bg-paper text-ink font-sans;\n  }\n}\n',
  'src/styles/theme.css': '@theme {\n  --color-ink: #1c1b18;\n  --color-paper: #fbfaf7;\n  --color-line: #e2dfd6;\n  --color-quiet: #5f5b52; /* What is said beside something */\n  --color-brand: #1f6f5c; /* What can be pressed */\n  --color-on-brand: #ffffff;\n  --color-danger: #b3261e;\n  --radius-card: 12px;\n  --font-sans: "Figtree", system-ui, sans-serif;\n}\n\n.dark {\n  --color-ink: #eeede6;\n  --color-paper: #161714;\n  --color-line: #35382f;\n  --color-brand: #7fd1bb;\n  --color-on-brand: #0c211b;\n}\n',
  'src/components/Button.tsx': "import type { ComponentProps } from 'react'\n\n/** Does something on this screen. For what leads elsewhere use a link. */\nexport function Button({ variant = 'primary', size = 'medium', ...rest }: ComponentProps<'button'> & { variant?: 'primary' | 'quiet' | 'danger'; size?: 'small' | 'medium' }) {\n  const look = { primary: 'bg-brand text-on-brand', quiet: 'bg-transparent text-brand border border-line', danger: 'bg-danger text-white' }[variant]\n  return <button className={`${look} ${size === 'small' ? 'h-9 px-3' : 'h-11 px-4'} rounded-card font-medium`} {...rest} />\n}\n",
  'src/components/ProductCard.tsx': "import { Button } from './Button'\n\n/** One tea on the shelf: its name, what it costs, and a key that puts it into the bag. */\nexport function ProductCard({ name, price, isSoldOut = false }: { name: string; price: string; isSoldOut?: boolean }) {\n  return (\n    <article className=\"grid gap-2 rounded-card border border-line p-4\">\n      <h2 className=\"text-xl\">{name}</h2>\n      <p className=\"text-quiet\">{price}</p>\n      <Button disabled={isSoldOut}>{isSoldOut ? 'Sold out' : 'Put in the bag'}</Button>\n    </article>\n  )\n}\n",
  'src/pages/Shelf.tsx': "import { ProductCard } from '../components/ProductCard'\n\nexport const Shelf = () => (\n  <main className=\"p-6\">\n    <h1 className=\"text-3xl\">Teas</h1>\n    <ProductCard name=\"Sencha\" price=\"12 €\" />\n    <ProductCard name=\"Assam\" price=\"9 €\" isSoldOut />\n  </main>\n)\n",
  'public/logo.svg': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 24" width="96" height="24"><circle cx="12" cy="12" r="10" fill="#1f6f5c"/><text x="28" y="17" font-size="14" font-family="sans-serif" fill="#1c1b18">Harbour</text></svg>\n',
})
