// What Architecture reads in one file: the imports of each language, what it offers others beyond them, and which
// files are tests, or made by a program.
import { describe, expect, it } from 'vitest'
import { bare, linesOf } from '../../../internal/extensions/builtin/architecture/read/bare.js'
import { paths } from '../../../internal/extensions/builtin/architecture/read/lang/rust.js'
import { factsOf, isTest, isTheirs, languageOf, LANGUAGES } from '../../../internal/extensions/builtin/architecture/read/languages.js'

const usesOf = (path, text) => factsOf(path, text).uses.map(([, spec, kind = '']) => (kind ? `${spec} (${kind})` : spec))
const offersOf = (path, text) => factsOf(path, text).offers.map(([, kind, words]) => `${kind}: ${words}`)

describe('the bare text', () => {
  it('loses its comments and keeps every place', () => {
    const text = `import a from 'a' // import b from 'b'\n/* import c\nfrom 'c' */ import d from "d//x"\n`
    const clean = bare(text, 'slashes')
    expect(clean).toHaveLength(text.length)
    expect(clean.split('\n')).toHaveLength(4)
    expect(clean).not.toMatch(/'b'|'c'/)
    expect(clean.indexOf('import d')).toBe(text.indexOf('import d'))
    expect(clean).toContain('"d//x"')
  })
  it('loses strings of several lines, but not those of a shell', () => {
    expect(bare('a = """\nimport no\n"""\nimport yes', 'hash')).not.toContain('no')
    expect(bare('sh -c "\nsource lib.sh\n"', 'shell')).toContain('source lib.sh')
  })
  it('knows the line of a place', () => {
    const lines = linesOf('one\ntwo\n\nfour')
    expect([0, 3, 4, 8, 9, 12].map((place) => lines.at(place))).toEqual([1, 1, 2, 3, 4, 4])
    expect([lines.count, linesOf('').count, linesOf('a\n').count]).toEqual([4, 0, 1])
  })
})

