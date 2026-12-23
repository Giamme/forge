// jobs.mjs: what the workflows of lantern/shop do: their files, the steps of their jobs with the time these take and
// what they write, and the runs of the last three weeks. A run says which recipe its jobs follow, so that the world
// stays small: {of: 'tests', unit: 'broken'}.

// ---- steps: [name, seconds, lines of its log, what else is known of it]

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

const EXIT = '##[error]Process completed with exit code 1.'
const BAD = { out: 'failure' }
const UNTIDY = run('npm run lint', 12, [
  '> shop@1.3.2 lint',
  '> eslint .',
  '',
  '/home/runner/work/shop/shop/src/checkout/pay.ts',
  "##[error]  14:9  error  'order' is assigned a value but never used  @typescript-eslint/no-unused-vars",
  '',
  '✖ 1 problem (1 error, 0 warnings)',
  '',
  EXIT,
], { ...BAD, notes: [{ path: 'src/checkout/pay.ts', line: 14, title: '', message: "'order' is assigned a value but never used" }] })
const HEAVY = run('node tools/size.mjs --most 90', 2, ['dist/assets/index-DkW1qx0f.js  96.3 kB of 90 kB', '##[error]The bundle is 6.3 kB over its size.', EXIT], BAD)
const RUST = run('cargo build --release', 38, [
  '   Compiling prices v0.1.0 (/home/runner/work/shop/shop/tools/prices)',
  '\u001b[0m\u001b[1m\u001b[38;5;9merror[E0382]\u001b[0m\u001b[0m\u001b[1m: borrow of moved value: `row`\u001b[0m',
  '\u001b[0m  \u001b[0m\u001b[0m\u001b[1m\u001b[38;5;12m--> \u001b[0m\u001b[0msrc/table.rs:41:22\u001b[0m',
  '   |',
  '38 |     for row in rows {',
  '   |         --- move occurs because `row` has type `Row`, which does not implement the `Copy` trait',
  '41 |         println!("{}", row.name);',
  '   |                        ^^^^^^^^ value borrowed here after move',
  '',
  'error: could not compile `prices` (bin "prices") due to 1 previous error',
  '##[error]Process completed with exit code 101.',
], BAD)
const AWAY = run('node tools/prices.mjs --against live', 31, ['Reading the prices of 412 products', '##[error]FetchError: request to https://shop.lantern.example/api/prices failed, reason: connect ETIMEDOUT 203.0.113.7:443', EXIT], BAD)
const EQUAL = run('node tools/prices.mjs --against live', 46, ['Reading the prices of 412 products', 'All prices are those of the shop that is live.'])
const KEEP = ['Run actions/upload-artifact@v4', 2, ['##[group]Run actions/upload-artifact@v4', 'with:', '  name: dist', '  path: dist', '##[endgroup]', 'With the provided path, there will be 214 files uploaded', 'Artifact dist has been successfully uploaded!']]
const FETCH = ['Run actions/download-artifact@v4', 2, ['##[group]Run actions/download-artifact@v4', 'with:', '  name: dist', '##[endgroup]', 'Artifact download completed successfully.']]

// The pages that the browser opens, one after the other.
const SPECS = {
  'search.spec.ts': ['finds a lamp by its name', 'finds nothing, and says so', 'keeps the words after going back', 'the arrow keys move over what was found', 'asks once for a word typed fast'],
  'checkout.spec.ts': ['pays with a card', 'a second press of Pay makes one order', 'a declined card keeps the cart', 'an expired card says so', 'the tax is that of the country'],
  'account.spec.ts': ['logs in from the cart and lands there again', 'shows the orders of a year', 'a link from an order mail opens it', 'forgets the address when asked'],
  'catalogue.spec.ts': ['shows the lamps of a room', 'sorts by price', 'a size that is sold out cannot be picked', 'reads well at 200 percent', 'loads more at the end of the list', 'keeps its place after going back'],
}
const PLACES = ['a wide window', 'a phone', 'a tablet', 'a slow connection', 'large type', 'no JavaScript', 'a dark room']
// What a test that fails did, what it looked for, and what it found there, by how its title begins.
const LOOKS = {
  'a size that is sold out': { does: "await page.goto('/lamps/harbour')", at: "getByRole('radio', { name: 'Large' })", check: 'toBeDisabled', wanted: 'disabled', got: 'enabled', saw: ['  9 × locator resolved to <input value="l" type="radio" name="size"/>', '    - unexpected value "enabled"'] },
  'a declined card keeps the cart': { does: "await page.getByRole('button', { name: 'Pay' }).click()", at: "getByText('Your bank said no to this card')", check: 'toBeVisible', wanted: 'visible', got: '<element(s) not found>', saw: [] },
}

