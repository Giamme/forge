// Where an import leads: to a file of the project, a package outside, a system behind it, or nowhere. Each project
// here is a few files, read as Architecture reads a repository.
import { describe, expect, it } from 'vitest'
import { nearLinks } from '../../../internal/extensions/builtin/architecture/read/near.js'
import { packageOf, systemOf, systemOfImage } from '../../../internal/extensions/builtin/architecture/read/outside.js'
import { join, up } from '../../../internal/extensions/builtin/architecture/read/resolve.js'
import { fits, steps } from '../../../internal/extensions/builtin/architecture/read/wires.js'
import { linksIn, readProject } from './read-project.js'

const outsideOf = (state) => [...state.outside.keys()].sort()
const lostIn = (state) => state.lost.map(([path, line, spec]) => `${path}:${line} ${spec}`)

describe('JavaScript and TypeScript', () => {
  it('finds a file without its end, a folder by its index, and .ts where .js is written', () => {
    const state = readProject({
      'src/main.ts': `import './a'\nimport './b/index.js'\nimport './c'\nimport './style.css'\nimport './gone'\nimport 'node:fs'\nimport 'react-dom/client'`,
      'src/a.tsx': '',
      'src/b/index.ts': '',
      'src/c/index.js': '',
      'src/style.css': '',
      'package.json': `{ "dependencies": { "react-dom": "19" } }`,
    })
    expect(linksIn(state)).toEqual(['src/main.ts -> src/a.tsx', 'src/main.ts -> src/b/index.ts', 'src/main.ts -> src/c/index.js', 'src/main.ts -> src/style.css'])
    expect(outsideOf(state)).toEqual(['npm:react-dom'])
    expect(lostIn(state)).toEqual(['src/main.ts:5 ./gone'])
  })
  it('follows the paths of tsconfig, also those of the one it extends', () => {
    const state = readProject({
      'web/tsconfig.json': `{ "extends": "../tsconfig.base.json" }`,
      'tsconfig.base.json': `{ "compilerOptions": { "baseUrl": ".", "paths": { "@ui/*": ["web/src/ui/*"], "~api": ["api/index.ts"] } } }`,
      'web/src/main.ts': `import '@ui/card'\nimport '~api'\nimport 'web/src/deep'`,
      'web/src/ui/card.tsx': '',
      'web/src/deep.ts': '',
      'api/index.ts': '',
    })
    expect(linksIn(state)).toEqual(['web/src/main.ts -> api/index.ts', 'web/src/main.ts -> web/src/deep.ts', 'web/src/main.ts -> web/src/ui/card.tsx'])
  })
  it('knows the packages of a workspace, by what they export and by the source of what they build', () => {
    const state = readProject({
      'package.json': `{ "workspaces": ["packages/*"] }`,
      'packages/ui/package.json': `{ "name": "@shop/ui", "exports": { ".": "./dist/index.js", "./*": "./src/parts/*.ts" } }`,
      'packages/ui/src/index.ts': '',
      'packages/ui/src/parts/card.ts': '',
      'packages/bare/package.json': `{ "name": "bare" }`,
      'packages/bare/main.txt': '',
      'app/main.ts': `import '@shop/ui'\nimport '@shop/ui/card'\nimport 'bare'`,
    })
    expect(linksIn(state)).toEqual(['app/main.ts -> packages/bare', 'app/main.ts -> packages/ui/src/index.ts', 'app/main.ts -> packages/ui/src/parts/card.ts'])
    expect(outsideOf(state)).toEqual([])
  })
  it('takes the usual short ways, #imports, and what people said an import stands for', () => {
    const files = {
      'package.json': `{ "imports": { "#lib/*": "./src/lib/*.js" } }`,
      'src/main.js': `import '@/lib/a'\nimport '#lib/b'\nimport '$shared/c'\nimport '/src/lib/a.js'`,
      'src/lib/a.js': '',
      'src/lib/b.js': '',
      'shared/c.js': '',
    }
    expect(linksIn(readProject(files))).toEqual(['src/main.js -> src/lib/a.js', 'src/main.js -> src/lib/b.js'])
    expect(linksIn(readProject(files, { aliases: { '$shared/': 'shared' } }))).toContain('src/main.js -> shared/c.js')
  })
})