describe('imports', () => {
  it.each([
    ['a.ts', `import type { A } from './types'\nimport { type B, type C } from './b'\nimport x, { y as z } from '../x'\nexport * from './all'\nimport './side.css'\nconst lazy = () => import('./page')\nconst old = require('fs')\n// import no from './no'`, ['./types (type)', './b (type)', '../x', './all', './side.css', './page (late)', 'fs']],
    ['App.vue', `<script setup lang="ts">\nimport Card from './Card.vue'\n</script>\n<style>@import "x.css"</style>`, ['./Card.vue']],
    ['index.html', `<link rel="stylesheet" href="app.css"><script type="module" src="/src/main.ts"></script><!-- <script src="no.js"></script> -->`, ['/src/main.ts', 'app.css']],
    ['a.py', `import os, json as j\nfrom . import views\nfrom ..models import (User,\n  Order as O)\nfrom typing import TYPE_CHECKING\nif TYPE_CHECKING:\n    from .big import Big\n"""\nimport no\n"""`, ['os', 'json', '.', '..models', 'typing', '.big (type)']],
    ['main.go', `package main\n\nimport (\n\t"fmt"\n\tstore "example.com/shop/internal/db"\n\t// "no"\n)\n\nfunc main() { fmt.Println(store.Open()) }`, ['fmt', 'example.com/shop/internal/db']],
    ['lib.rs', `use crate::{db::{self, Pool}, http};\nuse serde::Serialize as S;\nfn f() { super::util::go() }`, ['crate::db', 'crate::db::Pool', 'crate::http', 'serde::Serialize', 'super::util::go']],
    ['A.java', `package com.shop.web;\nimport static com.shop.Util.max;\nimport com.shop.orders.*;\nimport com.shop.Cart;`, ['com.shop.Util', 'com.shop.orders.*', 'com.shop.Cart']],
    ['A.kt', `package shop\nimport shop.orders.Order as O`, ['shop.orders.Order']],
    ['A.scala', `import shop.{Cart, Order => O}`, ['shop.Cart', 'shop.Order']],
    ['A.cs', `using System;\nusing Shop.Orders;\nusing static Shop.Util.Math;\nnamespace Shop.Web { }`, ['System', 'Shop.Orders', 'Shop.Util']],
    ['All.cs', `\uFEFFglobal using Shop.Core;`, ['Shop.Core (global)']],
    ['b.rs', `use crate::db;\nmod inner {\n    use super::Top;\n    use super::super::near;\n    use super::side::X;\n}\n#[cfg(test)]\nmod tests {\n    use super::*;\n    use crate::fake;\n}\nuse crate::last;`, ['crate::db', 'super::near', 'self::side::X', 'crate::last']],
    ['a.php', `<?php\nnamespace App;\nuse App\\Models\\{User, Order as O};\nuse Stripe\\Charge;\nrequire_once __DIR__ . '/boot.php';\n#[Attr]\n# use No\\Thing;`, ['App\\Models\\User', 'App\\Models\\Order', 'Stripe\\Charge', './boot.php']],
    ['a.rb', `require 'json'\nrequire_relative '../lib/cart'\nclass Order\n  Billing::Invoice.new\nend`, ['json', './../lib/cart', 'Order Billing::Invoice (const)']],
    ['a.ex', `defmodule Shop.Cart do\n  alias Shop.{Order, Item}\n  import Ecto.Query\nend`, ['Shop.Order', 'Shop.Item', 'Ecto.Query']],
    ['a.cpp', `#include "cart.h"\n#  include <vector>\n// #include "no.h"`, ['cart.h', 'vector']],
    ['a.swift', `import Core\n@testable import struct Shop.Cart`, ['Core', 'Shop']],
    ['a.dart', `import 'package:shop/cart.dart';\npart 'cart.g.dart';`, ['package:shop/cart.dart', 'cart.g.dart']],
    ['a.lua', `local c = require("shop.cart") -- require("no")`, ['shop.cart']],
    ['a.zig', `const s = @import("std");`, ['std']],
    ['A.hs', `module Shop.Cart where\nimport qualified Data.Map as M\nimport Shop.Order (Order)`, ['Data.Map', 'Shop.Order']],
    ['a.pl', `use strict;\nuse Shop::Cart;`, ['Shop::Cart']],
    ['a.scss', `@use 'tokens';\n@import url("base.css");`, ['tokens', 'base.css']],
    ['a.proto', `import "shop/order.proto";`, ['shop/order.proto']],
    ['a.tf', `module "net" {\n  source = "./net"\n}\nmodule "far" { \n source = "terraform-aws-modules/vpc/aws"\n}`, ['./net']],
    ['a.graphql', `# import Order from "order.graphql"`, ['order.graphql']],
    ['run.sh', `#!/bin/bash\nsource "$HERE/lib.sh"\npython3 tools/build_all.py # old.sh`, ['$HERE/lib.sh', '$HERE/lib.sh (name)', 'tools/build_all.py (name)']],
  ])('of %s', (path, text, uses) => {
    expect(usesOf(path, text)).toEqual(uses)
  })
  it('says on which line, with the names that are taken', () => {
    expect(factsOf('a.ts', `\n\nimport x, { y as z, type T } from './x'`).uses).toEqual([[3, './x', '', ['default', 'y', 'T']]])
    expect(factsOf('a.go', `package a\nimport "example.com/shop/db"\nvar x = db.Open(db.Fast)`).uses).toEqual([[2, 'example.com/shop/db', '', ['Open', 'Fast']]])
  })
  it('tells one statement from the next where no semicolon does', () => {
    expect(factsOf('a.ts', `import './a.css'\nimport { b } from './b'\nexport { c }\nexport * from './d'`).uses).toEqual([[1, './a.css'], [2, './b', '', ['b']], [4, './d', '', ['*']]])
  })
  it('writes out what a Rust use says', () => {
    expect(paths('a::{b, c::{self, d}}')).toEqual(['a::b', 'a::c', 'a::c::d'])
  })
  it('has a reader for every language, and one for each end of a file', () => {
    const ends = Object.values(LANGUAGES).flatMap(({ ends }) => ends.split(' '))
    expect(new Set(ends).size).toBe(ends.length)
    for (const end of ends) expect(factsOf(`x.${end}`, 'x').lines).toBe(1)
    expect([languageOf('Makefile'), languageOf('.eslintrc'), languageOf('a/b.TS')]).toEqual([null, null, 'ts'])
  })
})

