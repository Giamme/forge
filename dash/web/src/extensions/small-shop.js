// A small shop in a git repository of its own, for the tests that ask what its functions do: an order comes in, is put
// together, paid at Stripe and written to PostgreSQL; and a service of albums has a test of its own.
import { tinyRepo } from './git-bridge.js'

const CHARGE = `export async function charge(card, sum) {
  return fetch('https://api.stripe.com/v1/charges', { method: 'POST', body: JSON.stringify({ card, sum }) })
}
`
const SHOP = {
  'package.json': '{ "name": "shop", "dependencies": { "express": "5", "pg": "8" } }',
  'api/routes/orders.js': `import { Router } from 'express'
import { place } from '../orders/place.js'

export const orders = Router()
orders.post('/orders', async (req, res) => {
  res.json(await place(req.body))
})
orders.get('/orders', (req, res) => res.json([]))
`,
  'api/orders/place.js': `import { db } from '../db/pool.js'
import { charge } from '../pay/charge.js'

// Puts an order together and has it paid.
export async function place(cart) {
  const sum = total(cart.lines)
  await charge(cart.card, sum)
  return db.query('INSERT INTO orders (sum) VALUES ($1)', [sum])
}

export const total = (lines) => lines.reduce((sum, one) => sum + one.price, 0)
`,
  'api/pay/charge.js': CHARGE,
  'api/db/pool.js': "import pg from 'pg'\n\nexport const db = new pg.Pool()\n",
  'api/albums/service.ts': `export class AlbumService {
  create(name: string) {
    return this.check(name)
  }

  check(name: string) {
    return name.trim()
  }
}
`,
  'api/albums/service.test.ts': `import { AlbumService } from './service'

describe('albums', () => {
  let sut: AlbumService
  beforeEach(() => {
    sut = new AlbumService()
  })
  it('makes one', () => {
    expect(sut.create(' a ')).toBe('a')
  })
})
`,
}
const MAIL = "import { total } from '../orders/place.js'\n\nexport const send = (cart) => console.log(total(cart.lines))\n"

// smallShop commits it in three steps: { repo, commits }.
export function smallShop() {
  const repo = tinyRepo()
  const commits = [
    repo.commit(SHOP, 'First'),
    repo.commit({ 'api/pay/charge.js': CHARGE.replace('return fetch', "if (!card) throw new Error('No card')\n  return fetch") }, 'Ask for a card'),
    repo.commit({ 'api/mail/send.js': MAIL }, 'Send mails'),
  ]
  return { repo, commits }
}
