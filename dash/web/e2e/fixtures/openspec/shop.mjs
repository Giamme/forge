// shop.mjs: a made-up shop that uses OpenSpec: six open changes, each at another point of its way, the specs as they are
// now, two changes that are archived, and some code with its tests. The extension's tests read it (vitest and
// e2e/openspec.mjs), and lay-out.mjs puts it on a disk, with the branches and the runs that go with it.

// A requirement is [name, text, [[scenario, when, then], …]].
const TOTAL = ['Order total', 'The total of an order SHALL be the sum of price times count over its items.', [['Order without a code', 'an order holds 3 shirts of 20.00', 'its total is 60.00']]]
const CART = ['Emptying the cart', 'The system SHALL empty the cart when the person pays.', [['A paid order', 'the payment goes through', 'the cart is empty']]]
const PRICE = ['Shown price', 'The system SHALL show prices without tax.', [['A shirt in the list', 'a shirt costs 20.00 before tax', 'the shirt shows 20.00']]]
const RESULTS = ['When results show', 'The system SHALL show results after a press of Enter.', [['Three letters', 'the person has typed “shi” and presses Enter', 'shirts show under the field']]]
const ADDRESS = ['Saved addresses', 'The system SHALL keep one address for an account.', [['The first address', 'a person gives an address with an order', 'the next order starts with it']]]

export const SPECS = {
  accounts: ['Who somebody is to the shop, and what it keeps of them.', [ADDRESS, ['Signing in', 'The system SHALL let a person sign in with the code that it sends them by mail.', [['A code that is old', 'a person enters a code after an hour', 'a new one is offered']]]]],
  cart: ['What somebody has picked and not paid yet, and when the shop lets go of it.', [CART, ['Counting', 'The system SHALL let a person take between 1 and 99 of a thing.', [['Too many', 'a person asks for 120 shirts', 'the cart has 99 and says why']]]]],
  orders: ['What an order holds, what it costs, and what becomes of it.', [
    TOTAL,
    ['Placing an order', 'The system SHALL place an order only once its payment went through.', [['Payment declined', 'the bank declines a payment', 'no order is placed']]],
    ['Cancelling an order', 'The system SHALL let a person cancel an order until it is sent.', [['Sent already', 'a person cancels an order that is on its way', 'it says how to send it back']]],
    ['Order number', 'The system SHALL give every order a number that no other order has.', [['Two at once', 'two orders come in at the same moment', 'their numbers differ']]],
  ]],
  payments: ['How the money for an order comes in, and what is said when it does not.', [['Paying', 'The system SHALL take cards and bank transfers.', [['A card', 'the person pays with a card', 'the bank is asked at once']]]]],
  prices: ['What things cost, and which price people see before they order.', [PRICE]],
  search: ['How people find what the shop sells when they know a word of it.', [RESULTS]],
}