describe('what a file offers', () => {
  it.each([
    ['NestJS', 'a.ts', `@Controller('orders')\nexport class Orders {\n  @Get()\n  all() {}\n  @Post(':id/pay')\n  pay() {}\n  @EventPattern('order.paid')\n  paid() {}\n}\n@Controller({ path: 'cart', version: '1' })\nexport class Cart {\n  @Delete('all')\n  clear() {}\n}`, ['route: GET /orders', 'route: POST /orders/:id/pay', 'rpc: order.paid', 'take: order.paid', 'route: DELETE /cart/all']],
    ['the pages of a router', 'a.tsx', `<Route path="/orders/:id" element={<Order />} />\nconst all = [{ path: '/cart', component: Cart }, { path: '*', component: Lost }]\nexport const Route = createFileRoute('/_app/me/$id')({})`, ['page: /orders/:id', 'page: /cart', 'page: /me/$id']],
    ['procedures and commands', 'a.ts', `const orders = router({ list: publicProcedure.input(z.object({})).query(list), pay: procedure.mutation(pay) })\nprogram.command('import <file>')`, ['rpc: list', 'rpc: pay', 'command: import']],
    ['express', 'a.js', `const shop = express()\nshop.get('/orders/:id', x)\napp.post("/orders", y)`, ['route: GET /orders/:id', 'route: POST /orders']],
    ['a chain of routes', 'a.ts', `export const r = new Hono()\n  .get('/a', x)\n  .post('/b', y)\nconst router = new Hono()\nrouter.all('/c', z)`, ['route: GET /a', 'route: POST /b', 'route: ANY /c']],
    ['calls', 'a.ts', "fetch('/api/orders')\nfetch(`/api/orders/${id}`, { method: 'PUT' })\napi.delete('/api/orders/1')", ['call: GET /api/orders', 'call: PUT /api/orders/${id}', 'call: DELETE /api/orders/1']],
    ['tables and settings', 'a.ts', `export const orders = pgTable('orders', {})\nconst url = process.env.DATABASE_URL`, ['table: orders', 'setting: DATABASE_URL']],
    ['FastAPI and Flask', 'a.py', `@app.get("/items")\nasync def items(): ...\n@bp.route('/cart', methods=['GET', 'POST'])\ndef cart(): os.environ['KEY']`, ['route: GET /items', 'route: GET /cart', 'route: POST /cart', 'setting: KEY']],
    ['a router with an address of its own', 'a.py', `router = APIRouter(prefix="/items", tags=["items"])\n@router.get("/{id}")\ndef one(): ...\n@app.command()\ndef load_all(): ...`, ['route: GET /items/{id}', 'command: load-all']],
    ['Django', 'shop/urls.py', `urlpatterns = [path('orders/', views.orders)]`, ['route: ANY /orders/']],
    ['Go', 'a.go', `package a\nfunc f() { mux.HandleFunc("GET /orders/{id}", h); r.Post("/orders", h); os.Getenv("PORT") }`, ['route: GET /orders/{id}', 'route: POST /orders', 'setting: PORT']],
    ['groups of routes in Go', 'a.go', `package a\nfunc f() {\n\tv1 := r.Group("/v1")\n\tv1.GET("/orders", list)\n\tr.Route("/cart", func(r chi.Router) {\n\t\tr.Post("/pay", pay)\n\t\tr.Group("/{id}", func() {\n\t\t\tr.Delete("", drop)\n\t\t}, signedIn)\n\t})\n\tr.Get("/up", up)\n}\nvar cmd = &cobra.Command{Use: "serve [port]"}`, ['route: GET /v1/orders', 'route: POST /cart/pay', 'route: DELETE /cart/{id}', 'route: GET /up', 'command: serve']],
    ['Rust', 'a.rs', `let app = Router::new().route("/orders", get(list));\n#[post("/pay")]\nfn pay() { std::env::var("KEY") }`, ['route: GET /orders', 'route: POST /pay', 'setting: KEY']],
    ['Spring', 'A.java', `@RequestMapping("/orders")\npublic class Orders {\n  @GetMapping("/{id}")\n  Order one() {}\n}`, ['route: GET /orders/{id}']],
    [
      'ASP.NET by the names of a controller and its methods',
      'A.cs',
      `public class OrderController : Controller {\n  [HttpGet]\n  public async Task<IActionResult> Pay(int id) {}\n  [HttpPost]\n  [ValidateAntiForgeryToken]\n  public async Task<IActionResult> PayAsync(Pay pay, string button) {}\n  [Authorize]\n  public IActionResult Index() => View();\n  [NonAction]\n  public ActionResult Helper() {}\n  [HttpGet("/up")]\n  public string Up() {}\n  public int Count() => 1;\n}`,
      ['route: GET /Order/Pay', 'route: POST /Order/Pay', 'route: ANY /Order', 'route: GET /up'],
    ],
    ['ASP.NET: the first page', 'A.cs', `class HomeController(ILogger log) : Controller {\n  public ViewResult Index() => View();\n}`, ['route: ANY /']],
    ['Python: a mock is no address', 'test_a.py', `@mock.patch("shop.pay.send")\ndef test_a(send): ...\n@patch('sys.stdout')\ndef test_b(out): ...\n@app.patch('/orders')\ndef change(): ...`, ['route: PATCH /orders']],
    ['ASP.NET', 'A.cs', `[Route("api/[controller]")]\npublic class OrdersController {\n  [HttpGet("{id}")]\n  public Order One() {}\n}`, ['route: GET /api/orders/{id}']],
    ['groups of routes in ASP.NET', 'A.cs', `var api = app.MapGroup("api/orders").HasApiVersion(1.0);\napi.MapPut("/cancel", Cancel);\napp.MapGet("/up", Up);\npublic DbSet<Order> Orders { get; set; }`, ['route: PUT /api/orders/cancel', 'route: GET /up', 'table: Orders']],
    ['Ktor and Retrofit', 'A.kt', `import io.ktor.server.routing.*\nfun Route.orders() {\n  route("/orders") {\n    get("/{id}") { }\n    post { }\n  }\n}\ninterface Api {\n  @GET("orders/{id}")\n  suspend fun one(): Order\n}`, ['route: GET /orders/{id}', 'route: POST /orders', 'call: GET orders/{id}']],
    ['Laravel with a prefix', 'routes/api.php', `Route::prefix('v1')->group(function () {\n    Route::post('/pay', [X::class, 'pay']);\n    Route::apiResource('orders', OrderController::class);\n});\nRoute::get('/up', X::class);`, ['route: POST /v1/pay', 'route: GET /v1/orders', 'route: POST /v1/orders', 'route: GET /v1/orders/{id}', 'route: PUT /v1/orders/{id}', 'route: DELETE /v1/orders/{id}', 'route: GET /up']],
    ['Laravel', 'routes/web.php', `Route::get('/orders', [X::class, 'index']);`, ['route: GET /orders']],
    ['Rails', 'config/routes.rb', `get '/up', to: 'x#y'\nresources :orders`, ['route: GET /up', 'route: GET /orders', 'route: POST /orders', 'route: GET /orders/:id', 'route: PATCH /orders/:id', 'route: DELETE /orders/:id', 'route: GET /orders/new', 'route: GET /orders/:id/edit']],
    ['Rails with a namespace', 'config/routes.rb', `namespace :admin do\n  resources :users, only: [:index] do\n    post :block\n  end\nend\nget '/up', to: 'x#y'`, ['route: GET /admin/users', 'route: POST /admin/users/:user_id/block', 'route: GET /up']],
    ['who reads and writes tables', 'a.ts', "const rows = await sql`\n  SELECT o.id FROM orders o\n  JOIN lines l ON l.order_id = o.id\n`\ndb.query('insert into payments (id) values ($1)')\nprisma.cart.findMany()\nawait db.update(users).set({})\nsay('Select a file from the list')", ['data: READ orders', 'data: READ lines', 'data: WRITE payments?', 'data: READ cart?', 'data: WRITE users?']],
    ['what is sent and taken', 'a.ts', `bus.publish('order.created', x)\nnew Worker('mails', send)\nbus.on('order-paid', y)\nsocket.on('error', z)\nprocess.on('SIGTERM', stop)`, ['send: order.created', 'take: mails', 'take: order-paid']],
    ['SQL', 'a.sql', `CREATE TABLE IF NOT EXISTS public.orders (id int);`, ['table: orders']],
    ['Prisma', 'a.prisma', `model Order {\n  id Int\n}`, ['table: Order']],
    ['gRPC', 'a.proto', `service Orders {\n  rpc Get (A) returns (B);\n}`, ['rpc: Orders.Get']],
  ])('%s', (_, path, text, offers) => {
    expect(offersOf(path, text)).toEqual(offers)
  })
  it('keeps the words that may be a type of the project, where no import says it', () => {
    expect(factsOf('a.cs', `namespace Shop.Web;\npublic class Home(Cart cart) : Page {\n  void Go() { List<Order> all = cart.Total(new Order()); app.AddShop("Text"); }\n}`).words).toBe('Cart 2 Page 2 Go 3 Order 3 .Total 3 .AddShop 3')
    expect(factsOf('a.swift', `struct Home: View { let cart: Cart }`).words).toBe('View 1 Cart 1')
    expect(factsOf('a.ts', 'const Home = Cart').words).toBeUndefined()
  })
  it('defines names for others', () => {
    const names = (path, text) => factsOf(path, text).names.map(([, name]) => name)
    expect(names('a.ts', `export function a() {}\nexport default class B {}\nexport const c = 1\nconst no = 2`)).toEqual(['a', 'B', 'c'])
    expect(names('a.ts', `const a = 1, b = 2\nexport { a, b as c, type D }`)).toEqual(['a', 'c', 'D'])
    expect(names('a.cs', `class Plain {}\npublic static class Ext {\n  public static IServiceCollection AddShop(this IServiceCollection all) => all;\n}`)).toEqual(['Plain', 'Ext', 'AddShop'])
    expect(names('a.py', `def a(): ...\nclass B: ...\ndef _no(): ...`)).toEqual(['a', 'B'])
    expect(names('a.go', `package a\nfunc A() {}\nfunc no() {}\ntype (\n\tB struct{}\n\tc int\n)`)).toEqual(['A', 'B'])
  })
})

