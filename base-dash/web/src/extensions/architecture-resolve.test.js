// Where an import leads: to a file of the project, a package outside, a system behind it, or nowhere. Each project
// here is a few files, read as Architecture reads a repository.
import { describe, expect, it } from 'vitest'
import { nearBy } from '../../../internal/extensions/builtin/architecture/read/near.js'
import { packageOf, systemOf, systemOfImage } from '../../../internal/extensions/builtin/architecture/read/outside.js'
import { join, up } from '../../../internal/extensions/builtin/architecture/read/resolve.js'
import { stateOf } from '../../../internal/extensions/builtin/architecture/read/scan.js'
import { fits, steps, tableKey } from '../../../internal/extensions/builtin/architecture/read/wires.js'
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
  it('enters a folder by dots alone, that of the whole project too, and by its manifest where it has one', () => {
    const shop = { 'lib/app.js': '', 'test/app.js': "const app = require('..')\n", 'examples/one/run.js': "const app = require('../../')\n", 'try.js': "import app from '.'\n" }
    expect(linksIn(readProject({ ...shop, 'index.js': "module.exports = require('./lib/app')\n" }))).toEqual(['examples/one/run.js -> index.js', 'index.js -> lib/app.js', 'test/app.js -> index.js', 'try.js -> index.js'])
    expect(linksIn(readProject({ ...shop, 'package.json': '{ "name": "shop", "main": "./lib/app" }' }))).toEqual(['examples/one/run.js -> lib/app.js', 'test/app.js -> lib/app.js', 'try.js -> lib/app.js'])
    // Of a folder with both, the manifest says it; one that names nothing leaves it to the index.
    const parts = { 'a/index.js': '', 'a/src/a.js': '', 'a/package.json': '{ "main": "src/a.js" }', 'b/index.js': '', 'b/src/index.js': '', 'b/package.json': '{ "type": "module" }', 'main.js': "import './a'\nimport './b/'\n" }
    expect(linksIn(readProject(parts))).toEqual(['main.js -> a/src/a.js', 'main.js -> b/index.js'])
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
  it('follows the short ways that the settings of a bundler give, each in its own package', () => {
    const state = readProject({
      'package.json': `{ "workspaces": ["web", "desk"] }`,
      'web/package.json': `{ "name": "web" }`,
      // A helper makes them for the settings that stand further up.
      'web/build/webpack.base.js': "module.exports = { resolve: { modules: [path.join(__dirname, '../lib'), 'node_modules'], alias: { parts: path.join(__dirname, '../src/parts'), 'vue$': 'vue/dist/vue.js', gone: path.join(__dirname, '../src/gone') } } }",
      'web/src/main.js': "import 'parts/card'\nimport 'parts'\nimport 'vue'\nimport 'money'\nimport 'gone/x'",
      'web/src/parts/card.js': '',
      'web/src/parts/index.js': '',
      'web/lib/money.js': '',
      'desk/package.json': `{ "name": "desk", "dependencies": { "parts": "1" } }`,
      'desk/main.js': "import 'parts/card'",
    })
    expect(linksIn(state)).toEqual(['web/src/main.js -> web/lib/money.js', 'web/src/main.js -> web/src/parts/card.js', 'web/src/main.js -> web/src/parts/index.js'])
    expect(outsideOf(state)).toEqual(expect.arrayContaining(['npm:parts', 'npm:vue']))
  })
  it('goes by tsconfig before a bundler', () => {
    const files = { 'tsconfig.json': `{ "compilerOptions": { "paths": { "@/*": ["./app/*"] } } }`, 'vite.config.ts': "export default { resolve: { alias: { '@': '/src' } } }", 'app/a.ts': '', 'src/a.ts': '', 'src/b.ts': '', 'main.ts': "import '@/a'\nimport '@/b'" }
    expect(linksIn(readProject(files))).toEqual(['main.ts -> app/a.ts', 'main.ts -> src/b.ts'])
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
      'C#: the types a file names, with the namespaces of the project and the methods added to a type',
      {
        'Core/Core.csproj': '<Project />',
        'Core/Orders/Order.cs': 'namespace Shop.Core.Orders;\npublic class Order {}',
        'Core/Orders/Line.cs': 'namespace Shop.Core.Orders;\npublic class Line { Order order; }',
        'Core/Orders/Unused.cs': 'namespace Shop.Core.Orders;\npublic class Unused {}',
        'Web/Web.csproj': '<Project><Using Include="Shop.Core.Orders" /></Project>',
        'Web/Usings.cs': 'global using Shop.Core.Hosting;',
        'Web/Home.cs': 'namespace Shop.Web;\npublic class Home { Order one; void Go() { app.AddShop(); } }',
        'Web/Home.razor': '@page "/"\n<Card />',
        'Web/Card.razor': '<p>Card</p>',
        'Core/Hosting/Setup.cs': 'namespace Shop.Core.Hosting;\npublic static class Setup { \n public static App AddShop(this App app) => app; }',
      },
      ['Core/Orders/Line.cs -> Core/Orders/Order.cs', 'Web/Home.cs -> Core/Hosting/Setup.cs', 'Web/Home.cs -> Core/Orders/Order.cs', 'Web/Home.razor -> Web/Card.razor'],
      [],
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
    ['Swift: the types of one app, with no import', { 'App/Cart.swift': 'struct Cart {}', 'App/Views/Home.swift': 'import SwiftUI\nstruct Home: View { let cart: Cart }' }, ['App/Views/Home.swift -> App/Cart.swift'], []],
    ['Rust: a crate that begins with a file of its own name, its tests and its programs', { 'cart/Cargo.toml': '[package]\nname = "cart"\n[lib]\npath = "src/cart.rs"', 'cart/src/cart.rs': 'mod line;\nuse line::Line;', 'cart/src/line.rs': 'use crate::Cart;\n#[cfg(test)]\nmod tests {\n    use super::*;\n}', 'cart/examples/show.rs': 'use cart::Cart;\nuse crate::own;', 'shop/Cargo.toml': '[package]\nname = "shop"', 'shop/src/main.rs': 'use cart::line::Line;' }, ['cart/examples/show.rs -> cart/src/cart.rs', 'cart/src/cart.rs -> cart/src/line.rs', 'cart/src/line.rs -> cart/src/cart.rs', 'shop/src/main.rs -> cart/src/line.rs'], []],
    [
      'Rust: a crate from elsewhere is not the one that goes by its name among the tests',
      { 'Cargo.toml': '[workspace.dependencies]\nfar = { git = "https://example.com/far" }', 'crates/app/Cargo.toml': '[package]\nname = "app"', 'crates/app/src/main.rs': 'use far::Thing;\nuse near::Other;\nuse cart::Cart;', 'crates/near/Cargo.toml': '[package]\nname = "near"', 'crates/near/src/lib.rs': '', 'crates/kit/test_fixtures/far/Cargo.toml': '[package]\nname = "far"', 'crates/kit/test_fixtures/far/src/lib.rs': '', 'crates/kit/test_fixtures/cart/Cargo.toml': '[package]\nname = "cart"', 'crates/kit/test_fixtures/cart/src/lib.rs': '', 'crates/kit/test_fixtures/try.rs': 'use cart::Cart;' },
      ['crates/app/src/main.rs -> crates/near/src/lib.rs', 'crates/kit/test_fixtures/try.rs -> crates/kit/test_fixtures/cart/src/lib.rs'],
      ['crate:cart', 'crate:far'],
    ],
    [
      'npm: of several packages with one name the nearest, and one among the tests only for tests',
      { 'one/web/a.js': "import 'kit'", 'one/kit/package.json': '{ "name": "kit", "main": "index.js" }', 'one/kit/index.js': '', 'two/web/b.js': "import 'kit'", 'two/kit/package.json': '{ "name": "kit", "main": "index.js" }', 'two/kit/index.js': '', 'web/c.js': "import 'made-up'", 'web/c.test.js': "import 'made-up'", 'tests/made-up/package.json': '{ "name": "made-up", "main": "index.js" }', 'tests/made-up/index.js': '' },
      ['one/web/a.js -> one/kit/index.js', 'two/web/b.js -> two/kit/index.js', 'web/c.test.js -> tests/made-up/index.js'],
      ['npm:made-up'],
    ],
    ['stylesheets behind a short way', { 'web/tsconfig.json': '{ "compilerOptions": { "paths": { "@/*": ["./src/*"] } } }', 'web/src/styles/_mixins.scss': '', 'web/src/parts/card.scss': "@use '@/styles/mixins';" }, ['web/src/parts/card.scss -> web/src/styles/_mixins.scss'], []],
    ['Dart', { 'pubspec.yaml': 'name: shop', 'lib/cart.dart': '', 'lib/main.dart': "import 'package:shop/cart.dart';\nimport 'dart:io';\nimport 'package:http/http.dart';" }, ['lib/main.dart -> lib/cart.dart'], ['dart:http']],
    ['Haskell, Perl, Lua and Zig', { 'src/Shop/Cart.hs': 'module Shop.Cart where', 'src/Main.hs': 'module Main where\nimport Shop.Cart', 'lib/Shop/Cart.pm': 'package Shop::Cart;', 'bin/x.pl': 'use Shop::Cart;', 'shop/cart.lua': '', 'main.lua': 'require("shop.cart")', 'a.zig': 'const b = @import("b.zig");', 'b.zig': '' }, ['a.zig -> b.zig', 'bin/x.pl -> lib/Shop/Cart.pm', 'main.lua -> shop/cart.lua', 'src/Main.hs -> src/Shop/Cart.hs'], []],
    ['stylesheets, pages, protocols and Terraform', { 'a.scss': "@use 'tokens';", '_tokens.scss': '', 'index.html': '<link rel="stylesheet" href="./a.scss.css"><script src="/main.js"></script>', 'main.js': '', 'api/a.proto': 'import "b.proto";\nimport "google/protobuf/any.proto";', 'api/b.proto': '', 'infra/main.tf': 'module "net" {\n  source = "./net"\n}', 'infra/net/main.tf': '' }, ['a.scss -> _tokens.scss', 'api/a.proto -> api/b.proto', 'index.html -> main.js', 'infra/main.tf -> infra/net'], []],
    [
      'templates, by their names',
      { 'shop/views.py': `render(request, 'orders/list.html')`, 'shop/templates/orders/list.html': '{% extends "base.html" %}', 'shop/templates/base.html': '', 'web/Home.java': '@Controller\nclass Home {\n  String home() { return "home"; }\n}', 'web/templates/home.html': '<div th:replace="~{parts/head :: head}"></div>', 'web/templates/parts/head.html': '', 'app/Http/Home.php': `<?php\nreturn view('home.index');`, 'resources/views/home/index.blade.php': `@extends('layouts.app')`, 'resources/views/layouts/app.blade.php': '' },
      ['app/Http/Home.php -> resources/views/home/index.blade.php', 'resources/views/home/index.blade.php -> resources/views/layouts/app.blade.php', 'shop/templates/orders/list.html -> shop/templates/base.html', 'shop/views.py -> shop/templates/orders/list.html', 'web/Home.java -> web/templates/home.html', 'web/templates/home.html -> web/templates/parts/head.html'],
      [],
    ],
    ['a script that names what it runs', { 'run.sh': '#!/bin/sh\n. ./lib.sh\npython3 "$ROOT/tools/build_all.py"', 'lib.sh': '', 'tools/build_all.py': '' }, ['run.sh -> lib.sh', 'run.sh -> tools/build_all.py'], []],
  ])('%s', (_, files, links, outside) => {
    const state = readProject(files)
    expect(linksIn(state)).toEqual(links)
    expect(outsideOf(state)).toEqual(outside)
  })
  it('does not take for lost what a program writes when the project is built', () => {
    const state = readProject({
      'web/src/routes/+page.ts': `import './$types'\nimport '../../dist/x.js'\nimport '../gone'\nimport './api.generated'`,
      'web/src/x.ts': '',
      'app/lib/a.dart': `part 'a.freezed.dart';\npart 'a.g.dart';\nimport 'gone.dart';`,
    })
    expect(linksIn(state)).toEqual(['web/src/routes/+page.ts -> web/src/x.ts'])
    expect(lostIn(state)).toEqual(['app/lib/a.dart:3 gone.dart', 'web/src/routes/+page.ts:3 ../gone'])
  })
  it('finds what a program puts beside a page while it runs, and does not miss it where the project has none', () => {
    const page = { 'ext/map/main.js': "import { html } from '../~kit/html.js'\nimport './own.js'" }
    const state = readProject({ ...page, 'ext/map/view/pane.js': "import { html } from '../../~kit/html.js'", 'ext/map/own.js': '', 'app/kit/html.js': '', 'old/kit/html.js': '' })
    expect(linksIn(state)).toEqual(['ext/map/main.js -> app/kit/html.js', 'ext/map/main.js -> ext/map/own.js', 'ext/map/view/pane.js -> app/kit/html.js'])
    expect([linksIn(readProject(page)), lostIn(readProject(page))]).toEqual([[], ['ext/map/main.js:2 ./own.js']])
  })
  it('takes what Rails finds by its name for a use like any other, and the files of one folder for neighbours', () => {
    const state = readProject({
      'app/models/order.rb': 'class Order\n  def cart = Cart.new\nend',
      'app/models/cart.rb': 'class Cart\nend',
      'app/services/pay.rb': 'class Pay\n  def call = Order.create\nend',
    })
    expect(state.links).toEqual([
      { from: 'app/models/order.rb', to: 'app/models/cart.rb', at: [[2, 'near', ['Cart']]] },
      { from: 'app/services/pay.rb', to: 'app/models/order.rb', at: [[2, '', ['Order']]] },
    ])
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
    const { links } = nearBy([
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
    expect(steps('https://X.test:80/api/orders/${id}?all=1')).toEqual({ host: 'x.test', steps: ['api', 'orders', '*'], open: false })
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

describe('addresses that come from the names of files', () => {
  const offers = (state, path) => state.facts.get(path).offers.map(([line, kind, text]) => `${line} ${kind} ${text}`)
  it('of Next.js: pages, endpoints, groups and what is filled in', () => {
    const state = readProject({
      'web/package.json': `{ "dependencies": { "next": "16" } }`,
      'web/src/app/(shop)/orders/[id]/page.tsx': `import x from 'x'\nexport default function Order() {}`,
      'web/src/app/api/orders/route.ts': `export async function GET() {}\nexport const POST = pay`,
      'web/src/app/orders/list.tsx': `export const List = 1`,
      'web/pages/api/up.ts': `export default function up() {}`,
      'web/pages/_app.tsx': `export default function App() {}`,
      'web/pages/docs/[...slug].tsx': `export default function Docs() {}`,
      'web/src/call.ts': `fetch('/api/orders')`,
      'other/app/page.tsx': `export default function No() {}`,
    })
    expect(offers(state, 'web/src/app/(shop)/orders/[id]/page.tsx')).toEqual(['2 page /orders/:id'])
    expect(offers(state, 'web/src/app/api/orders/route.ts')).toEqual(['1 route GET /api/orders', '2 route POST /api/orders'])
    expect(offers(state, 'web/pages/api/up.ts')).toEqual(['1 route ANY /api/up'])
    expect(offers(state, 'web/pages/docs/[...slug].tsx')).toEqual(['1 page /docs/*'])
    for (const path of ['web/src/app/orders/list.tsx', 'web/pages/_app.tsx', 'other/app/page.tsx']) expect(offers(state, path)).toEqual([])
    expect(state.wires.calls).toEqual([{ from: 'web/src/call.ts', to: 'web/src/app/api/orders/route.ts', line: 1, answered: 1, text: 'GET /api/orders' }])
    // Read a second time with what people said, nothing is told twice.
    expect(offers(stateOf({ ...state, aliases: {} }), 'web/src/app/api/orders/route.ts')).toHaveLength(2)
  })
  it.each([
    ['SvelteKit', '@sveltejs/kit', 'src/routes/(app)/orders/[id=int]/+page.svelte', '', '1 page /orders/:id'],
    ['SvelteKit', '@sveltejs/kit', 'src/routes/api/up/+server.ts', 'export const GET = up', '1 route GET /api/up'],
    ['Nuxt', 'nuxt', 'server/api/orders.post.ts', 'export default handle', '1 route POST /api/orders'],
    ['Nuxt', 'nuxt', 'pages/orders/[id].vue', '', '1 page /orders/:id'],
    ['Astro', 'astro', 'src/pages/blog/index.astro', '', '1 page /blog'],
    ['Remix', '@remix-run/react', 'app/routes/_shop.orders.$id.tsx', '', '1 page /orders/:id'],
    ['Expo', 'expo-router', 'app/(tabs)/cart.tsx', '', '1 page /cart'],
  ])('of %s', (_, name, path, text, said) => {
    expect(offers(readProject({ 'package.json': `{ "devDependencies": { "${name}": "1" } }`, [path]: text }), path)).toEqual([said])
  })
  it('of the commands of Django', () => {
    expect(offers(readProject({ 'shop/management/commands/load_all.py': 'class Command: ...' }), 'shop/management/commands/load_all.py')).toEqual(['1 command load_all'])
  })
})

describe('what helps tests', () => {
  const NAMES = ['cart', 'order', 'price', 'stock', 'mail', 'ship']
  const tests = Object.fromEntries(NAMES.map((name) => [`web/src/pages/${name}.test.js`, "import { world } from './world.js'"]))
  const world = { 'web/src/pages/world.js': "import { faked } from './faked.js'\nexport const world = () => bus.emit('order.paid')", 'web/src/pages/faked.js': "import '../shop.js'", 'web/src/shop.js': "bus.on('order.paid', send)", 'web/src/main.js': "import './shop.js'" }
  const testsIn = (state) => [...state.files.values()].filter(({ path, test }) => test && !/\.test\./.test(path)).map(({ path }) => path)
  it('is a test too where it stands among them, and what it sends is no message of the project', () => {
    const state = readProject({ ...tests, ...world })
    expect(testsIn(state)).toEqual(['web/src/pages/faked.js', 'web/src/pages/world.js'])
    expect(state.wires.sent).toEqual([])
  })
  it('is none that something else uses, nor what stands beside its own test', () => {
    const used = readProject({ ...tests, ...world, 'web/src/main.js': "import './shop.js'\nimport './pages/world.js'" })
    expect(testsIn(used)).toEqual([])
    expect(used.wires.sent).toHaveLength(1)
    const beside = Object.fromEntries(NAMES.flatMap((name) => [[`src/${name}.js`, ''], [`src/${name}.test.js`, `import './${name}.js'`]]))
    expect(testsIn(readProject(beside))).toEqual([])
    // A file that nothing uses is not one for tests either: it may be started by itself.
    expect(testsIn(readProject({ ...tests, 'web/src/pages/run.js': '' }))).toEqual([])
  })
})

describe('tables and messages', () => {
  it('knows who makes a table, who reads it and who writes it, whatever each calls it', () => {
    const { tables } = readProject({
      'db/schema.ts': `export const lines = pgTable('order_lines', { id: int() })`,
      'db/migrate/1_orders.rb': `create_table :orders do |t|\nend\nexecute "SELECT 1 FROM orders"`,
      'app/models/order.rb': 'class Order\nend',
      'app/pay.rb': `Order.where(id: 1)\nOrder.create(a: 1)\nFile.new('x')`,
      'web/list.ts': `import { lines } from '../db/schema'\ndb.select().from(lines)\nsql(\`SELECT * FROM audit_log WHERE x IN (SELECT 1 FROM pg_class)\`)`,
      'web/list.test.ts': `db.delete(lines)`,
    }).wires
    expect([...tables]).toEqual([
      ['order', { name: 'orders', at: [['db/migrate/1_orders.rb', 1]], by: [['app/pay.rb', 1, 'READ'], ['app/pay.rb', 2, 'WRITE']] }],
      ['orderline', { name: 'order_lines', at: [['db/schema.ts', 1]], by: [['web/list.ts', 2, 'READ']] }],
      ['auditlog', { name: 'audit_log', at: [], by: [['web/list.ts', 3, 'READ']] }],
    ])
    expect(['order_lines', 'OrderLine', 'public.order_lines', 'orderLines'].map(tableKey)).toEqual(Array(4).fill('orderline'))
    expect(['categories', 'Category', 'addresses', 'Address', 'boxes'].map(tableKey)).toEqual(['category', 'category', 'address', 'address', 'box'])
  })
  it('joins what one part sends with those that take it', () => {
    const { sent } = readProject({ 'api/pay.ts': `bus.emit('order.paid', x)\nbus.emit('order.lost', x)`, 'mail/send.ts': `bus.on('order.paid', send)`, 'stock/hold.py': `consumer.subscribe("order.paid")` }).wires
    expect(sent).toEqual([
      { from: 'api/pay.ts', to: 'mail/send.ts', line: 1, answered: 1, text: 'order.paid' },
      { from: 'api/pay.ts', to: 'stock/hold.py', line: 1, answered: 1, text: 'order.paid' },
    ])
  })
  it('takes the events of its own that a page sends for messages, and not those of a browser', () => {
    const { sent } = readProject({
      'web/cart.ts': "window.dispatchEvent(new CustomEvent<Cart>('cart:changed', { detail }))\ndocument.dispatchEvent(new Event('themeChanged'))\nnew CustomEvent('close')\nnew Event('DOMContentLoaded')",
      'web/count.js': "window.addEventListener('cart:changed', count)\naddEventListener('close', shut)\ndocument.addEventListener('DOMContentLoaded', begin)",
      'web/look.js': "document.addEventListener('themeChanged', paint)",
    }).wires
    expect(sent.map(({ from, to, line, answered, text }) => `${from}:${line} -> ${to}:${answered} ${text}`)).toEqual(['web/cart.ts:1 -> web/count.js:1 cart:changed', 'web/cart.ts:2 -> web/look.js:1 themeChanged'])
  })
})

describe('paths', () => {
  it('are joined, and end at the top', () => {
    expect([join('a/b', '../c'), join('', './x'), join('a', '../../x'), join('a', '.')]).toEqual(['a/c', 'x', null, 'a'])
    expect(up('a/b')).toEqual(['a/b', 'a', ''])
  })
})