// What a change does to a spec: [kind, requirement], kind as OpenSpec heads it.
export const CHANGES = {
  'add-discount-codes': {
    why: 'Codes already go out by mail. Today somebody takes the amount off by hand after the order, and now and then it comes out wrong.',
    what: ['The summary of an order gets a field for a code.', 'A code has a percentage and a last day.', 'The total of an order takes its code into account.'],
    out: 'Codes for one customer only, and codes that make the delivery free.',
    design: [['Where a code is checked', 'On the server, in `src/discounts.ts`. The page, `src/checkout.tsx`, only shows the answer, and `src/orders.ts` has the total.'], ['Rounding', 'Once, on the total, to cents. Rounding each line gives another cent on a long order.'], ['What an order keeps', 'The code and its percentage. An old order keeps its total when the code changes later.']],
    specs: {
      orders: [['MODIFIED', ['Order total', 'The total of an order SHALL be the sum of price times count over its items less the percentage of its discount code, rounded to cents.', [TOTAL[2][0], ['Order with a code', 'an order of 60.00 has a code of 10%', 'its total is 54.00']]]]],
      discounts: [
        ['ADDED', ['Valid codes', 'The system SHALL accept a code up to the end of its last day, and refuse it afterwards with the reason.', [['Code in time', 'SPRING10 is entered on its last day', 'the order takes 10% off'], ['Code too late', 'SPRING10 is entered the day after', 'it is refused with “This code has expired”']]]],
        ['ADDED', ['One code per order', 'The system SHALL keep at most one code on an order.', [['A second code', 'an order with SPRING10 gets SUMMER15', 'SUMMER15 takes its place']]]],
      ],
    },
    tasks: { Codes: ['Accept a code with its percentage and last day', 'Refuse a code after its last day, with the reason', 'Keep the code and its percentage with the order'], 'The total': ['Take an accepted code off the total', 'Round once, to cents'], 'The page': ['A field for the code in the summary', 'Say why a code was refused'] },
  },
  'show-prices-with-tax': {
    why: 'People see one price in the shop and a higher one at the end of the checkout.',
    what: ['Every price has the tax of the country the order goes to.', 'The invoice lists the tax of each rate.'],
    out: 'Orders of companies, which pay their tax themselves.',
    design: [['The country', 'From the address, else the shop’s own. It is never guessed from the network.'], ['Rates', 'One table in `src/tax.ts`, with the day from which each rate counts.']],
    specs: {
      prices: [['MODIFIED', ['Shown price', 'The system SHALL show prices with the tax of the country the order goes to.', [['A shirt in the list', 'an order goes to Italy and a shirt costs 20.00 before tax', 'the shirt shows 24.40'], ['No address yet', 'the person has given no address', 'prices have the tax of the shop’s own country']]]]],
      tax: [['ADDED', ['Tax on the invoice', 'The system SHALL list the tax of each rate on the invoice.', [['Two rates', 'an order holds a book and a shirt', 'the invoice lists the tax of both rates']]]]],
    },
    tasks: { Rates: ['Keep the rates with their first day', 'Find the rate of a country and a kind of thing'], Prices: ['Show each price with its tax', 'Take the shop’s country while there is no address', 'Show all prices again when the country changes'], 'The invoice': ['List the tax of each rate', 'Round each rate once', 'Keep the rates with the order'] },
  },
  'keep-cart-on-failed-payment': {
    why: 'A payment that failed emptied the cart, so people had to put everything together again.',
    what: ['The cart is emptied once the order is there, not before.', 'The page says what the bank said, and offers to try again.'],
    out: 'Carts that are kept for weeks.',
    design: [['Order of things', '`pay()` in `src/cart.ts` asks the bank first and empties the cart last.'], ['Pressing twice', 'A payment has a key, so a second press makes no second order.']],
    specs: {
      cart: [['MODIFIED', ['Emptying the cart', 'The system SHALL empty the cart once the order is there.', [CART[2][0], ['The bank says no', 'the bank declines a payment', 'the cart is as it was']]]]],
      payments: [['ADDED', ['A failed payment', 'The system SHALL say why a payment failed, and let the person try again.', [['Card expired', 'the bank says that the card has expired', 'the page says so and keeps what was filled in']]]]],
    },
    tasks: { 'The cart': ['Empty it once the order is there', 'Keep it over a reload'], 'The page': ['Say what the bank said', 'Offer to try again', 'Make no second order from a second press'] },
  },
  'search-while-typing': {
    why: 'People press Enter, see nothing that fits, and start again. They should see what there is while they type.',
    what: ['Results show under the field from the third letter on.', 'When nothing fits, the nearest word is offered.'],
    out: 'A search in orders and invoices.',
    design: [['Asking', '150 ms after the last key. An answer that comes too late is dropped.'], ['The nearest word', 'From the names of what the shop sells, by the letters that differ.']],
    specs: {
      search: [
        ['MODIFIED', ['When results show', 'The system SHALL show results while the person types, from the third letter on.', [['Three letters', 'the person has typed “shi”', 'shirts show under the field'], ['A late answer', 'an answer comes after a newer one', 'it is dropped']]]],
        ['ADDED', ['Nothing found', 'The system SHALL offer the nearest word when nothing fits.', [['A typing mistake', 'the person types “shrit”', '“shirt” is offered']]]],
      ],
    },
    tasks: { 'The field': ['Ask from the third letter on', 'Wait 150 ms after the last key', 'Show the answers under the field'], 'The answers': ['Answer with the eight nearest', 'Drop an answer that comes too late', 'Offer the nearest word when nothing fits', 'Say so when the search is down'], 'The keyboard': ['Arrows and Enter in the answers', 'Escape closes them'] },
  },
  'save-several-addresses': {
    why: 'People send things to their home and to their office, and type one of the two again each time.',
    what: ['An account keeps up to ten addresses.', 'The one used last is offered first.'],
    out: 'Addresses that several accounts share.',
    design: [['Old accounts', 'Their one address becomes the first of the list. Nobody is asked anything.']],
    specs: {
      accounts: [
        ['MODIFIED', ['Saved addresses', 'The system SHALL keep up to ten addresses for an account.', [ADDRESS[2][0], ['A second address', 'a person adds an address to the one they have', 'the checkout offers both']]]],
        ['ADDED', ['The address used last', 'The system SHALL offer the address used last first.', [['Sent to the office', 'the last order went to the office', 'the checkout starts with the office']]]],
      ],
    },
    tasks: { 'The account': ['Keep a list of addresses', 'Move each old address into its list', 'Refuse an eleventh'], 'The checkout': ['Offer all of them', 'Start with the one used last', 'Add one without leaving the page'] },
  },
  'add-gift-cards': {
    why: 'People ask for something to give away when they do not know the size.',
    what: ['A gift card is something one can buy.', 'An order can be paid with it, in part or in full.'],
    out: 'Cards on paper.',
    specs: { orders: [['MODIFIED', ['Order total', 'The total of an order SHALL be the sum of price times count over its items less what a gift card pays.', [TOTAL[2][0], ['A card worth less', 'an order of 60.00 is paid with a card worth 25.00', '35.00 is left to pay']]]]] },
  },
}