describe('other languages', () => {
  it.each([
    [
      'Python: a package, a name that is a module, a script beside, and the source folder',
      { 'pyproject.toml': '[project]\nname = "shop"\ndependencies = ["fastapi"]', 'src/shop/__init__.py': '', 'src/shop/db.py': '', 'src/shop/api/__init__.py': '', 'src/shop/api/orders.py': 'from . import views\nfrom ..db import connect\nfrom shop import db\nimport shop.api.views as v\nimport json\nimport fastapi', 'src/shop/api/views.py': '', 'tools/a.py': 'import b', 'tools/b.py': '' },
      ['src/shop/api/orders.py -> src/shop/api/views.py', 'src/shop/api/orders.py -> src/shop/db.py', 'tools/a.py -> tools/b.py'],
      ['py:fastapi'],
    ],
    [
      'Go: the files of a package that define what is used, or its folder',
      { 'go.mod': 'module example.com/shop\nrequire github.com/lib/pq v1', 'main.go': 'package main\nimport (\n"fmt"\n"example.com/shop/internal/db"\n"example.com/shop/internal/log"\n_ "github.com/lib/pq"\n)\nfunc main() { db.Open(); log.Say() }', 'internal/db/open.go': 'package db\nfunc Open() {}', 'internal/db/close.go': 'package db\nfunc Close() {}', 'internal/log/log.go': 'package log\n' },
      ['main.go -> internal/db/open.go', 'main.go -> internal/log'],
      ['go:github.com/lib/pq'],
    ],
    [
      'Rust: modules, the crates of a workspace, and what is outside',
      { 'core/Cargo.toml': '[package]\nname = "shop-core"', 'core/src/lib.rs': 'pub mod db;', 'core/src/db.rs': 'use crate::cart::Cart;\nuse super::cart;', 'core/src/cart/mod.rs': '', 'app/Cargo.toml': '[package]\nname = "app"\n[dependencies]\nshop-core = { path = "../core" }\nserde_json = "1"', 'app/src/main.rs': 'use shop_core::db::Pool;\nuse std::io;\nuse serde_json::Value;' },
      ['app/src/main.rs -> core/src/db.rs', 'core/src/db.rs -> core/src/cart/mod.rs'],
      ['crate:serde_json'],
    ],
    [
      'Java and Kotlin: classes and whole packages',
      { 'a/src/com/shop/Cart.java': 'package com.shop;\npublic class Cart {}', 'a/src/com/shop/orders/Order.kt': 'package com.shop.orders\nclass Order', 'b/src/com/shop/web/Web.java': 'package com.shop.web;\nimport com.shop.Cart;\nimport com.shop.orders.*;\nimport java.util.List;\nimport org.postgresql.Driver;' },
      ['b/src/com/shop/web/Web.java -> a/src/com/shop/Cart.java', 'b/src/com/shop/web/Web.java -> a/src/com/shop/orders'],
      ['jvm:org.postgresql'],
    ],
    [
      'C#: namespaces',
      { 'Shop/Orders/Order.cs': 'namespace Shop.Orders;\npublic class Order {}', 'Shop/Web/Home.cs': 'using Shop.Orders;\nusing System.Linq;\nusing Dapper;\nnamespace Shop.Web;', 'Shop/Shop.csproj': '<PackageReference Include="Dapper" Version="2"/>' },
      ['Shop/Web/Home.cs -> Shop/Orders'],
      ['cs:Dapper'],
    ],
    [
      'PHP: the folders of composer',
      { 'composer.json': '{ "autoload": { "psr-4": { "App\\\\": "src/" } } }', 'src/Models/User.php': '<?php\nnamespace App\\Models;\nclass User {}', 'src/Web/Home.php': '<?php\nnamespace App\\Web;\nuse App\\Models\\User;\nuse Stripe\\Charge;' },
      ['src/Web/Home.php -> src/Models/User.php'],
      ['php:Stripe'],
    ],
    [
      'Ruby: names that Rails loads by itself',
      { 'app/models/billing/invoice.rb': 'class Billing::Invoice\nend', 'app/controllers/orders_controller.rb': "class OrdersController\n  Billing::Invoice.new\nend", 'lib/shop.rb': "require 'pg'\nrequire_relative 'shop/cart'", 'lib/shop/cart.rb': '' },
      ['app/controllers/orders_controller.rb -> app/models/billing/invoice.rb', 'lib/shop.rb -> lib/shop/cart.rb'],
      ['ruby:pg'],
    ],
    ['Elixir', { 'lib/shop/cart.ex': 'defmodule Shop.Cart do\nend', 'lib/web/home.ex': 'defmodule Web.Home do\n  alias Shop.Cart\nend' }, ['lib/web/home.ex -> lib/shop/cart.ex'], []],
    ['C and C++: include folders', { 'include/shop/cart.h': '', 'src/main.cpp': '#include "shop/cart.h"\n#include <vector>\n#include "util.h"', 'src/util.h': '' }, ['src/main.cpp -> include/shop/cart.h', 'src/main.cpp -> src/util.h'], []],
    ['Swift: the targets of a package', { 'Package.swift': 'Package(name: "Shop", targets: [\n.target(name: "Core"),\n.target(name: "App")\n])', 'Sources/Core/Cart.swift': '', 'Sources/App/Main.swift': 'import Core\nimport SwiftUI\nimport Alamofire' }, ['Sources/App/Main.swift -> Sources/Core'], ['swift:Alamofire']],
    ['Dart', { 'pubspec.yaml': 'name: shop', 'lib/cart.dart': '', 'lib/main.dart': "import 'package:shop/cart.dart';\nimport 'dart:io';\nimport 'package:http/http.dart';" }, ['lib/main.dart -> lib/cart.dart'], ['dart:http']],
    ['Haskell, Perl, Lua and Zig', { 'src/Shop/Cart.hs': 'module Shop.Cart where', 'src/Main.hs': 'module Main where\nimport Shop.Cart', 'lib/Shop/Cart.pm': 'package Shop::Cart;', 'bin/x.pl': 'use Shop::Cart;', 'shop/cart.lua': '', 'main.lua': 'require("shop.cart")', 'a.zig': 'const b = @import("b.zig");', 'b.zig': '' }, ['a.zig -> b.zig', 'bin/x.pl -> lib/Shop/Cart.pm', 'main.lua -> shop/cart.lua', 'src/Main.hs -> src/Shop/Cart.hs'], []],
    ['stylesheets, pages, protocols and Terraform', { 'a.scss': "@use 'tokens';", '_tokens.scss': '', 'index.html': '<link rel="stylesheet" href="./a.scss.css"><script src="/main.js"></script>', 'main.js': '', 'api/a.proto': 'import "b.proto";\nimport "google/protobuf/any.proto";', 'api/b.proto': '', 'infra/main.tf': 'module "net" {\n  source = "./net"\n}', 'infra/net/main.tf': '' }, ['a.scss -> _tokens.scss', 'api/a.proto -> api/b.proto', 'index.html -> main.js', 'infra/main.tf -> infra/net'], []],
    ['a script that names what it runs', { 'run.sh': '#!/bin/sh\n. ./lib.sh\npython3 "$ROOT/tools/build_all.py"', 'lib.sh': '', 'tools/build_all.py': '' }, ['run.sh -> lib.sh', 'run.sh -> tools/build_all.py'], []],
  ])('%s', (_, files, links, outside) => {
    const state = readProject(files)
    expect(linksIn(state)).toEqual(links)
    expect(outsideOf(state)).toEqual(outside)
  })
  it('keeps the line of an import and the names it takes, for the file that has them', () => {
    const state = readProject({ 'go.mod': 'module x.com/s', 'a.go': 'package a\nimport "x.com/s/db"\nvar _ = db.Open(db.Fast)', 'db/open.go': 'package db\nfunc Open() {}', 'db/fast.go': 'package db\nconst Fast = 1' })
    expect(state.links).toEqual([
      { from: 'a.go', to: 'db/open.go', at: [[2, '', ['Open']]] },
      { from: 'a.go', to: 'db/fast.go', at: [[2, '', ['Fast']]] },
    ])
  })
})

