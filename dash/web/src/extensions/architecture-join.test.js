// Several repositories as one project: which service a call goes to, who answers it in another repository, and what is
// said where nobody does.
import { describe, expect, it } from 'vitest'
import { Atlas } from '../../../internal/extensions/builtin/architecture/map/atlas.js'
import { tidy } from '../../../internal/extensions/builtin/architecture/map/book.js'
import { changesOf, headline, wordsOf } from '../../../internal/extensions/builtin/architecture/map/compare.js'
import { findingsOf } from '../../../internal/extensions/builtin/architecture/map/health.js'
import { joined } from '../../../internal/extensions/builtin/architecture/read/join.js'
import { baseOfCall, isOf, serviceIn } from '../../../internal/extensions/builtin/architecture/read/services.js'
import { readProject } from './read-project.js'

const express = (...routes) => `import express from 'express'\nconst app = express()\n${routes.map(([verb, path]) => `app.${verb}('${path}', (req, res) => res.json({}))`).join('\n')}\n`
const pack = (name, more = {}) => JSON.stringify({ name, dependencies: { express: '4' }, ...more })

const PAY = { 'package.json': pack('tea-pay'), 'src/server.js': express(['post', '/api/payments'], ['get', '/api/payments/:id'], ['get', '/health']) }
const STOCK = { 'package.json': pack('tea-stock'), 'src/server.js': express(['get', '/api/items/:id'], ['get', '/health']) }
const shop = (calls, more = {}) => ({ 'package.json': pack('tea-shop'), 'src/calls.js': `const payUrl = process.env.PAY_API_URL\nconst stockUrl = process.env.STOCK_API_URL\nexport async function go(id) {\n${calls.map((one) => `  await ${one}`).join('\n')}\n}\n`, ...more })
const join = (repos, how) => joined(Object.entries(repos).map(([name, files]) => ({ name, repo: `github.com/tea/tea-${name}`, state: readProject(files) })), how)
const callsOf = (state) => state.wires.calls.map(({ from, to, text }) => `${from} -> ${to} ${text}`)
const gapsOf = (state) => state.gaps.map(({ from, to, text }) => `${from} -> ${to} ${text}`)

describe('the name of a service', () => {
  it('is what a setting or a function says besides that it is an address', () => {
    expect(['BLENDS_API_URL', 'blendsBaseUrl', 'getTaxBaseUrl', 'NEXT_PUBLIC_PAY_URL', 'baseUrl', 'API_URL', 'AUTH_URL'].map(serviceIn)).toEqual(['blends', 'blends', 'tax', 'pay', '', '', 'auth'])
  })
  it('stands at the start of an address', () => {
    expect(['${process.env.PAY_URL}/x', '${process.env.PAY_URL?.replace(/\\/$/, "")}/x', '${getPayUrl()}/x', '$payUrl/x', '/x', 'https://pay.test/x'].map(baseOfCall)).toEqual(['PAY_URL', 'PAY_URL', 'getPayUrl', 'payUrl', '', ''])
  })
  it('is found in what a repository is called', () => {
    expect([isOf('tea-tools-pay', 'pay'), isOf('tea-pay-api', 'pay'), isOf('tea-payments', 'pay'), isOf('', 'pay')]).toEqual([true, true, false, false])
  })
  it('shows among what a single project talks to', () => {
    const state = readProject(shop(['fetch(`${payUrl}/api/payments`)', "fetch('https://api.stripe.com/v1/charges')"]))
    expect([...state.wires.systems.values()].map(({ title }) => title).sort()).toEqual(['Pay', 'Stripe'])
  })
})

