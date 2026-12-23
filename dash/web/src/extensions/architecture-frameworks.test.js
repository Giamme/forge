import { describe, expect, it } from 'vitest'
import { Felt, startsOf } from '../../../internal/extensions/builtin/architecture/map/felt.js'
import { doorsOf, Found, titleOfDoor } from '../../../internal/extensions/builtin/architecture/map/found.js'
import { pairsOf } from '../../../internal/extensions/builtin/architecture/map/things.js'
import { insideOf, whatIs } from '../../../internal/extensions/builtin/architecture/read/inside.js'
import { codeIn } from '../../../internal/extensions/builtin/architecture/read/markup.js'
import { deskOf, linksIn, readProject } from './read-project.js'

const desk = await deskOf()

// waysOf tells the walkthroughs of a project, {'Page /checkout': 'Checkout.vue > PayButton.vue'}, each step by its name
// and with what it reads and writes.
async function waysOf(files) {
  const atlas = desk.atlas({ after: readProject(files), name: 'shop' })
  const found = new Found(desk.deep(atlas.after))
  const told = ({ name, data }) => [name, ...(data ?? []).map((one) => (one.table ? `${one.verbs.join('+')} ${one.table}` : `asks ${one.system}`))].join(' ')
  const out = {}
  for (const door of doorsOf(atlas)) out[titleOfDoor(atlas, door)] = (await found.way(atlas, door)).steps.map(told).join(' > ')
  return out
}
// feltIn says in which pages and addresses one changed file is felt, and the way there.
async function feltIn(files, path, from, to) {
  const [before, after] = [readProject(files), readProject({ ...files, [path]: files[path].replace(from, to) }, { commit: 'c2' })]
  const atlas = desk.atlas({ before, after, moved: new Map(), sizes: new Map(), name: 'shop' })
  await desk.look(atlas, [...atlas.files.keys()].filter((one) => atlas.get(one)?.was))
  const felt = await new Felt(atlas, desk.deep(after), startsOf(atlas, (one) => pairsOf(desk.sides(atlas, one), true))).work(atlas)
  const out = {}
  for (const { id, door } of felt.doors) out[titleOfDoor(atlas, door)] = (await felt.flow(atlas, id)).steps.map(({ name }) => name).join(' > ')
  return out
}
// usesIn are what the things of a file use, as one reads them: {'pay': ['stores/orders.ts#useOrders.place']}.
async function usesIn(files, path) {
  const one = await desk.deep(readProject(files)).one(path)
  const told = ({ own, path: at, of, name }) => (at ? `${at}#${[of, name].filter(Boolean).join('.')}` : own === undefined ? [] : one.things[own].id)
  return Object.fromEntries(one.things.map(({ id }, i) => [id, one.uses[i].flatMap(told)]))
}

const DB = `import { Pool } from 'pg'
const pool = new Pool()
export const cart = (id: string) => pool.query('SELECT sum FROM carts WHERE id = $1', [id])
export const save = (form: FormData) => pool.query('INSERT INTO orders (sum) VALUES ($1)', [form.get('sum')])
`