describe('what files of one folder use of each other', () => {
  it('is read from the names they define', () => {
    const links = nearLinks([
      { path: 'db/open.go', text: 'package db\n\nfunc Open() *pool { return dial("no close here") }\n' },
      { path: 'db/pool.go', text: 'package db\n\ntype pool struct{}\n\n// Open is not used here\nfunc dial(s string) *pool { return nil }\n' },
      { path: 'db/x.txt', text: 'Open' },
    ])
    expect(links).toEqual([{ from: 'db/open.go', to: 'db/pool.go', at: [[3, 'near', ['pool']], [3, 'near', ['dial']]] }])
  })
})

describe('what lies outside', () => {
  it('leaves out what comes with a language', () => {
    expect([packageOf('npm', 'node:fs'), packageOf('npm', 'fs/promises'), packageOf('py', 'os.path'), packageOf('go', 'net/http'), packageOf('crate', 'std::io'), packageOf('jvm', 'java.util.List'), packageOf('ruby', 'json'), packageOf('cs', 'System.Linq')]).toEqual(Array(8).fill(null))
  })
  it('names a package as the project does', () => {
    expect(packageOf('npm', '@scope/a/deep')).toEqual({ kind: 'npm', name: '@scope/a' })
    expect(packageOf('py', 'google_auth.x', { 'google-auth': '*' })).toEqual({ kind: 'py', name: 'google-auth' })
    expect(packageOf('go', 'github.com/a/b/c', { 'github.com/a/b': 'v1' })).toEqual({ kind: 'go', name: 'github.com/a/b' })
  })
  it('knows the systems behind packages, images and addresses', () => {
    expect(systemOf('npm', 'pg').title).toBe('PostgreSQL')
    expect(systemOf('go', 'github.com/redis/go-redis/v9').id).toBe('redis')
    expect(systemOf('host', 'api.stripe.com').id).toBe('stripe')
    expect(systemOf('host', 'x.test')).toMatchObject({ id: 'host-x.test', title: 'x.test' })
    expect(systemOf('npm', 'react')).toBeNull()
    expect(systemOfImage('docker.io/library/postgres:16-alpine').id).toBe('postgres')
    expect(systemOfImage('shop/worker:1')).toBeNull()
  })
})