function browser(name, fails) {
  const lines = ['> shop@1.3.2 e2e', `> playwright test --project ${name}`, '', '[WebServer] The shop is at http://localhost:4173']
  const tests = PLACES.flatMap((place) => Object.entries(SPECS).flatMap(([file, titles]) => titles.map((title, i) => ({ file, at: 9 + i * 11, title: `${title}, in ${place}` }))))
  lines.push(`Running ${tests.length} tests using 2 workers`, '')
  const bad = fails && tests.findIndex(({ title }) => title.startsWith(fails))
  for (const [i, { file, at, title }] of tests.entries()) {
    lines.push(`[WebServer] GET /${file.split('.')[0]} 200 in ${4 + ((i * 7) % 23)}ms`, `[WebServer] GET /api/${file.split('.')[0]}?of=${i + 1} 200 in ${9 + ((i * 13) % 61)}ms`)
    lines.push(i === bad ? `  \u001b[31m✘\u001b[39m  ${String(i + 1).padStart(3)} [${name}] › ${file}:${at}:3 › ${title} \u001b[2m(5.4s)\u001b[22m` : `  \u001b[32m✓\u001b[39m  ${String(i + 1).padStart(3)} [${name}] › ${file}:${at}:3 › ${title} \u001b[2m(${600 + ((i * 97) % 900)}ms)\u001b[22m`)
  }
  if (!fails) return run(`npx playwright test --project ${name}`, 96, [...lines, '', `  \u001b[32m${tests.length} passed\u001b[39m \u001b[2m(1.6m)\u001b[22m`])
  const { file, at, title } = tests[bad]
  const look = LOOKS[fails]
  const checks = `    > ${at + 7} |     await expect(page.${look.at}).${look.check}()`
  return run(`npx playwright test --project ${name}`, 104, [
    ...lines,
    '',
    `  1) [${name}] › ${file}:${at}:3 › ${title} ${'─'.repeat(24)}`,
    '',
    `    Error: \u001b[2mexpect(\u001b[22m\u001b[31mlocator\u001b[39m\u001b[2m).\u001b[22m${look.check}\u001b[2m(\u001b[22m\u001b[2m)\u001b[22m failed`,
    '',
    `    Locator:  ${look.at}`,
    `    Expected: ${look.wanted}`,
    `    Received: ${look.got}`,
    '    Timeout:  5000ms',
    '',
    '    Call log:',
    ...[`- Expect "${look.check}" with timeout 5000ms`, `- waiting for ${look.at}`, ...look.saw].map((said) => `    \u001b[2m  ${said}\u001b[22m`),
    '',
    `      ${at + 6} |     ${look.does}`,
    checks,
    `         |${' '.repeat(checks.lastIndexOf(look.check) - 10)}^`,
    '',
    `        at /home/runner/work/shop/shop/e2e/${file}:${at + 7}:${checks.lastIndexOf(look.check) - 10}`,
    '',
    '  \u001b[31m1 failed\u001b[39m',
    `    \u001b[31m[${name}] › ${file}:${at}:3 › ${title}\u001b[39m`,
    `  \u001b[32m${tests.length - 1} passed\u001b[39m \u001b[2m(1.7m)\u001b[22m`,
    EXIT,
  ], { ...BAD, notes: [{ path: `e2e/${file}`, line: at + 7, title: `[${name}] › ${file}:${at}:3 › ${title}`, message: `Error: expect(locator).${look.check}() failed\n\nTimeout: 5000ms` }] })
}

// ---- recipes: what a run is said to follow, and the jobs that are: [name, seconds before it starts, steps, {machine,
// after: the jobs it waits for, gate: the environment somebody has to let it into}]

const RECIPES = {
  tests({ unit = '', lint = '', size = '', slow = 1 }) {
    const middle = unit === 'broken' ? BROKEN : TEST
    return [
      ['lint', 4, [...START, lint ? UNTIDY : LINT, TIDY, DONE]],
      ['unit (ubuntu)', 5, [...START, middle, REPORT, TIDY, DONE]],
      ['unit (macos)', 9, [...START, [middle[0], middle[1] * 3 * slow, middle[2], middle[3]], REPORT, TIDY, DONE], { machine: 'macos-latest' }],
      ['build', 6, [...START, BUILD, size ? HEAVY : SIZE, TIDY, DONE]],
    ]
  },
  prices: ({ found = '' }) => [['compare', 3, [...START, { behind: BEHIND, away: AWAY }[found] ?? EQUAL, TIDY, DONE]]],
  browser: ({ fails = {} }) => ['chrome', 'firefox', 'webkit'].map((name, i) => [`browser (${name})`, 3 + i, [...START, browser(name, fails[name]), KEEP, TIDY, DONE]]),
  release: () => [
    ['build', 4, [...START, BUILD, KEEP, TIDY, DONE]],
    ['online', 3, [SETUP, FETCH, PUBLISH, TIDY, DONE], { after: ['build'], gate: 'production' }],
  ],
  rust: () => [['build', 5, [SETUP, CHECKOUT, RUST, TIDY, DONE]]],
  own: ({ jobs }) => jobs, // a run that brings its jobs written out, for what no recipe has
}