describe('kinds of files', () => {
  it('tells tests, what others wrote and what a program made', () => {
    expect(['src/a.test.ts', 'tests/a.py', 'pkg/a_test.go', 'src/AppTest.java', 'e2e/a.mjs', 'test_x.py', 'src/cart/tests.rs', 'src/cart_tests.rs', 'src/side.test.helpers.tsx', 'packages/test-utils/a.ts', 'src/test_helpers/a.rb'].every(isTest)).toBe(true)
    expect(['src/latest.ts', 'src/contest/a.py', 'src/attest.go', 'src/test.config/a.ts', 'src/testutility/a.ts'].some(isTest)).toBe(false)
    expect(['node_modules/x/a.js', 'web/dist/a.js', 'vendor/a.go', 'a.min.js', 'api.pb.go', 'x.d.ts', 'design/boards/shop/frames/home.html', 'web/design/boards/shop/tokens.css'].every(isTheirs)).toBe(true)
    expect(['src/a.js', 'src/distance/a.js', 'design/tokens.css', 'src/boards/a.js'].some(isTheirs)).toBe(false)
    expect(factsOf('a.go', '// Code generated by x. DO NOT EDIT.\npackage a').made).toBe(true)
    expect(factsOf('a.go', 'package a\n// nothing generated here').made).toBeUndefined()
  })
  it('takes a file for the work of a program only where a comment at its head says so of the file', () => {
    const made = (path, text) => Boolean(factsOf(path, text).made)
    const by = [
      ['a.ts', '/**\n * @generated SignedSource<<1>>\n */\nexport const a = 1'],
      ['a.ts', "'use strict'\n/* eslint-disable */\n// This file is auto-generated, do not edit it by hand\nexport const a = 1"],
      ['a.go', 'package a\n\n// Automatically generated from the schema.\nfunc A() {}'],
      ['a.py', '"""\nGenerated by a program. Do not edit this file.\n"""\nclass A: ...'],
      ['a.rb', '# This file is auto-generated from the current state of the database.\nclass A\nend'],
      ['a.php', '<?php\n/* do not modify */\nclass A {}'],
      ['A.cs', '// <auto-generated/>\nclass A {}'],
    ]
    expect(by.filter(([path, text]) => !made(path, text))).toEqual([])
    const by_hand = [
      // The one that writes such files, a letter that is sent by itself, a word on one function, and on something else.
      ['write.go', 'package a\n\nconst head = `// Code generated by a. DO NOT EDIT.`\nfunc Write() {}'],
      ['mailer.rb', "class Mailer\n  # The footer says that it is an auto-generated letter\n  def footer = 'This is an auto-generated email, do not reply'\nend"],
      ['a.ts', 'export function a() {}\n// This code is auto-generated by the bundler where it is needed\nexport function b() {}'],
      ['a.ts', '// Reads the generated files and makes one of them\nexport const a = 1'],
      ['a.ts', '// The keys are generated, do not change the order of two\nexport const a = 1'],
    ]
    expect(by_hand.filter(([path, text]) => made(path, text))).toEqual([])
  })
  it('and one that many files were packed into', () => {
    expect(factsOf('a.js', '/******/ (() => { // webpackBootstrap\n/******/ var __webpack_modules__ = ({})})()\nexport const a = 1').made).toBe(true)
    expect(factsOf('a.js', 'require=(function e(t,n,r){function s(o,u){return 1}})({1:[function(a,b,c){}]})').made).toBe(true)
    expect(factsOf('plugin.js', "// Hands webpack's own `require` on\nexport const name = '__webpack_require__'").made).toBeUndefined()
  })
  it('knows one that is run by itself', () => {
    expect(factsOf('a.py', `def main(): ...\nif __name__ == '__main__':\n  main()`).starts).toBe(true)
    expect(factsOf('a.sh', '#!/bin/sh\necho').starts).toBe(true)
    expect(factsOf('lib.rs', '#![allow(x)]').starts).toBeUndefined()
  })
  it('reads broken text without a fault', () => {
    for (const end of Object.values(LANGUAGES).map(({ ends }) => ends.split(' ')[0])) {
      for (const text of ['{{{', '"""', '`${', '/*', 'import {', 'use a::{b', 'from . import (']) expect(() => factsOf(`x.${end}`, text)).not.toThrow()
    }
  })
})