describe('how parts talk without an import', () => {
  it('cuts addresses into steps and compares them', () => {
    expect(steps('https://X.test:80/api/orders/${id}?all=1')).toEqual({ host: 'x.test', steps: ['api', 'orders', '*'] })
    expect(steps('${base}/orders/42').steps).toEqual(['orders', '*'])
    expect(fits(['api', 'orders', '*'], ['orders', '*'])).toBeGreaterThan(0)
    expect(fits(['api', 'orders'], ['api', 'cart'])).toBe(0)
    expect(fits(['users', '*'], ['*'])).toBe(0)
  })
  it('leads a call to the file that answers it, unless two do', () => {
    const files = { 'web/api.ts': "fetch('/api/orders')\nfetch('/api/cart', { method: 'POST' })\nfetch('https://api.stripe.com/v1/charges')", 'api/orders.ts': "router.get('/orders', list)", 'api/cart.ts': "router.get('/cart', read)" }
    const { calls, systems } = readProject(files).wires
    expect(calls).toEqual([{ from: 'web/api.ts', to: 'api/orders.ts', line: 1, answered: 1, text: 'GET /orders' }])
    expect([...systems.values()]).toEqual([{ id: 'stripe', title: 'Stripe', sort: 'service', at: [['web/api.ts', 3]] }])
    expect(readProject({ ...files, 'old/orders.ts': "router.get('/orders', list)" }).wires.calls).toEqual([])
  })
  it('reads containers that wait for each other', () => {
    const { calls, systems } = readProject({ 'compose.yaml': 'services:\n  web:\n    build: ./web\n    depends_on: [api]\n  api:\n    build: ./api\n    depends_on: [db]\n  db:\n    image: postgres:16', 'web/a.js': '', 'api/a.js': '' }).wires
    expect(calls).toEqual([{ from: 'web', to: 'api', line: 0, answered: 0, text: 'waits for api, in compose.yaml' }])
    expect(systems.get('postgres').at).toEqual([['api', 0, 'waits for db, in compose.yaml']])
  })
  it('takes a mapper of tables for the one database the project shows', () => {
    const files = { 'a.py': 'import sqlalchemy', 'b.py': 'import psycopg2' }
    expect([...readProject(files).wires.systems.keys()]).toEqual(['postgres'])
    expect([...readProject({ 'a.py': files['a.py'] }).wires.systems.keys()]).toEqual(['sql'])
  })
})

describe('paths', () => {
  it('are joined, and end at the top', () => {
    expect([join('a/b', '../c'), join('', './x'), join('a', '../../x'), join('a', '.')]).toEqual(['a/c', 'x', null, 'a'])
    expect(up('a/b')).toEqual(['a/b', 'a', ''])
  })
})