// What a machine with macOS writes in place of what Ubuntu does.
const MAC = [['ubuntu-24.04', 'macos-15-arm64'], ['Ubuntu', 'macOS'], ['24.04.1', '15.2'], ['LTS', '24C101'], ['Linux-x64', 'macOS-arm64'], ['/opt/hostedtoolcache/node/22.12.0/x64', '/Users/runner/hostedtoolcache/node/22.12.0/arm64'], ['/home/runner/', '/Users/runner/'], ['/usr/bin/bash', '/bin/bash']]
const onMac = (line) => MAC.reduce((text, [from, to]) => text.replace(from, to), line)

// jobsBy gives the jobs of a recipe. pace has all of it take longer or shorter.
export function jobsBy({ of, pace = 1, ...how }) {
  return RECIPES[of](how).map(([name, wait, steps, more = {}]) => [name, wait, steps.map(([title, seconds, log, ...rest]) => [title, Math.round(seconds * pace), more.machine ? log.map(onMac) : log, ...rest]), more])
}

// What a run leaves behind: [name, bytes].
export const LEAVES = { tests: [], prices: [], browser: [['browser-report', 4_213_880]], release: [['dist', 812_331]], rust: [] }

// ---- the runs of the last three weeks, the newest first

const hex = (seed) => Array.from({ length: 40 }, (_, i) => '0123456789abcdef'[(seed * (i + 5) + i * i * 3 + (seed >> (i % 5))) % 16]).join('')

// What went into main, the newest first: [days ago, title, who, sha].
export const trunk = (main) => [
  [8, 'Order mails say when the lamp arrives', 'okan', main],
  [11, 'Say which bulbs fit a lamp', 'june', hex(811)],
  [13, 'Speed up the build', 'tobias', hex(613)],
  [17, 'Lead with the lamps of the season', 'okan', hex(517)],
  [23, 'Orders of a year on one page', 'mira', hex(423)],
].map(([days, title, by, sha]) => ({ days, title, by, sha }))

