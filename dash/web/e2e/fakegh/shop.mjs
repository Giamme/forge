// shop.mjs: the invented repository that the stand-in gh knows: lantern/shop, the shop of a small maker of
// lamps. Four people and a bot work on it; mira is the one who is signed in. All of it is made up.

const MINUTE = 60_000
const UNITS = { m: MINUTE, h: 60 * MINUTE, d: 24 * 60 * MINUTE }

const MAIN = '2d1734ca7890f5dd6fcba0509f7180a0ad0db962'

// The change of a file that programs write, long enough to be folded.
function lockDiff() {
  const names = '@babel/core @eslint/js @rollup/rollup-linux-x64-gnu @types/estree @vitest/expect @vitest/runner acorn cac chai check-error cross-spawn debug esbuild eslint eslint-scope espree esquery fdir flat-cache globals ignore js-yaml keyv lit loupe magic-string minimatch nanoid p-limit pathe picocolors picomatch postcss rollup semver tinyexec tinypool typescript vite vitest'.split(' ')
  const hash = (seed) => Array.from({ length: 86 }, (_, i) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'[(seed * 7919 + i * i * 31 + i * seed) % 64]).join('')
  const part = (name, version, seed, sign) => [`"version": "${version}",`, `"resolved": "https://registry.example/${name}/-/${name.split('/').at(-1)}-${version}.tgz",`, `"integrity": "sha512-${hash(seed)}==",`].map((line) => `${sign}      ${line}`)
  const hunks = names.map((name, i) => {
    const at = 6 + i * 12
    return [`@@ -${at},7 +${at},7 @@`, `     "node_modules/${name}": {`, ...part(name, `${i % 9}.${i % 7}.1`, i + 1, '-'), ...part(name, `${i % 9}.${(i % 7) + 1}.0`, i + 99, '+'), '       "dev": true', '     },', ' '].join('\n')
  })
  return `diff --git a/package-lock.json b/package-lock.json\nindex 5ca8faf..82c38d6 100644\n--- a/package-lock.json\n+++ b/package-lock.json\n${hunks.join('\n')}\n`
}

const DEPS = `diff --git a/package.json b/package.json
index f94340a..5cc9d01 100644
--- a/package.json
+++ b/package.json
@@ -12,9 +12,9 @@
     "lit": "^3.2.0"
   },
   "devDependencies": {
-    "eslint": "^9.12.0",
-    "typescript": "^5.6.0",
-    "vite": "^6.0.0",
-    "vitest": "^2.1.0"
+    "eslint": "^9.17.0",
+    "typescript": "^5.7.2",
+    "vite": "^6.0.5",
+    "vitest": "^2.1.8"
   }
 }
`

// ---- what the jobs of its workflows do: [name, seconds, lines of its log, what else is known of it]

const SETUP = ['Set up job', 3, ['Current runner version: 2.321.0', '##[group]Operating System', 'Ubuntu', '24.04.1', 'LTS', '##[endgroup]', '##[group]Runner Image', 'Image: ubuntu-24.04', 'Version: 20261208.1.0', '##[endgroup]', 'Prepare workflow directory', 'Prepare all required actions', "Getting action download info", "Download action repository 'actions/checkout@v4'", "Download action repository 'actions/setup-node@v4'", 'Complete job name: {job}']]
const CHECKOUT = ['Run actions/checkout@v4', 2, ['##[group]Run actions/checkout@v4', 'with:', '  repository: lantern/shop', '  fetch-depth: 1', '##[endgroup]', 'Syncing repository: lantern/shop', '##[group]Fetching the repository', "[command]/usr/bin/git -c protocol.version=2 fetch --no-tags --prune --depth=1 origin", 'From https://github.com/lantern/shop', '##[endgroup]', '##[group]Checking out the ref', "HEAD is now at {sha} {title}", '##[endgroup]']]
const NODE = ['Run actions/setup-node@v4', 4, ['##[group]Run actions/setup-node@v4', 'with:', '  node-version: 22', '  cache: npm', '##[endgroup]', 'Found in cache @ /opt/hostedtoolcache/node/22.12.0/x64', 'Cache hit for: node-cache-Linux-x64-npm-5ca8faf']]
const INSTALL = ['Run npm ci', 14, ['##[group]Run npm ci', 'npm ci', 'shell: /usr/bin/bash -e {0}', '##[endgroup]', '', 'added 214 packages, and audited 215 packages in 13s', '', '61 packages are looking for funding', '  run `npm fund` for details', '', 'found 0 vulnerabilities']]
const TIDY = ['Post Run actions/checkout@v4', 1, ['Post job cleanup.', '[command]/usr/bin/git version', 'git version 2.47.1'], { always: true }]
const DONE = ['Complete job', 0, ['Cleaning up orphan processes'], { always: true }]
const START = [SETUP, CHECKOUT, NODE, INSTALL]
const run = (line, seconds, log, more = {}) => [`Run ${line}`, seconds, [`##[group]Run ${line}`, line, 'shell: /usr/bin/bash -e {0}', '##[endgroup]', '', ...log], more]

const LINT = run('npm run lint', 11, ['> shop@1.3.2 lint', '> eslint .', ''])
const BUILD = run('npm run build', 19, ['> shop@1.3.2 build', '> vite build', '', '\u001b[36mvite v6.0.0 \u001b[32mbuilding for production...\u001b[39m', 'transforming...', '\u001b[32m✓\u001b[39m 214 modules transformed.', 'rendering chunks...', 'computing gzip size...', '\u001b[2mdist/\u001b[22m\u001b[32mindex.html                 \u001b[39m\u001b[1m\u001b[2m  0.71 kB\u001b[22m\u001b[1m\u001b[22m\u001b[2m │ gzip:  0.41 kB\u001b[22m', '\u001b[2mdist/\u001b[22m\u001b[36massets/index-BYz1Kd3w.js   \u001b[39m\u001b[1m\u001b[2m 84.12 kB\u001b[22m\u001b[1m\u001b[22m\u001b[2m │ gzip: 29.80 kB\u001b[22m', '\u001b[32m✓ built in 1.84s\u001b[39m'])
const SIZE = run('node tools/size.mjs --most 90', 2, ['dist/assets/index-BYz1Kd3w.js  84.1 kB of 90 kB', 'The bundle is within its size.'])
const suites = (all) => all.map(([name, n, ms]) => ` \u001b[32m✓\u001b[39m ${name} \u001b[2m(\u001b[22m\u001b[2m${n} tests\u001b[22m\u001b[2m)\u001b[22m\u001b[90m ${ms}\u001b[2mms\u001b[22m\u001b[39m`)
const SUITES = [['src/checkout/pay.test.ts', 9, 41], ['src/checkout/cart.test.ts', 7, 12], ['src/router.test.ts', 14, 23], ['src/price.test.ts', 6, 8], ['src/account/orders.test.ts', 18, 96]]
const TEST = run('npm test', 27, ['> shop@1.3.2 test', '> vitest run', '', ' \u001b[1m\u001b[46m RUN \u001b[49m\u001b[22m \u001b[36mv2.1.0\u001b[39m \u001b[90m/home/runner/work/shop/shop\u001b[39m', '', ...suites(SUITES), '', '\u001b[2m Test Files \u001b[22m \u001b[1m\u001b[32m5 passed\u001b[39m\u001b[22m\u001b[90m (5)\u001b[39m', '\u001b[2m      Tests \u001b[22m \u001b[1m\u001b[32m54 passed\u001b[39m\u001b[22m\u001b[90m (54)\u001b[39m', '\u001b[2m   Duration \u001b[22m 2.31s'])
const BROKEN = run('npm test', 25, [
  '> shop@1.3.2 test',
  '> vitest run',
  '',
  ' \u001b[1m\u001b[46m RUN \u001b[49m\u001b[22m \u001b[36mv2.1.0\u001b[39m \u001b[90m/home/runner/work/shop/shop\u001b[39m',
  '',
  ...suites(SUITES),
  ' \u001b[31m❯\u001b[39m src/search/box.test.ts \u001b[2m(\u001b[22m\u001b[2m6 tests\u001b[22m\u001b[2m | \u001b[22m\u001b[31m1 failed\u001b[39m\u001b[2m)\u001b[22m\u001b[90m 188\u001b[2mms\u001b[22m\u001b[39m',
  '   \u001b[31m×\u001b[39m the arrow keys move over what was found\u001b[90m 31\u001b[2mms\u001b[22m\u001b[39m',
  "     \u001b[31m→ Cannot read properties of undefined (reading 'length')\u001b[39m",
  '',
  '\u001b[31m⎯⎯⎯⎯⎯⎯⎯\u001b[39m\u001b[1m\u001b[41m Failed Tests 1 \u001b[49m\u001b[22m\u001b[31m⎯⎯⎯⎯⎯⎯⎯\u001b[39m',
  '',
  '\u001b[41m\u001b[1m FAIL \u001b[22m\u001b[49m src/search/box.test.ts\u001b[2m > \u001b[22mthe arrow keys move over what was found',
  "\u001b[31m\u001b[1mTypeError\u001b[22m: Cannot read properties of undefined (reading 'length')\u001b[39m",
  '\u001b[36m \u001b[2m❯\u001b[22m SearchBox.moved src/search/box.ts:\u001b[2m24:86\u001b[22m\u001b[39m',
  "    \u001b[90m 22| \u001b[39m",
  "    \u001b[90m 23| \u001b[39m  moved(event: KeyboardEvent) {",
  "    \u001b[90m 24| \u001b[39m    if (event.key === 'ArrowDown') this.at = Math.min((this.at ?? -1) + 1, this.found.length - 1)",
  '    \u001b[90m   | \u001b[39m                                                                                      \u001b[31m^\u001b[39m',
  '\u001b[36m \u001b[2m❯\u001b[22m src/search/box.test.ts:\u001b[2m41:7\u001b[22m\u001b[39m',
  '',
  '\u001b[2m Test Files \u001b[22m \u001b[1m\u001b[31m1 failed\u001b[39m\u001b[22m\u001b[2m | \u001b[22m\u001b[1m\u001b[32m5 passed\u001b[39m\u001b[22m\u001b[90m (6)\u001b[39m',
  '\u001b[2m      Tests \u001b[22m \u001b[1m\u001b[31m1 failed\u001b[39m\u001b[22m\u001b[2m | \u001b[22m\u001b[1m\u001b[32m59 passed\u001b[39m\u001b[22m\u001b[90m (60)\u001b[39m',
  '##[error]Process completed with exit code 1.',
], { out: 'failure' })
const BEHIND = run('node tools/prices.mjs --against live', 48, ['Reading the prices of 412 products', 'lamp-3      89.00  89.00', 'lamp-7     129.00  129.00', 'shade-12    24.00  22.00  differs', '##[error]1 price differs from the shop that is live', '##[error]Process completed with exit code 1.'], { out: 'failure' })
const REPORT = run('node tools/report.mjs', 2, ['Wrote report.html'], { always: true })
const PUBLISH = run('npm run release -- "$VERSION"', 41, ['Building 1.3.2', 'Uploading 214 files', 'The shop is live: 1.3.2'])

// tests are the jobs of the workflow Tests: [name, seconds before it starts, steps]. unit is its middle step.
const tests = ({ unit = TEST, slow = 1 } = {}) => [
  ['lint', 4, [...START, LINT, TIDY, DONE]],
  ['unit (ubuntu)', 5, [...START, unit, REPORT, TIDY, DONE]],
  ['unit (macos)', 9, [...START, [unit[0], unit[1] * 3 * slow, unit[2], unit[3]], REPORT, TIDY, DONE]],
  ['build', 6, [...START, BUILD, SIZE, TIDY, DONE]],
]

export function shop(now, diffs = {}, pictures = {}) {
  // ago('2d 3h') is that long before now, as GitHub writes a time; ago('-12d') is after it.
  const ago = (text) => new Date(now - text.split(' ').reduce((sum, part) => sum + parseFloat(part) * UNITS[part.at(-1)], 0)).toISOString().replace(/\.\d+Z$/, 'Z')
  const says = (by, at, body, more = {}) => ({ by, at: ago(at), body, ...more })
  const did = (type, by, at, more = {}) => ({ type, by, at: ago(at), ...more })
  const online = { name: 'docs/online', sha: '61df4754ea0fbb12b3948280cc2243ae591ca131', at: ago('3h'), title: 'Write down how the shop is put online', by: 'mira', diff: diffs['docs-online'] }
  const empty = { name: 'fix/empty-search', sha: 'b39e9731984818fc136c4941d1adc35b09d26a8d', at: ago('1d 2h'), title: 'An empty search asks the server for nothing', by: 'okan', diff: diffs['fix-empty-search'] }

  return {
    me: 'mira',
    repo: { owner: 'lantern', name: 'shop', about: 'The shop of Lantern, a small maker of lamps', base: 'main', role: 'ADMIN', hidden: true, methods: ['squash', 'merge'], method: 'squash', cleans: false },
    people: [
      { login: 'mira', name: 'Mira Kask' },
      { login: 'tobias', name: 'Tobias Rehn' },
      { login: 'june', name: 'June Adeyemi' },
      { login: 'okan', name: 'Okan Tekin' },
      { login: 'deps-bot', name: '', bot: true },
    ],
    labels: [
      { name: 'accessibility', color: '0e8a16', about: 'Someone cannot use it' },
      { name: 'bug', color: 'd73a4a', about: 'Something is broken' },
      { name: 'checkout', color: 'f9c9b0', about: '' },
      { name: 'design', color: 'd4a5f9', about: '' },
      { name: 'docs', color: '0075ca', about: 'Something to write down' },
      { name: 'enhancement', color: '84d6de', about: 'Something new' },
      { name: 'good first issue', color: '7057ff', about: 'Small, and well described' },
      { name: 'mail', color: 'c2b280', about: '' },
      { name: 'performance', color: 'fbca04', about: '' },
      { name: 'question', color: 'd876e3', about: 'Not decided yet' },
      { name: 'search', color: '6fa8f5', about: '' },
      { name: 'urgent', color: 'b60205', about: 'Customers are hit by it now' },
    ],
    milestones: [
      { number: 4, title: '1.4 Checkout', about: 'A checkout that does not lose anything: the cart, the page you came from, the tax.', state: 'open', due: ago('-12d'), at: ago('3h') },
      { number: 5, title: '1.5 Search', about: 'Find a lamp in three keys.', state: 'open', due: ago('-40d'), at: ago('1d') },
      { number: 6, title: '2.0', about: '', state: 'open', due: null, at: ago('20d') },
      { number: 3, title: '1.3', about: 'Accounts and orders', state: 'closed', due: ago('31d'), at: ago('30d'), closed: ago('30d') },
    ],
    pulls: [
      {
        number: 31,
        title: 'Keep the cart when a payment fails',
        head: 'feat/checkout',
        by: 'tobias',
        created: ago('1d 4h'),
        at: ago('48m'),
        labels: ['bug', 'checkout'],
        people: ['tobias'],
        milestone: 4,
        asked: ['mira'],
        closes: [27],
        likes: { THUMBS_UP: 2, HOORAY: 1 },
        body: `A payment that failed emptied the cart, because \`pay()\` cleared it **before** the bank had answered. Now the cart goes once the order is there, and the page says what the bank said.

| What happened | Before | Now |
| --- | --- | --- |
| The bank says no | an empty cart | the cart as it was, and why |
| The person is offline | an error in the console | "You seem to be offline", with **Try again** |
| A second press of Pay | two orders | one order, by its key |

### What is in it

- [x] \`pay()\` empties the cart last
- [x] The cart is kept in \`localStorage\`, so a reload keeps it too
  - it was in \`sessionStorage\`, which a new tab does not see
- [x] Tests for a card that is declined and one that has expired
- [ ] Try it with a card of the test bank

> [!NOTE]
> The key of a payment needs the API of 14 December or later.

Closes #27.`,
        commits: [
          { sha: '16682e56fda18547845c52ff04d37e768501c657', title: 'Empty the cart once the order is there', text: 'A payment that failed emptied the cart, because it was cleared before the\nbank had answered.', at: ago('1d 5h'), by: 'tobias', diff: diffs['31-1'] },
          { sha: '06f1f4309f225761e657ecd44632bb39c5a65b1f', title: 'Say what the bank said, and offer to try again', text: '', at: ago('1d 4h 10m'), by: 'tobias', diff: diffs['31-2'] },
          { sha: '8481b3e85799274a227dea0a58f34d5fec6f1f42', title: 'Write down what a failed payment does', text: 'And take out the checkout from before 1.2, which nothing opens any more.', at: ago('52m'), by: 'tobias', diff: diffs['31-3'] },
        ],
        diff: diffs['31'],
        reviews: [
          {
            ...says('june', '20h', 'This reads well, and I could not lose a cart any more. Two questions on the lines.'),
            state: 'COMMENTED',
            threads: [
              {
                path: 'src/checkout/pay.ts',
                line: 16,
                comments: [
                  says('june', '20h', 'When they press **Try again**, is that the same key as before? If it is a new one, a payment that went through after all is made a second time.'),
                  says('tobias', '19h', 'Good point. The page keeps the key and hands it in:\n\n```ts\nconst key = crypto.randomUUID()\nawait pay(card, key)\n```\n\nI will say so in the comment above `pay`.'),
                ],
              },
              { path: 'src/checkout/cart.ts', line: 5, done: 'tobias', comments: [says('june', '20h', 'What is in the browser may be from an older version. Does it matter?'), says('tobias', '18h 30m', 'No, the shape has not changed since 1.0. If it does, the key gets a number.')] },
            ],
          },
        ],
        comments: [says('okan', '22h', 'I tried it with the card `4000 0000 0000 0002`: the cart is still there and the page says **Your bank said no to this card**. 🎉', { likes: { HEART: 1 } }), says('tobias', '50m', '@mira the last commit writes it down in `docs/checkout.md`. Could you look at the words on the page? #24 has the same one for a wrong password.')],
        events: [did('LabeledEvent', 'tobias', '1d 4h', { label: 'bug' }), did('LabeledEvent', 'tobias', '1d 3h 59m', { label: 'checkout' }), did('MilestonedEvent', 'tobias', '1d 3h 58m', { milestone: '1.4 Checkout' }), did('ReviewRequestedEvent', 'tobias', '1d 3h 58m', { who: 'june' }), did('ReviewRequestedEvent', 'tobias', '49m', { who: 'mira' })],
        statuses: [{ context: 'preview', state: 'SUCCESS', url: 'https://pr-31.preview.lantern.example', at: ago('44m') }],
      },
      {
        number: 30,
        title: 'Keep the page asked for after a login',
        head: 'fix/login',
        by: 'mira',
        created: ago('2d 2h'),
        at: ago('5h'),
        labels: ['bug'],
        people: ['mira'],
        milestone: 4,
        asked: [],
        closes: [24],
        body: 'Somebody who opens `/cart`, logs in and lands on the home page has to find the cart again. `login()` now takes the page they came for.\n\nA page outside the shop is not opened: `//elsewhere.example` goes to the home page.\n\nCloses #24.',
        commits: [{ sha: '1ef6bba71016c2523a16193484b9d7e0dba5fa60', title: 'Keep the page asked for after a login', text: '', at: ago('2d 3h'), by: 'mira', diff: diffs['30'] }],
        diff: diffs['30'],
        reviews: [{ ...says('june', '5h', 'Works, also with the link from the order mail.'), state: 'APPROVED', threads: [] }],
        comments: [],
        events: [did('LabeledEvent', 'mira', '2d 2h', { label: 'bug' }), did('MilestonedEvent', 'mira', '2d 2h', { milestone: '1.4 Checkout' }), did('ReviewRequestedEvent', 'mira', '2d 1h', { who: 'june' })],
        statuses: [],
      },
      {
        number: 29,
        title: 'Search as the person types',
        head: 'feat/search',
        by: 'mira',
        created: ago('3d'),
        at: ago('6h'),
        labels: ['enhancement', 'search'],
        people: ['mira'],
        milestone: 5,
        asked: [],
        closes: [22],
        body: 'The box asks 120 ms after the last key, stops the question before, and the arrow keys move over what was found.\n\n- [x] What begins with the words comes first\n- [ ] Enter opens the one that is marked\n- [ ] Try it with a screen reader\n\nCloses #22.',
        commits: [
          { sha: 'd68bd0d8d42645371e59b20cd35421cbe7d657c8', title: 'Rank what a search finds, and stop the one before', text: '', at: ago('3d 1h'), by: 'mira', diff: diffs['29-1'] },
          { sha: '89e6b28a840e6067bc444b4b6ec160d4f24592c8', title: 'Search as the person types', text: '', at: ago('7h'), by: 'mira', diff: diffs['29-2'] },
        ],
        diff: diffs['29'],
        reviews: [
          {
            ...says('tobias', '6h', 'The ranking is what I would want. Before this can go in, the box needs a state for "nothing was found": now the list is just empty.'),
            state: 'CHANGES_REQUESTED',
            threads: [
              { path: 'src/search/box.ts', line: 24, comments: [says('tobias', '6h', '`this.found` is not there before the first answer, so an early arrow key throws. The test that fails says the same.')] },
              { path: 'src/search/rank.ts', line: 10, comments: [says('tobias', '6h', 'A small one: this sorts without the copy.\n\n```suggestion\n  return products.toSorted((a, b) => place(a) - place(b) || b.sold - a.sold)\n```')] },
            ],
          },
        ],
        comments: [],
        events: [did('ReviewRequestedEvent', 'mira', '2d 23h', { who: 'tobias' })],
        statuses: [],
      },
      {
        number: 28,
        title: 'Bump the build tools',
        head: 'chore/deps',
        by: 'deps-bot',
        created: ago('3h'),
        at: ago('3m'),
        labels: [],
        people: [],
        milestone: null,
        asked: ['june'],
        closes: [],
        body: 'Newer versions of 40 packages that build and test the shop.\n\n<details>\n<summary>What changed in Vite 6.0.5</summary>\n\n- The dev server starts 80 ms sooner\n- A page with two scripts keeps their order\n\n</details>\n\nNothing the shop sends to a browser changes.',
        commits: [{ sha: '1e08ff70f8710325d7f49e68e4441df3ab3e7415', title: 'Bump the build tools', text: '', at: ago('4m'), by: 'deps-bot' }],
        diff: DEPS + lockDiff(),
        reviews: [],
        comments: [],
        events: [did('ReviewRequestedEvent', 'deps-bot', '3h', { who: 'june' }), did('HeadRefForcePushedEvent', 'deps-bot', '4m')],
        statuses: [],
      },
      {
        number: 26,
        title: 'Show prices with the tax of the country',
        head: 'feat/eu-tax',
        by: 'june',
        created: ago('5d'),
        at: ago('1d 2h'),
        labels: ['enhancement', 'checkout'],
        people: ['june'],
        milestone: 4,
        asked: ['tobias'],
        closes: [19],
        conflict: true,
        body: 'Each country of the EU adds its own tax. The table is from the finance ministry of each, as of this month.\n\nCloses #19.',
        commits: [{ sha: '9b0bf9e2b28e50e802b7f95cafe44ff7421b108c', title: 'Show prices with the tax of the country', text: '', at: ago('5d'), by: 'june', diff: diffs['26'] }],
        diff: diffs['26'],
        reviews: [],
        comments: [says('okan', '1d 2h', 'Where do we get the country from before the person has typed an address?')],
        events: [did('ReviewRequestedEvent', 'june', '5d', { who: 'tobias' })],
        statuses: [],
      },
      {
        number: 25,
        title: 'A dark theme',
        head: 'feat/dark',
        by: 'june',
        draft: true,
        created: ago('6d'),
        at: ago('2d 6h'),
        labels: ['design'],
        people: ['june'],
        milestone: null,
        asked: [],
        closes: [],
        body: 'Both schemes in one set of tokens, with `light-dark()`. The photos still need a look, so this is a draft. For #17.',
        commits: [{ sha: '1c0d4656ed078afa0caee0f764574b26a25aed81', title: 'Both schemes in one set of tokens', text: '', at: ago('6d'), by: 'june', diff: diffs['25'] }],
        diff: diffs['25'],
        reviews: [],
        comments: [],
        events: [did('CrossReferencedEvent', 'june', '6d', { from: 17 })],
        statuses: [],
      },
      { number: 23, title: 'Order mails say when the lamp arrives', head: 'feat/mail-date', by: 'okan', state: 'MERGED', created: ago('11d'), at: ago('8d'), closed: ago('8d'), mergedBy: 'mira', labels: ['mail'], people: ['okan'], milestone: 4, asked: [], closes: [14], body: 'Closes #14.', commits: [{ sha: 'a3c1f0d2b4e5968778695a4b3c2d1e0f11223344', title: 'Order mails say when the lamp arrives', text: '', at: ago('11d'), by: 'okan', diff: diffs['26'] }], diff: diffs['26'], reviews: [{ ...says('mira', '8d 2h', ''), state: 'APPROVED', threads: [] }], comments: [], events: [did('MergedEvent', 'mira', '8d', { sha: 'b7d0c9e8f7a6b5c4d3e2f1a0b9c8d7e6f5a4b3c2' }), did('HeadRefDeletedEvent', 'mira', '8d')], statuses: [] },
      { number: 21, title: 'Speed up the build', head: 'perf/build', by: 'tobias', state: 'MERGED', created: ago('15d'), at: ago('13d'), closed: ago('13d'), mergedBy: 'tobias', labels: ['performance'], people: ['tobias'], milestone: 4, asked: [], closes: [], body: 'From 41 s to 19 s.', commits: [{ sha: 'c4d5e6f708192a3b4c5d6e7f8091a2b3c4d5e6f7', title: 'Build the pages side by side', text: '', at: ago('15d'), by: 'tobias', diff: diffs['25'] }], diff: diffs['25'], reviews: [{ ...says('june', '13d', '😮'), state: 'APPROVED', threads: [] }], comments: [], events: [did('MergedEvent', 'tobias', '13d', { sha: 'd1e2f3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0' })], statuses: [] },
      { number: 18, title: 'Try Rust for the price table', head: 'try/rust', by: 'okan', state: 'CLOSED', created: ago('24d'), at: ago('20d'), closed: ago('20d'), labels: [], people: [], milestone: null, asked: [], closes: [], body: 'Faster, but one more tool to install for everybody.', commits: [{ sha: 'e9f8a7b6c5d4e3f2a1b0c9d8e7f6a5b4c3d2e1f0', title: 'Try Rust for the price table', text: '', at: ago('24d'), by: 'okan', diff: diffs['26'] }], diff: diffs['26'], reviews: [], comments: [says('okan', '20d', 'Not worth it for eight rows.')], events: [did('ClosedEvent', 'okan', '20d')], statuses: [] },
    ],
    issues: [
      {
        number: 27,
        title: 'The checkout empties the cart when the card is declined',
        by: 'okan',
        created: ago('2d 6h'),
        at: ago('1d 4h'),
        labels: ['bug', 'checkout', 'urgent'],
        people: ['tobias'],
        milestone: 4,
        likes: { THUMBS_UP: 4 },
        body: `Three customers wrote today that they had to fill their cart again.

**To see it**

1. Put any lamp in the cart
2. Pay with \`4000 0000 0000 0002\`, which every test bank declines
3. The page says "The payment failed", and the cart is empty

**What I expected**

The cart as it was, and a word on what is wrong with the card.

![The empty cart after a payment that failed](https://github.com/user-attachments/assets/2f1c7e64-8a0b-4c1f-9d57-6f1b3a9e0c11)

\`\`\`
POST /orders 402
{"code":"card_declined"}
\`\`\``,
        comments: [says('mira', '2d 5h', 'I see it too. `pay()` clears the cart before it asks the bank, in `src/checkout/pay.ts`.'), says('tobias', '1d 6h', 'I take this one.', { likes: { THUMBS_UP: 1 } })],
        events: [did('LabeledEvent', 'okan', '2d 6h', { label: 'bug' }), did('LabeledEvent', 'mira', '2d 5h', { label: 'checkout' }), did('LabeledEvent', 'mira', '2d 5h', { label: 'urgent' }), did('MilestonedEvent', 'mira', '2d 5h', { milestone: '1.4 Checkout' }), did('AssignedEvent', 'tobias', '1d 6h', { who: 'tobias' }), did('CrossReferencedEvent', 'tobias', '1d 4h', { from: 31, closes: true })],
        pinned: true,
      },
      { number: 24, title: 'The login page forgets where you came from', by: 'june', created: ago('4d'), at: ago('2d 2h'), labels: ['bug'], people: ['mira'], milestone: 4, body: 'Open `/cart` without being logged in, log in, and you are on the home page.', comments: [], events: [did('AssignedEvent', 'mira', '3d', { who: 'mira' }), did('CrossReferencedEvent', 'mira', '2d 2h', { from: 30, closes: true })] },
      { number: 22, title: 'Search shows nothing until you press Enter', by: 'okan', created: ago('9d'), at: ago('3d'), labels: ['enhancement', 'search'], people: ['mira'], milestone: 5, body: 'People stop typing and wait. In the shop on the market square they asked me whether it was broken.', comments: [says('june', '8d', 'Same here. Something under 200 ms would feel right.')], events: [did('CrossReferencedEvent', 'mira', '3d', { from: 29, closes: true })] },
      { number: 20, title: 'Order mails arrive twice for some customers', by: 'okan', created: ago('7h'), at: ago('2h'), labels: ['bug', 'mail', 'urgent'], people: [], milestone: null, body: 'Eleven customers got two mails for one order since Monday. All of them paid by card on a phone.\n\n- The orders themselves are there once\n- The two mails are 30 s apart, which is how long our mail queue waits before it tries again\n\n@tobias could this be the new time limit?', comments: [says('tobias', '4h', 'It could. The queue gives up after 10 s now, and the mail server sometimes takes 12.'), says('okan', '2h', 'Two more this morning.')], events: [did('LabeledEvent', 'mira', '6h', { label: 'urgent' })] },
      { number: 19, title: 'Prices for the EU need the tax in them', by: 'june', created: ago('16d'), at: ago('5d'), labels: ['enhancement', 'checkout'], people: ['june'], milestone: 4, body: 'By law a price that a person sees has the tax in it.', comments: [], events: [did('CrossReferencedEvent', 'june', '5d', { from: 26, closes: true })] },
      { number: 17, title: 'A dark theme', by: 'okan', created: ago('19d'), at: ago('6d'), labels: ['design', 'enhancement'], people: ['june'], milestone: 6, body: 'We sell lamps. Half of our visitors come after 21:00.', comments: [says('june', '18d', 'I would love to.')], events: [did('CrossReferencedEvent', 'june', '6d', { from: 25 })], likes: { THUMBS_UP: 6, HEART: 2 } },
      { number: 16, title: 'The size picker cannot be reached with the Tab key', by: 'june', created: ago('20d'), at: ago('12d'), labels: ['accessibility', 'bug', 'good first issue'], people: [], milestone: 4, body: 'The sizes are `<div>`s. They need to be radio buttons.', comments: [], events: [] },
      { number: 15, title: 'Write down how the shop is put online', by: 'tobias', created: ago('22d'), at: ago('22d'), labels: ['docs', 'good first issue'], people: [], milestone: null, body: 'Only Mira and I know. A page in `docs/` would do.', comments: [], events: [] },
      { number: 13, title: 'The home page loads 3 MB of photos', by: 'tobias', created: ago('26d'), at: ago('10d'), labels: ['performance'], people: ['okan'], milestone: 5, body: 'On a phone with a weak signal the first lamp shows after 9 s.', comments: [says('okan', '10d', 'With AVIF it is 640 kB. I have a script.')], events: [] },
      { number: 11, title: 'Let people pay by invoice', by: 'okan', created: ago('33d'), at: ago('14d'), labels: ['checkout', 'question'], people: [], milestone: 6, body: 'Hotels ask for it. What happens when they do not pay?', comments: [], events: [] },
      { number: 14, title: 'Say in the order mail when the lamp arrives', by: 'june', state: 'CLOSED', reason: 'COMPLETED', created: ago('25d'), at: ago('8d'), closed: ago('8d'), labels: ['mail'], people: ['okan'], milestone: 4, body: 'Half of the questions we get are about this.', comments: [], events: [did('ClosedEvent', 'mira', '8d', { by: 23 })] },
      { number: 12, title: 'Remember the address for the next order', by: 'mira', state: 'CLOSED', reason: 'COMPLETED', created: ago('40d'), at: ago('30d'), closed: ago('30d'), labels: ['enhancement'], people: ['tobias'], milestone: 3, body: '', comments: [], events: [did('ClosedEvent', 'tobias', '30d', { reason: 'COMPLETED' })] },
      { number: 10, title: 'Orders of an account, on one page', by: 'mira', state: 'CLOSED', reason: 'COMPLETED', created: ago('45d'), at: ago('31d'), closed: ago('31d'), labels: ['enhancement'], people: ['mira'], milestone: 3, body: '', comments: [], events: [did('ClosedEvent', 'mira', '31d', { reason: 'COMPLETED' })] },
      { number: 8, title: 'Sell gift cards', by: 'okan', state: 'CLOSED', reason: 'NOT_PLANNED', created: ago('50d'), at: ago('41d'), closed: ago('41d'), labels: ['question'], people: [], milestone: null, body: '', comments: [says('mira', '41d', 'Not this year: the tax on them is a project of its own.')], events: [did('ClosedEvent', 'mira', '41d', { reason: 'NOT_PLANNED' })] },
    ],
    templates: {
      issues: [
        { name: 'Something is broken', about: 'What you did, what happened, what you expected', title: '', body: '**To see it**\n\n1. \n2. \n\n**What happened**\n\n\n**What I expected**\n' },
        { name: 'An idea', about: 'Who it is for, and what they do today', title: '', body: '**Who is it for?**\n\n\n**What do they do today?**\n' },
      ],
      pulls: [{ filename: '.github/pull_request_template.md', body: '### What and why\n\n\n### How it was tested\n\n- [ ] By hand\n- [ ] With a test\n' }],
    },
    main: diffs.main, // all of it, as the change that began it
    pictures: { 'public/empty-cart.png': [{ content: pictures['empty-cart-before'] }, { in: 31, content: pictures['empty-cart-after'] }].filter(({ content }) => content) },
    branches: [{ name: 'main', sha: MAIN, at: ago('8d'), title: 'Order mails say when the lamp arrives', by: 'okan' }, online, empty],
    local: [
      { name: 'main', sha: MAIN, at: ago('8d'), upstream: 'origin/main', title: 'Order mails say when the lamp arrives', here: true },
      { ...online, upstream: 'origin/docs/online' },
      { name: 'fix/size-picker', sha: 'a1e0b4a5c562903728ee40b3be342e8ffa1baf8c', at: ago('20m'), upstream: null, title: 'A size that is sold out cannot be picked', diff: diffs['fix-size-picker'], commits: [{ sha: '0cf3743cf134f96d19ea1ce77b53e5221a6f4702', at: ago('45m'), title: 'The sizes are radio buttons', text: 'A row of buttons could not be reached with the Tab key, and nothing said which one was picked.' }, { sha: 'a1e0b4a5c562903728ee40b3be342e8ffa1baf8c', at: ago('20m'), title: 'A size that is sold out cannot be picked' }] },
      { name: 'fix/login', sha: '1ef6bba71016c2523a16193484b9d7e0dba5fa60', at: ago('2d 3h'), upstream: 'origin/fix/login', title: 'Keep the page asked for after a login' },
      { name: 'feat/search', sha: '89e6b28a840e6067bc444b4b6ec160d4f24592c8', at: ago('7h'), upstream: 'origin/feat/search', title: 'Search as the person types' },
    ],
    workflows: [
      { id: 101, name: 'Tests', path: '.github/workflows/tests.yml', state: 'active' },
      { id: 102, name: 'Release', path: '.github/workflows/release.yml', state: 'active' },
      { id: 103, name: 'Prices', path: '.github/workflows/prices.yml', state: 'active' },
      { id: 104, name: 'Old checkout', path: '.github/workflows/old.yml', state: 'disabled_manually' },
    ],
    runs: [
      { id: 9012, flow: 'Tests', title: 'Bump the build tools', branch: 'chore/deps', sha: '1e08ff70f8710325d7f49e68e4441df3ab3e7415', event: 'pull_request', by: 'deps-bot', at: ago('4m'), jobs: tests({ slow: 6 }) },
      { id: 9011, flow: 'Tests', title: 'Keep the cart when a payment fails', branch: 'feat/checkout', sha: '8481b3e85799274a227dea0a58f34d5fec6f1f42', event: 'pull_request', by: 'tobias', at: ago('50m'), jobs: tests() },
      { id: 9010, flow: 'Tests', title: 'Search as the person types', branch: 'feat/search', sha: '89e6b28a840e6067bc444b4b6ec160d4f24592c8', event: 'pull_request', by: 'mira', at: ago('6h 50m'), jobs: tests({ unit: BROKEN }), next: tests() },
      { id: 9009, flow: 'Prices', title: 'Prices', branch: 'main', sha: MAIN, event: 'schedule', by: 'mira', at: ago('9h'), jobs: [['compare', 3, [...START, BEHIND, TIDY, DONE]]] },
      { id: 9008, flow: 'Tests', title: 'Show prices with the tax of the country', branch: 'feat/eu-tax', sha: '9b0bf9e2b28e50e802b7f95cafe44ff7421b108c', event: 'pull_request', by: 'june', at: ago('1d 3h'), jobs: tests() },
      { id: 9007, flow: 'Prices', title: 'Prices', branch: 'main', sha: MAIN, event: 'schedule', by: 'mira', at: ago('1d 9h'), jobs: [['compare', 3, [...START, run('node tools/prices.mjs --against live', 46, ['Reading the prices of 412 products', 'All prices are the same.']), TIDY, DONE]]] },
      { id: 9006, flow: 'Tests', title: 'Keep the page asked for after a login', branch: 'fix/login', sha: '1ef6bba71016c2523a16193484b9d7e0dba5fa60', event: 'pull_request', by: 'mira', at: ago('2d 3h'), jobs: tests() },
      { id: 9005, flow: 'Tests', title: 'Both schemes in one set of tokens', branch: 'feat/dark', sha: '1c0d4656ed078afa0caee0f764574b26a25aed81', event: 'pull_request', by: 'june', at: ago('6d'), jobs: tests(), cancelled: ago('5d 23h 59m') },
      { id: 9004, flow: 'Release', title: 'Release 1.3.2', branch: 'main', sha: MAIN, event: 'workflow_dispatch', by: 'mira', at: ago('7d 22h'), jobs: [['release', 4, [...START, BUILD, PUBLISH, TIDY, DONE]]] },
      { id: 9003, flow: 'Tests', title: 'Order mails say when the lamp arrives', branch: 'main', sha: MAIN, event: 'push', by: 'mira', at: ago('8d'), jobs: tests() },
    ],
    next: 32,
    ids: 5000,
  }
}
