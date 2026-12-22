// What Architecture reads in one file: the imports of each language, what it offers others beyond them, and which
// files are tests, or made by a program.
import { describe, expect, it } from 'vitest'
import { bare, linesOf } from '../../../internal/extensions/builtin/architecture/read/bare.js'
import { factsOf, isTest, isTheirs, languageOf, LANGUAGES, paths } from '../../../internal/extensions/builtin/architecture/read/languages.js'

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
    ['a.php', `<?php\nnamespace App;\nuse App\\Models\\{User, Order as O};\nuse Stripe\\Charge;\nrequire_once __DIR__ . '/boot.php';\n#[Attr]\n# use No\\Thing;`, ['App\\Models\\User', 'App\\Models\\Order', 'Stripe\\Charge', './boot.php']],
    ['a.rb', `require 'json'\nrequire_relative '../lib/cart'\nclass Order\n  Billing::Invoice.new\nend`, ['json', './../lib/cart', 'Billing::Invoice (const)']],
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
    ['express', 'a.js', `const shop = express()\nshop.get('/orders/:id', x)\napp.post("/orders", y)`, ['route: GET /orders/:id', 'route: POST /orders']],
    ['a chain of routes', 'a.ts', `export const r = new Hono()\n  .get('/a', x)\n  .post('/b', y)\nconst router = new Hono()\nrouter.all('/c', z)`, ['route: GET /a', 'route: POST /b', 'route: ANY /c']],
    ['calls', 'a.ts', "fetch('/api/orders')\nfetch(`/api/orders/${id}`, { method: 'PUT' })\napi.delete('/api/orders/1')", ['call: GET /api/orders', 'call: PUT /api/orders/${id}', 'call: DELETE /api/orders/1']],
    ['tables and settings', 'a.ts', `export const orders = pgTable('orders', {})\nconst url = process.env.DATABASE_URL`, ['table: orders', 'setting: DATABASE_URL']],
    ['FastAPI and Flask', 'a.py', `@app.get("/items")\nasync def items(): ...\n@bp.route('/cart', methods=['GET', 'POST'])\ndef cart(): os.environ['KEY']`, ['route: GET /items', 'route: GET /cart', 'route: POST /cart', 'setting: KEY']],
    ['Django', 'shop/urls.py', `urlpatterns = [path('orders/', views.orders)]`, ['route: ANY /orders/']],
    ['Go', 'a.go', `package a\nfunc f() { mux.HandleFunc("GET /orders/{id}", h); r.Post("/orders", h); os.Getenv("PORT") }`, ['route: GET /orders/{id}', 'route: POST /orders', 'setting: PORT']],
    ['Rust', 'a.rs', `let app = Router::new().route("/orders", get(list));\n#[post("/pay")]\nfn pay() { std::env::var("KEY") }`, ['route: GET /orders', 'route: POST /pay', 'setting: KEY']],
    ['Spring', 'A.java', `@RequestMapping("/orders")\npublic class Orders {\n  @GetMapping("/{id}")\n  Order one() {}\n}`, ['route: GET /orders/{id}']],
    ['ASP.NET', 'A.cs', `[Route("api/[controller]")]\npublic class OrdersController {\n  [HttpGet("{id}")]\n  public Order One() {}\n}`, ['route: GET /api/orders/{id}']],
    ['Laravel', 'routes/web.php', `Route::get('/orders', [X::class, 'index']);`, ['route: GET /orders']],
    ['Rails', 'config/routes.rb', `get '/up', to: 'x#y'\nresources :orders`, ['route: GET /up', 'route: ANY /orders']],
    ['SQL', 'a.sql', `CREATE TABLE IF NOT EXISTS public.orders (id int);`, ['table: orders']],
    ['Prisma', 'a.prisma', `model Order {\n  id Int\n}`, ['table: Order']],
    ['gRPC', 'a.proto', `service Orders {\n  rpc Get (A) returns (B);\n}`, ['rpc: Orders.Get']],
  ])('%s', (_, path, text, offers) => {
    expect(offersOf(path, text)).toEqual(offers)
  })
  it('defines names for others', () => {
    const names = (path, text) => factsOf(path, text).names.map(([, name]) => name)
    expect(names('a.ts', `export function a() {}\nexport default class B {}\nexport const c = 1\nconst no = 2`)).toEqual(['a', 'B', 'c'])
    expect(names('a.py', `def a(): ...\nclass B: ...\ndef _no(): ...`)).toEqual(['a', 'B'])
    expect(names('a.go', `package a\nfunc A() {}\nfunc no() {}\ntype (\n\tB struct{}\n\tc int\n)`)).toEqual(['A', 'B'])
  })
})

describe('kinds of files', () => {
  it('tells tests, what others wrote and what a program made', () => {
    expect(['src/a.test.ts', 'tests/a.py', 'pkg/a_test.go', 'src/AppTest.java', 'e2e/a.mjs', 'test_x.py'].every(isTest)).toBe(true)
    expect(['src/latest.ts', 'src/contest/a.py', 'src/attest.go'].some(isTest)).toBe(false)
    expect(['node_modules/x/a.js', 'web/dist/a.js', 'vendor/a.go', 'a.min.js', 'api.pb.go', 'x.d.ts'].every(isTheirs)).toBe(true)
    expect(['src/a.js', 'src/distance/a.js'].some(isTheirs)).toBe(false)
    expect(factsOf('a.go', '// Code generated by x. DO NOT EDIT.\npackage a').made).toBe(true)
    expect(factsOf('a.go', 'package a\n// nothing generated here').made).toBeUndefined()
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