export const PAST = {
  '2026-11-02-first-version': { why: 'The shop opens.', what: ['Orders with a number and a total.'], specs: { orders: [['ADDED', TOTAL], ['ADDED', SPECS.orders[1][3]]] }, tasks: { All: ['Orders', 'Numbers'] } },
  '2026-12-03-cancel-an-order': { why: 'People write a mail to cancel, and somebody has to answer it.', what: ['An order has a key to cancel it.'], specs: { orders: [['ADDED', SPECS.orders[1][2]]] }, tasks: { All: ['The key', 'The mail'] } },
}

const requirement = ([name, text, scenarios]) => `### Requirement: ${name}\n${text}\n\n${scenarios.map(([title, when, then]) => `#### Scenario: ${title}\n- **WHEN** ${when}\n- **THEN** ${then}\n`).join('\n')}`
export const specText = (purpose, requirements) => `## Purpose\n\n${purpose}\n\n## Requirements\n\n${requirements.map(requirement).join('\n')}`
const deltaText = (deltas) => [...Map.groupBy(deltas, ([kind]) => kind)].map(([kind, own]) => `## ${kind} Requirements\n\n${own.map(([, one]) => requirement(one)).join('\n')}`).join('\n')

// tasksText is a tasks.md whose first done tasks are ticked.
export function tasksText(tasks, done = 0) {
  let n = 0
  return `# Tasks\n${Object.entries(tasks).map(([title, own], i) => `\n## ${i + 1}. ${title}\n\n${own.map((task, j) => `- [${n++ < done ? 'x' : ' '}] ${i + 1}.${j + 1} ${task}\n`).join('')}`).join('')}`
}