describe('components of Vue', () => {
  const VUE = {
    'package.json': '{"name":"shop","dependencies":{"nuxt":"3","vue":"3"}}',
    'pages/checkout.vue': `<script>
import PayButton from '../components/PayButton.vue'
import { total } from '../lib/sum'

export default {
  components: { PayButton },
  data() {
    return { lines: [] }
  },
  computed: {
    sum() {
      return total(this.lines)
    },
  },
  methods: {
    async paid() {
      await fetch('/api/orders', { method: 'POST' })
    },
  },
}
</script>

<template>
  <PayButton :sum="sum" @paid="paid" />
</template>
`,
    'components/PayButton.vue': `<script setup lang="ts">
import { money } from '../lib/sum'
const emit = defineEmits(['paid'])
const word = 'Pay'
function pay() {
  emit('paid')
}
</script>

<template>
  <button @click="pay">{{ word }} {{ money(sum) }}</button>
</template>
`,
    'lib/sum.ts': 'export const total = (lines: number[]) => lines.reduce((sum, one) => sum + one, 0)\n\nexport const money = (sum: number) => `${sum} EUR`\n',
    'server/api/orders.post.ts': 'export default defineEventHandler(async (event) => {\n  return { ok: true }\n})\n',
  }

  it('lead on from what they show: other components, and their own functions', async () => {
    expect(await waysOf(VUE)).toEqual({
      'Page /checkout': 'checkout.vue > PayButton.vue > checkout.sum > checkout.paid > orders.post',
      'POST /api/orders': 'orders.post',
    })
    expect((await usesIn(VUE, 'components/PayButton.vue'))['What it shows']).toEqual(['pay', 'word', 'lib/sum.ts#money'])
  })

  it('pass on a change of what they use to the page that shows them', async () => {
    const pay = 'checkout.vue > PayButton.vue > pay'
    expect(await feltIn(VUE, 'components/PayButton.vue', "emit('paid')", "emit('paid', 1)")).toEqual({ 'Page /checkout': pay })
    expect(await feltIn(VUE, 'components/PayButton.vue', '<button', '<button class="large"')).toEqual({ 'Page /checkout': 'checkout.vue > PayButton.vue' })
    expect(await feltIn(VUE, 'lib/sum.ts', 'EUR', 'USD')).toEqual({ 'Page /checkout': 'checkout.vue > PayButton.vue > money' })
    expect(await feltIn(VUE, 'lib/sum.ts', '// ', '')).toEqual({})
  })

  it('keep what they give, whatever else in the project gives something without a name', async () => {
    // The first file with something it gives without a name was taken for the component before.
    const files = { ...VUE, 'components/index.ts': "export { default as PayButton } from './PayButton.vue'\n", 'lib/first.ts': "import type { Money } from './sum'\nexport default { currency: 'EUR' }\n" }
    files['pages/checkout.vue'] = VUE['pages/checkout.vue'].replace("import PayButton from '../components/PayButton.vue'", "import { PayButton } from '../components'")
    expect((await waysOf(files))['Page /checkout']).toBe('checkout.vue > PayButton.vue > checkout.sum > checkout.paid > orders.post')
  })
})

describe('what Nuxt brings to a file without an import', () => {
  const NUXT = {
    'package.json': '{"name":"news","devDependencies":{"nuxt":"^4"}}',
    'app/pages/@[account]/index.vue': `<script setup lang="ts">
const { posts } = useTimeline()
const shown = ref(10)
function follow() {
  followAccount(shown.value)
}
</script>

<template>
  <StatusCard v-for="post in posts" :key="post.id" :post="post" />
  <nav-side-bar @follow="follow" />
  <CommonModal />
</template>
`,
    'app/components/status/StatusCard.vue': '<template>\n  <article><StatusAvatar /></article>\n</template>\n',
    'app/components/status/Avatar.vue': '<template>\n  <img alt="">\n</template>\n',
    'app/components/nav/side/Bar.client.vue': '<template>\n  <nav />\n</template>\n',
    'app/components/common/modal/index.vue': '<template>\n  <dialog />\n</template>\n',
    'app/composables/timeline.ts': 'export function useTimeline() {\n  const posts = shallowRef([])\n  return { posts, first: firstOf(posts.value) }\n}\n',
    'app/utils/list.ts': 'export const firstOf = (list) => list[0]\n',
    'app/composables/account.ts': 'export const followAccount = (id: number) => $fetch(`/api/follow/${id}`)\n',
    'server/api/follow/[id].ts': 'export default defineEventHandler((event) => follow(event))\n',
    'app/plugins/own.ts': "const followAccount = () => {}\nexport default defineNuxtPlugin(() => {\n  followAccount()\n})\n",
  }
  const page = 'app/pages/@[account]/index.vue'

  it('is found by the names of paths, tags with hyphens too, and by the names a file gives', () => {
    expect(linksIn(readProject(NUXT))).toEqual([
      'app/components/status/StatusCard.vue -> app/components/status/Avatar.vue',
      'app/composables/timeline.ts -> app/utils/list.ts',
      `${page} -> app/components/common/modal/index.vue`,
      `${page} -> app/components/nav/side/Bar.client.vue`,
      `${page} -> app/components/status/StatusCard.vue`,
      `${page} -> app/composables/account.ts`,
      `${page} -> app/composables/timeline.ts`,
    ])
  })

  it('leads through a page whose address has a letter before what is filled in', async () => {
    const ways = await waysOf(NUXT)
    expect(Object.keys(ways)).toEqual(['Page /@:account', '/api/follow/:id'])
    // Names that say little go with their folder.
    expect(ways['Page /@:account']).toBe('@[account]/index.vue > useTimeline > follow > followAccount > follow/[id]')
  })

  it('is only looked for where Nuxt, or a plugin that does the same, is there', () => {
    const plain = { ...NUXT, 'package.json': '{"name":"news","dependencies":{"vue":"3"}}' }
    expect(linksIn(readProject(plain))).toEqual([])
    const plugged = { ...NUXT, 'package.json': '{"name":"news","devDependencies":{"unplugin-vue-components":"1"}}' }
    expect(linksIn(readProject(plugged))).toHaveLength(7)
  })
})