export function runsOf(ago, main) {
  const commits = trunk(main)
  const on = (days) => commits.find((one) => one.days >= days) ?? commits.at(-1)
  const pull = (id, at, branch, sha, title, by, jobs, more) => ({ id, flow: 'Tests', title, branch, sha, event: 'pull_request', by, at: ago(at), jobs: { of: 'tests', ...jobs }, ...more })
  const nightly = Array.from({ length: 20 }, (_, day) => {
    const { sha } = on(day)
    const pace = 0.94 + ((day * 7) % 11) / 50
    const flaky = { firefox: 'a declined card keeps the cart' }
    const broken = day === 14 || day === 13
    const again = [2, 6, 9, 17].includes(day)
    const weekend = day % 7 > 4
    return [
      { id: 8900 - day * 5, flow: 'Prices', title: 'Prices', branch: 'main', sha, event: 'schedule', by: 'mira', at: ago(`${day}d 9h`), jobs: { of: 'prices', pace, ...(!day && { found: 'behind' }) }, ...(day === 12 && { before: [{ at: ago(`${day}d 9h`), jobs: { of: 'prices', found: 'away' } }], at: ago(`${day}d 8h 20m`) }) },
      !weekend && {
        id: 8902 - day * 5,
        flow: 'Browser',
        title: 'Browser',
        branch: 'main',
        sha,
        event: 'schedule',
        by: 'mira',
        at: ago(`${day}d 10h 30m`),
        jobs: { of: 'browser', pace, ...(broken && { fails: { webkit: 'a size that is sold out', firefox: 'a size that is sold out' } }) },
        ...(again && { before: [{ at: ago(`${day}d 10h 30m`), jobs: { of: 'browser', pace, fails: flaky } }], at: ago(`${day}d 8h`) }),
      },
    ].filter(Boolean)
  }).flat()
  // Its first two runs have the numbers that the rest of the invented repository knows them by.
  const known = new Map([[8900, 9009], [8895, 9007]])
  return [
    pull(9012, '4m', 'chore/deps', '1e08ff70f8710325d7f49e68e4441df3ab3e7415', 'Bump the build tools', 'deps-bot', { slow: 6 }),
    { id: 9013, flow: 'Release', title: 'Release 1.4.0-beta.1', branch: 'main', sha: main, event: 'workflow_dispatch', by: 'tobias', at: ago('14m'), jobs: { of: 'release' }, gates: { production: { who: ['mira'] } } },
    pull(9011, '50m', 'feat/checkout', '8481b3e85799274a227dea0a58f34d5fec6f1f42', 'Keep the cart when a payment fails', 'tobias', {}),
    pull(9010, '6h 50m', 'feat/search', '89e6b28a840e6067bc444b4b6ec160d4f24592c8', 'Search as the person types', 'mira', { unit: 'broken' }, { next: { of: 'tests' } }),
    pull(9008, '1d 3h', 'feat/eu-tax', '9b0bf9e2b28e50e802b7f95cafe44ff7421b108c', 'Show prices with the tax of the country', 'june', {}),
    pull(9016, '1d 4h 5m', 'feat/checkout', '06f1f4309f225761e657ecd44632bb39c5a65b1f', 'Keep the cart when a payment fails', 'tobias', { pace: 1.06 }),
    pull(9015, '1d 4h 50m', 'feat/checkout', '16682e56fda18547845c52ff04d37e768501c657', 'Keep the cart when a payment fails', 'tobias', { lint: 'bad' }),
    pull(9006, '2d 3h', 'fix/login', '1ef6bba71016c2523a16193484b9d7e0dba5fa60', 'Keep the page asked for after a login', 'mira', {}),
    pull(9014, '3d 1h', 'feat/search', 'd68bd0d8d42645371e59b20cd35421cbe7d657c8', 'Search as the person types', 'mira', { pace: 0.97 }),
    pull(9005, '6d', 'feat/dark', '1c0d4656ed078afa0caee0f764574b26a25aed81', 'Both schemes in one set of tokens', 'june', {}, { cancelled: ago('5d 23h 59m') }),
    { id: 9004, flow: 'Release', title: 'Release 1.3.2', branch: 'main', sha: main, event: 'workflow_dispatch', by: 'mira', at: ago('7d 22h'), jobs: { of: 'release' }, gates: { production: { who: ['mira'], let: ago('7d 21h 50m') } } },
    ...commits.map(({ days, title, by, sha }, i) => ({ id: i ? 8700 - i : 9003, flow: 'Tests', title, branch: 'main', sha, event: 'push', by, at: ago(`${days}d`), jobs: { of: 'tests', pace: 1 + (i % 3) / 12 } })),
    pull(8960, '9d 2h', 'feat/mail-date', hex(2309), 'Order mails say when the lamp arrives', 'okan', {}),
    pull(8959, '10d 20h', 'feat/mail-date', hex(2308), 'Order mails say when the lamp arrives', 'okan', { pace: 1.1 }),
    pull(8958, '10d 22h', 'feat/mail-date', hex(2307), 'Order mails say when the lamp arrives', 'okan', { unit: 'broken' }),
    pull(8957, '13d 5h', 'perf/build', hex(2106), 'Speed up the build', 'tobias', { pace: 0.8 }),
    pull(8956, '14d 1h', 'perf/build', hex(2105), 'Speed up the build', 'tobias', { size: 'over' }),
    { id: 8950, flow: 'Release', title: 'Release 1.3.1', branch: 'main', sha: commits[2].sha, event: 'workflow_dispatch', by: 'mira', at: ago('12d 3h'), jobs: { of: 'release' }, gates: { production: { who: ['mira'], let: ago('12d 2h 58m') } } },
    ...nightly.map((one) => ({ ...one, id: known.get(one.id) ?? one.id })),
  ].sort((a, b) => b.at.localeCompare(a.at))
}

export const WORKFLOWS = [
  { id: 101, name: 'Tests', path: '.github/workflows/tests.yml', state: 'active' },
  { id: 102, name: 'Release', path: '.github/workflows/release.yml', state: 'active' },
  { id: 103, name: 'Prices', path: '.github/workflows/prices.yml', state: 'active' },
  { id: 105, name: 'Browser', path: '.github/workflows/browser.yml', state: 'active' },
  { id: 104, name: 'Old checkout', path: '.github/workflows/old.yml', state: 'disabled_manually' },
]

export const CACHES = [
  { id: 7101, key: 'node-cache-Linux-x64-npm-5ca8faf', ref: 'refs/heads/main', size: 98_412_331, used: '9h' },
  { id: 7102, key: 'node-cache-macOS-arm64-npm-5ca8faf', ref: 'refs/heads/main', size: 101_920_114, used: '9h' },
  { id: 7103, key: 'playwright-Linux-1.49.0', ref: 'refs/heads/main', size: 412_880_902, used: '10h' },
  { id: 7104, key: 'node-cache-Linux-x64-npm-82c38d6', ref: 'refs/pull/28/merge', size: 99_120_448, used: '3m' },
  { id: 7105, key: 'cargo-Linux-0c1f9a', ref: 'refs/pull/18/merge', size: 733_004_120, used: '20d' },
]