// changeFiles are the files of a change in its folder, {path: text}.
export function changeFiles({ why, what, out, design, specs, tasks }, done = 0) {
  return {
    'proposal.md': `## Why\n\n${why}\n\n## What Changes\n\n${what.map((one) => `- ${one}\n`).join('')}${out ? `\n## Out of scope\n\n${out}\n` : ''}`,
    ...(design && { 'design.md': `## Decisions\n${design.map(([title, text]) => `\n### ${title}\n\n${text}\n`).join('')}` }),
    ...Object.fromEntries(Object.entries(specs).map(([spec, deltas]) => [`specs/${spec}/spec.md`, deltaText(deltas)])),
    ...(tasks && { 'tasks.md': tasksText(tasks, done) }),
  }
}
export const countOf = (name) => Object.values(CHANGES[name].tasks ?? {}).flat().length

const under = (folder, files) => Object.fromEntries(Object.entries(files).map(([path, text]) => [`${folder}/${path}`, text]))

const test = (about, names) => `import { expect, test } from 'vitest'\nimport { ${about} } from '../src/${about}'\n${names.map((name) => `\ntest('${name.replace(/'/g, "\\'")}', () => {\n  expect(${about}.length).toBeGreaterThan(-1)\n})\n`).join('')}`
const code = (name, says) => `// ${says}\nexport const ${name} = (what: string) => what.trim()\n`

// shopFiles is the whole project as its main branch has it, {path: text}. The cart's change was built and taken in.
export function shopFiles() {
  return {
    'README.md': '# shop\n\nA made-up shop.\n',
    'package.json': `${JSON.stringify({ name: 'shop', version: '1.0.0', private: true, type: 'module', scripts: { test: 'vitest run' } }, null, 2)}\n`,
    'src/orders.ts': code('orders', 'What an order costs, and its number'),
    'src/checkout.tsx': code('checkout', 'The last page before somebody pays'),
    'src/cart.ts': code('cart', 'What somebody has picked'),
    'src/search.ts': code('search', 'What fits some words'),
    'tests/orders.test.ts': test('orders', ['Order without a code', 'Payment declined', 'Sent already']),
    'tests/cart.test.ts': test('cart', ['A paid order', 'The bank says no', 'Card expired', 'Too many']),
    'openspec/config.yaml': 'schema: spec-driven\n\ncontext: |\n  A shop in TypeScript. Prices are in cents.\n',
    ...Object.fromEntries(Object.entries(SPECS).map(([spec, [purpose, requirements]]) => [`openspec/specs/${spec}/spec.md`, specText(purpose, requirements)])),
    ...Object.assign({}, ...Object.entries(CHANGES).map(([name, change]) => under(`openspec/changes/${name}`, changeFiles(change, name === 'keep-cart-on-failed-payment' ? countOf(name) : 0)))),
    ...Object.assign({}, ...Object.entries(PAST).map(([name, change]) => under(`openspec/changes/archive/${name}`, changeFiles(change, 99)))),
  }
}

// RUNS are those that forge made for it: [{change, hours, tasks, …}], the oldest first. hours is how long ago one began, and a
// task is [id, title, difficulty, files, status]. One that landed was taken into main.
export const RUNS = [
  { change: 'cancel-an-order', hours: 29 * 24, took: 52, is: 'landed', tasks: [['cancel', 'Cancel an order until it is sent', 'medium', ['src/orders.ts'], 'MERGED']] },
  { change: 'keep-cart-on-failed-payment', hours: 5, took: 34, is: 'landed', tasks: [['cart', 'Empty the cart once the order is there', 'medium', ['src/cart.ts'], 'MERGED'], ['page', 'Say what the bank said, and try again', 'low', ['src/checkout.tsx'], 'MERGED']] },
  { change: 'show-prices-with-tax', hours: 1.4, took: 47, is: 'finished', tasks: [['rates', 'Rates with the day they begin', 'medium', ['src/tax.ts'], 'MERGED'], ['prices', 'Show each price with its tax', 'high', ['src/checkout.tsx'], 'MERGED'], ['invoice', 'List the tax of each rate', 'medium', ['src/orders.ts'], 'MERGED']] },
  { change: 'search-while-typing', hours: 0.3, is: 'running', tasks: [['field', 'Ask while the person types', 'medium', ['src/search.ts'], 'MERGED'], ['answers', 'Answer with the eight nearest', 'high', ['src/search.ts'], 'RUNNING'], ['keyboard', 'Arrows and Enter in the answers', 'low', ['src/search.ts'], 'PENDING']] },
]

// What the runs wrote on branches of their own, {change: {path: text}}: a test for each scenario but one, and ticks.
export const BUILT = {
  'show-prices-with-tax': { 'src/tax.ts': code('tax', 'The rates of each country'), 'tests/tax.test.ts': test('tax', ['A shirt in the list', 'No address yet', 'Two rates']), ...under('openspec/changes/show-prices-with-tax', { 'tasks.md': tasksText(CHANGES['show-prices-with-tax'].tasks, 8) }) },
  'search-while-typing': { 'tests/search.test.ts': test('search', ['Three letters', 'A late answer']), ...under('openspec/changes/search-while-typing', { 'tasks.md': tasksText(CHANGES['search-while-typing'].tasks, 5) }) },
  'add-discount-codes': { 'src/discounts.ts': code('discounts', 'Which codes count, and until when'), 'tests/orders.test.ts': test('orders', ['Order without a code', 'Order with a code', 'Payment declined', 'Sent already']), 'tests/discounts.test.ts': test('discounts', ['Code in time', 'Code too late']), ...under('openspec/changes/add-discount-codes', { 'tasks.md': tasksText(CHANGES['add-discount-codes'].tasks, 7) }) },
}