describe('stores of Pinia, and hooks', () => {
  const PINIA = {
    'package.json': '{"name":"shop","dependencies":{"vue":"3","pinia":"2","vue-router":"4"}}',
    'src/router.ts': `import { createRouter } from 'vue-router'
import Checkout from './pages/Checkout.vue'

export const router = createRouter({
  routes: [
    { path: '/checkout', component: Checkout },
    { path: '/cart', component: () => import('./pages/Cart.vue') },
  ],
})
`,
    'src/pages/Checkout.vue': `<script setup lang="ts">
import { useCart } from '../stores/cart'
import { useOrders } from '../stores/orders'
const cart = useCart()
const orders = useOrders()
const first = useCart().lines
async function pay() {
  await orders.place(cart.lines)
  first.splice(0)
}
</script>

<template>
  <button @click="pay">{{ cart.sum }}</button>
</template>
`,
    'src/pages/Cart.vue': `<script setup lang="ts">
import { useCart } from '../stores/cart'
const { clear: empty } = useCart()
</script>

<template>
  <a @click="empty()">Clear</a>
</template>
`,
    'src/stores/cart.ts': `import { defineStore } from 'pinia'
import { drop } from '../api'

export const useCart = defineStore('cart', {
  state: () => ({ lines: [] }),
  getters: {
    sum: (state) => state.lines.length,
  },
  actions: {
    async clear() {
      this.lines = []
      await drop()
    },
  },
})
`,
    'src/stores/orders.ts': `import { defineStore } from 'pinia'
import { send } from '../api'

export const useOrders = defineStore('orders', () => {
  const last = ref(null)
  async function place(lines) {
    last.value = await send(lines)
  }
  return { last, place }
})
`,
    'src/api.ts': `export const send = (lines) => fetch('https://shop.example.com/orders', { method: 'POST', body: JSON.stringify(lines) })
export const drop = () => fetch('https://shop.example.com/cart', { method: 'DELETE' })
`,
  }

  it('are opened up: their functions have names of their own', async () => {
    const { things } = insideOf('cart.ts', PINIA['src/stores/cart.ts'])
    expect(things.map(({ id }) => id)).toEqual(['state', 'sum', 'clear'])
    expect(insideOf('orders.ts', PINIA['src/stores/orders.ts']).things.map(({ id, kind }) => `${id} ${kind}`)).toEqual(['useOrders function'])
  })

  it('lead to what a page asks of them, by the name it has for the store or for what it takes out', async () => {
    const pay = (await usesIn(PINIA, 'src/pages/Checkout.vue')).pay
    expect(pay).toEqual(expect.arrayContaining(['src/stores/orders.ts#useOrders.place']))
    // What is only read of it, and what another value of it is asked for, is no function of the store.
    expect(pay.filter((one) => one.startsWith('src/stores/cart.ts'))).toEqual([])
    expect((await usesIn(PINIA, 'src/pages/Cart.vue'))['What it shows']).toEqual(['src/stores/cart.ts#useCart.clear'])
  })

  it('and each page of a list of them has a way of its own', async () => {
    const ways = await waysOf(PINIA)
    expect(ways['Page /cart']).toBe('/cart > Cart.vue > useCart.clear > drop asks shop.example.com')
    expect(ways['Page /checkout']).toMatch(/^\/checkout > Checkout\.vue > .*useOrders.* > send asks shop\.example\.com/)
  })
})