describe('several repositories', () => {
  it('are folders of one project, each with what it says of itself', () => {
    const state = join({ shop: shop([]), pay: PAY })
    expect([...state.files.keys()].sort()).toEqual(['pay/src/server.js', 'shop/src/calls.js'])
    expect([...state.manifests.keys()].sort()).toEqual(['pay/package.json', 'shop/package.json'])
    expect(state.files.get('pay/src/server.js').path).toBe('pay/src/server.js')
  })
  it('are joined where one calls what the other answers', () => {
    const state = join({ shop: shop(["fetch(`${payUrl}/api/payments`, { method: 'POST' })", 'fetch(`${stockUrl}/api/items/${id}`)']), pay: PAY, stock: STOCK })
    expect(callsOf(state)).toEqual(['shop/src/calls.js -> pay/src/server.js POST /api/payments', 'shop/src/calls.js -> stock/src/server.js GET /api/items/:id'])
    expect(state.gaps).toEqual([])
    // What was a service of the shop alone is one of these repositories now.
    expect([...state.wires.systems.keys()].filter((id) => id.startsWith('service '))).toEqual([])
  })
  it('say which call the other has no answer to', () => {
    const state = join({ shop: shop(["fetch(`${payUrl}/api/refunds/${id}`, { method: 'POST' })"]), pay: PAY })
    expect(gapsOf(state)).toEqual(['shop/src/calls.js -> pay POST ${payUrl}/api/refunds/${id}'])
  })
  it('go by whose address it is, not by who has one like it', () => {
    // Both answer /health: the name says which is meant.
    const state = join({ shop: shop(['fetch(`${stockUrl}/health`)']), pay: PAY, stock: STOCK })
    expect(callsOf(state)).toEqual(['shop/src/calls.js -> stock/src/server.js GET /health'])
  })
  it('leave alone a call to a host of its own, and an address whose end is put together', () => {
    const state = join({ shop: shop(["fetch('https://www.googleapis.com/api/payments')", 'fetch(`${payUrl}/api/refunds${id}`)']), pay: PAY })
    expect(callsOf(state).filter((one) => one.includes('src/server.js'))).toEqual([])
    expect(state.gaps).toEqual([])
  })
  it('take the word of people for what a service is', () => {
    const files = shop(['fetch(`${ledgerUrl}/api/payments/${id}`)', 'fetch(`${ledgerUrl}/api/books`)'])
    expect(gapsOf(join({ shop: files, pay: PAY }, { names: { ledger: 'pay' } }))).toEqual(['shop/src/calls.js -> pay GET ${ledgerUrl}/api/books'])
    // An empty word says that it is none of them.
    const none = join({ shop: files, pay: PAY }, { names: { ledger: '' } })
    expect([callsOf(none), none.gaps]).toEqual([[], []])
  })
  it('are joined by a package that one makes', () => {
    const state = join({ shop: shop([], { 'src/page.js': "import { Button } from '@tea/kit'\nimport x from 'left-pad'\nexport const a = Button\n" }), kit: { 'package.json': JSON.stringify({ name: 'root' }), 'button/package.json': JSON.stringify({ name: '@tea/kit', main: 'dist/index.js' }), 'button/src/index.ts': 'export const Button = 1\n' } })
    expect(state.links.map(({ from, to }) => `${from} -> ${to}`)).toEqual(['shop/src/page.js -> kit/button/src/index.ts'])
    expect([...state.outside.keys()]).toEqual(['npm:left-pad', 'npm:express'].filter((id) => state.outside.has(id)))
    expect(state.outside.has('npm:@tea/kit')).toBe(false)
  })
})

describe('what a system tells', () => {
  const book = tidy({})
  const atlasOf = (after, before = null) => new Atlas({ after, before, moved: new Map(), sizes: new Map(), book, name: 'Tea' })
  const bad = shop(["fetch(`${payUrl}/api/refunds/${id}`, { method: 'POST' })"])
  it('has the call without an answer among the findings, first', () => {
    const atlas = atlasOf(join({ shop: bad, pay: PAY }))
    const [first] = findingsOf(atlas)
    expect([first.kind, first.level, first.id, first.at.map(({ path, line }) => `${path}:${line}`)]).toEqual(['gap', 'high', 'gap shop pay', ['shop/src/calls.js:4']])
    expect(wordsOf(atlas, first.say)).toBe('shop asks pay for 1 address that nothing there answers: POST /api/refunds/{…}')
  })
  it('says in a comparison that a change brings one, or mends it', () => {
    const [good, wrong] = [join({ shop: shop([]), pay: PAY }), join({ shop: bad, pay: PAY })]
    const brings = atlasOf(wrong, good)
    const [first] = changesOf(brings)
    expect([first.kind, first.was, first.tone]).toEqual(['gap', 'new', 'bad'])
    expect(headline(brings)).toContain('1 call without an answer')
    const mends = changesOf(atlasOf(good, wrong)).find(({ kind }) => kind === 'gap')
    expect([mends.was, mends.tone]).toEqual(['gone', 'good'])
    // It is said whether the call went, or has its answer.
    const answered = join({ shop: bad, pay: { ...PAY, 'src/refunds.js': express(['post', '/api/refunds/:id']) } })
    const said = (after) => { const atlas = atlasOf(after, wrong); return [wordsOf(atlas, changesOf(atlas).find(({ kind }) => kind === 'gap').say), headline(atlas)] }
    expect(said(good)[0]).toBe('shop no longer asks pay for what nothing answers: POST /api/refunds/{…}')
    expect(said(answered)[0]).toBe('pay answers now what shop asks it for: POST /api/refunds/{…}')
    expect(said(answered)[1]).toContain('1 call has its answer')
    expect(changesOf(atlasOf(wrong, wrong)).filter(({ kind }) => kind === 'gap')).toEqual([])
  })
  it('leaves what is wrong within one repository to its own map', () => {
    const circle = { 'package.json': pack('tea-shop'), 'a/one.js': "import '../b/two.js'\n", 'b/two.js': "import '../a/one.js'\n", 'c/lone.js': 'export const c = 1\n' }
    const alone = atlasOf(readProject(circle))
    expect(findingsOf(alone).map(({ kind }) => kind)).toContain('cycle')
    expect(findingsOf(atlasOf(join({ shop: circle, pay: PAY })))).toEqual([])
  })
  it('finds a package that is asked for in versions far apart', () => {
    const uses = (version) => ({ 'package.json': JSON.stringify({ name: 'x', dependencies: { '@tea/kit': version } }), 'src/a.js': "import '@tea/kit'\n" })
    const atlas = atlasOf(join({ a: uses('^1.2.0'), b: uses('^2.0.0'), c: uses('2.4.1'), kit: { 'package.json': JSON.stringify({ name: '@tea/kit', main: 'index.js' }), 'index.js': 'export const a = 1\n' } }))
    expect(findingsOf(atlas).filter(({ kind }) => kind === 'apart').map(({ say }) => wordsOf(atlas, say))).toEqual(['@tea/kit is asked for in 2 large versions: 2 by b and c, 1 by a'])
  })
})