describe('components of Svelte', () => {
  const KIT = {
    'package.json': '{"name":"shop","dependencies":{"@sveltejs/kit":"2","svelte":"5","pg":"8"}}',
    'svelte.config.js': "const config = { kit: { adapter: adapter(), alias: { $db: 'src/server/db.ts', '$parts/*': './src/parts/*' } } }\nexport default config\n",
    'src/routes/+layout.svelte': "<script lang=\"ts\">\n  import Header from '$parts/Header.svelte'\n  const { children } = $props()\n</script>\n\n<Header />\n{@render children()}\n",
    'src/routes/checkout/+page.svelte': `<script lang="ts">
  import PayButton from '$parts/PayButton.svelte'
  const { data } = $props()
</script>

{#if data.sum}
  <PayButton sum={data.sum} />
{/if}
`,
    'src/routes/checkout/+page.server.ts': `import { cart, save } from '$db'

export const load = (async ({ cookies }) => ({ sum: await cart(cookies.get('id')) })) satisfies PageServerLoad

export const actions = {
  default: async ({ request }) => {
    await save(await request.formData())
  },
}
`,
    'src/routes/orders/+layout.svelte': "<script lang=\"ts\">\n  import List from '$parts/List.svelte'\n</script>\n\n<List />\n",
    'src/routes/orders/+page.svelte': '',
    'src/routes/pay/+server.ts': "import { save } from '$db'\nexport async function POST({ request }) {\n  await save(await request.formData())\n  return new Response()\n}\n",
    'src/server/db.ts': DB,
    'src/parts/Header.svelte': "<script lang=\"ts\">\n  import { money } from './money'\n</script>\n\n<header>{money(3)}</header>\n",
    'src/parts/List.svelte': '<ul><li>Orders</li></ul>\n',
    'src/parts/PayButton.svelte': `<script lang="ts">
  import { money } from './money'
  const { sum } = $props()
  function pay() {
    fetch('/pay', { method: 'POST' })
  }
</script>

<button onclick={pay}>{money(sum)}</button>
`,
    'src/parts/money.ts': 'export const money = (sum: number) => `${sum} EUR`\n',
  }

  it('lead on with what is loaded for them, what their forms do, and the requests they make', async () => {
    const ways = await waysOf(KIT)
    expect(ways['Page /checkout']).toBe('checkout/+page.svelte > load > cart READ carts > actions.default > save WRITE orders > PayButton.svelte > pay > POST')
    expect(ways['POST /pay']).toBe('POST > save WRITE orders')
  })

  it('show what stands around them, where a page of its own shows nothing', async () => {
    expect((await waysOf(KIT))['Page /orders']).toBe('orders/+layout.svelte > List.svelte')
  })

  it('feel a change also through the layout over them and through what is loaded', async () => {
    expect(Object.keys(await feltIn(KIT, 'src/parts/Header.svelte', 'header>', 'nav>'))).toEqual(['Page /checkout', 'Page /orders'])
    expect(await feltIn(KIT, 'src/server/db.ts', 'SELECT sum', 'SELECT sum, id')).toEqual({ 'Page /checkout': 'load > cart' })
    expect(await feltIn(KIT, 'src/parts/PayButton.svelte', "'/pay'", "'/pay?now'")).toEqual({ 'Page /checkout': 'checkout/+page.svelte > PayButton.svelte > pay' })
  })
})

describe('other pages', () => {
  it('of Astro lead on from what they show', async () => {
    const files = {
      'package.json': '{"name":"shop","dependencies":{"astro":"5"}}',
      'src/pages/index.astro': `---
import Card from '../components/Card.astro'
import { all } from '../lib/posts'
const posts = await all()
---
<ul>
  {posts.map((post) => <Card title={post.title} />)}
</ul>
`,
      'src/components/Card.astro': "---\nimport { short } from '../lib/posts'\nconst { title } = Astro.props\n---\n<li>{short(title)}</li>\n",
      'src/lib/posts.ts': "export const all = async () => (await fetch('https://cms.example.com/posts')).json()\n\nexport const short = (title: string) => title.slice(0, 20)\n",
    }
    expect(await waysOf(files)).toEqual({ 'Page /': 'pages/index.astro > all asks cms.example.com > Card.astro' })
    expect(await feltIn(files, 'src/lib/posts.ts', '20', '30')).toEqual({ 'Page /': 'pages/index.astro > Card.astro > short' })
  })

  it('of Remix begin with what is loaded and what is sent', async () => {
    const files = {
      'package.json': '{"name":"shop","dependencies":{"@remix-run/react":"2","@remix-run/node":"2","pg":"8"}}',
      'app/routes/checkout.tsx': `import { useLoaderData } from '@remix-run/react'
import { cart, save } from '../db.server'
import { PayButton } from '../ui/pay'

export async function loader({ request }) {
  return { sum: await cart(request) }
}

export async function action({ request }) {
  return save(await request.formData())
}

export default function Checkout() {
  const { sum } = useLoaderData()
  return <PayButton sum={sum} />
}
`,
      'app/db.server.ts': DB,
      'app/ui/pay.tsx': 'export function PayButton({ sum }) {\n  return <button>{sum}</button>\n}\n',
    }
    expect(await waysOf(files)).toEqual({ 'Page /checkout': 'Checkout > loader > cart READ carts > action > save WRITE orders' })
    expect(await feltIn(files, 'app/db.server.ts', 'SELECT sum', 'SELECT sum, id')).toEqual({ 'Page /checkout': 'loader > cart' })
  })

  it('of Next.js feel a change in the layout around them', async () => {
    const files = {
      'package.json': '{"name":"shop","dependencies":{"next":"15","react":"19"}}',
      'app/layout.tsx': "import { Header } from '../ui/header'\n\nexport default function Layout({ children }) {\n  return <body><Header />{children}</body>\n}\n",
      'app/checkout/page.tsx': 'export default function Page() {\n  return <p>Pay</p>\n}\n',
      'app/about/page.tsx': 'export default function Page() {\n  return <p>About</p>\n}\n',
      'ui/header.tsx': 'export function Header() {\n  return <header>Shop</header>\n}\n',
    }
    expect(await feltIn(files, 'ui/header.tsx', 'Shop', 'The shop')).toEqual({ 'Page /about': 'Layout > Header', 'Page /checkout': 'Layout > Header' })
  })
})

describe('the code in what a component shows', () => {
  const words = (language, text) => {
    const code = codeIn(language, text)
    expect(code.split('\n').map((line) => line.length)).toEqual(text.split('\n').map((line) => line.length))
    return code.trim().split(/\s+/).join(' ')
  }

  it('stands in its place, and what is only text is blank', () => {
    expect(words('vue', '<template>\n  <p title="save it" :class="wide(one)">Save it now {{ short(name) }}</p>\n</template>\n')).toMatch(/wide\(one\).*short\(name\)/)
    expect(words('vue', '<template>\n  <p title="save it">Save it now</p>\n</template>\n')).not.toMatch(/save|Save/)
    expect(words('svelte', '<p>Save {name}</p>\n{#each all(rows) as row}\n  <Row {row} />\n{/each}\n')).toMatch(/name.*all\(rows\).*<Row/)
  })
})

describe('what stands after a name', () => {
  it('is a function too in brackets, with a page of arguments, or handed to what makes a store', () => {
    expect(whatIs('(async () => {\n  await load()\n}) satisfies PageLoad\n')).toBe('function')
    expect(whatIs("defineStore('cart', () => {\n  return {}\n})")).toBe('function')
    expect(whatIs("defineStore('cart', { actions: {} })")).toBe('object')
    const long = `({ one }: {\n${'  one: string;\n'.repeat(200)}}) => {\n  return one\n}\n`
    expect(whatIs(long.slice(0, 1200), long)).toBe('function')
  })

  it('and none where it is called at once, or where the brackets hold a type or part of a sum', () => {
    expect(whatIs('(() => {\n  return 3\n})()\n')).toBe('value')
    expect(whatIs('(() => void) | null = null\n\n')).toBe('value')
    expect(whatIs('(a + b) * 3\n')).toBe('value')
    expect(whatIs('(one)[0]\n')).toBe('value')
  })
})
