// What Architecture takes from the files that describe a project's packages.
import { describe, expect, it } from 'vitest'
import { isManifest, json, manifestOf, toml, yaml } from '../../../internal/extensions/builtin/architecture/read/manifests.js'
import { listed, readme } from '../../../internal/extensions/builtin/architecture/read/papers.js'

describe('the small readers', () => {
  it('read JSON with comments and commas at the end', () => {
    expect(json('{ "a": [1, 2,], // two\n "b": "http://x", }')).toEqual({ a: [1, 2], b: 'http://x' })
    expect(json('{ no')).toBeNull()
  })
  it('read TOML', () => {
    expect(toml(`name = "x" # not this\n[a.b]\nlist = [\n  "one", # 1\n  'two',\n]\nin = { path = "../y", on = true }\n"quoted key" = 'v'`)).toEqual({
      '': { name: 'x' },
      'a.b': { list: ['one', 'two'], in: { path: '../y', on: 'true' }, 'quoted key': 'v' },
    })
  })
  it('read YAML by its indents', () => {
    expect(yaml(`a:\n  b: "x" # no\n  c:\n    - one\n    - 'two'\nd: [x, "y"]\n`)).toEqual({ a: { b: 'x', c: ['one', 'two'] }, d: ['x', 'y'] })
  })
})

describe('a package', () => {
  it('of npm says its name, what it exports and what it needs', () => {
    const said = manifestOf('web/package.json', JSON.stringify({ name: '@shop/web', description: 'The shop', main: 'dist/index.js', exports: { '.': { import: './dist/a.mjs', require: './dist/a.cjs' }, './ui/*': './src/ui/*.ts' }, workspaces: { packages: ['packages/*'] }, dependencies: { react: '^19.0.0' }, devDependencies: { vitest: '1' } }))
    expect(said).toEqual({ kind: 'npm', name: '@shop/web', about: 'The shop', needs: { react: '^19.0.0' }, dev: ['vitest'], entry: 'dist/index.js', exports: { '.': ['./dist/a.mjs', './dist/a.cjs'], './ui/*': ['./src/ui/*.ts'] }, members: ['packages/*'] })
  })
  it.each([
    ['tsconfig.app.json', `{ "extends": "./base.json", "compilerOptions": { "baseUrl": ".", "paths": { "@/*": ["src/*"] } } }`, { kind: 'ts', base: '.', paths: { '@/*': ['src/*'] }, up: ['./base.json'] }],
    ['go.mod', `module example.com/shop\n\ngo 1.24\n\nrequire (\n\tgithub.com/lib/pq v1.10.9 // indirect\n)\nreplace example.com/x => ../x`, { kind: 'go', module: 'example.com/shop', needs: { 'github.com/lib/pq': 'v1.10.9' }, moved: { 'example.com/x': '../x' } }],
    ['Cargo.toml', `[package]\nname = "shop-core"\ndescription = "Core"\n[dependencies]\nserde = { version = "1.0" }\nutil = { path = "../util" }\n[dev-dependencies]\nrstest = "0.18"\n[lib]\nname = "core"\npath = "src/core.rs"\n[[bin]]\nname = "tool"\npath = "src/tool.rs"`, { kind: 'cargo', name: 'shop-core', about: 'Core', needs: { serde: '1.0', util: 'path:../util' }, dev: ['rstest'], at: 'src/core.rs', lib: 'core', bins: ['src/tool.rs'] }],
    ['Cargo.toml', `[package]\nname = "app"\n[workspace.dependencies]\nfar-off = { git = "https://example.com/far" }\nnear = { path = "crates/near" }\n[dependencies.also-far]\ngit = "https://example.com/also"\nbranch = "main"\n[dev-dependencies]\nboth = { git = "https://example.com/both", path = "crates/both" }`, { kind: 'cargo', name: 'app', about: '', needs: { 'far-off': '*', near: 'path:crates/near', 'also-far': '*' }, dev: ['both'], away: ['far_off', 'also_far'] }],
    ['pyproject.toml', `[project]\nname = "shop"\ndescription = "A shop"\ndependencies = [\n  "fastapi>=0.100",\n  "sqlalchemy[asyncio]~=2.0",\n]`, { kind: 'py', name: 'shop', about: 'A shop', needs: { fastapi: '>=0.100', sqlalchemy: '~=2.0' } }],
    ['setup.py', `setup(name='old', description="An old one", install_requires=['requests>=2', "six"])`, { kind: 'py', name: 'old', about: 'An old one', needs: { requests: '>=2', six: '*' } }],
    ['requirements.txt', `# hi\nflask==2.0\n-r other.txt`, { kind: 'py', name: '', about: '', needs: { flask: '==2.0' } }],
    ['composer.json', `{ "name": "a/shop", "autoload": { "psr-4": { "App\\\\": "src/" } }, "require": { "php": ">=8", "stripe/stripe-php": "*" } }`, { kind: 'php', name: 'a/shop', about: '', needs: { 'stripe/stripe-php': '*' }, roots: { 'App\\': 'src/' } }],
    ['pubspec.yaml', `name: shop\ndescription: An app\ndependencies:\n  flutter:\n    sdk: flutter\n  http: ^1.0.0`, { kind: 'dart', name: 'shop', about: 'An app', needs: { flutter: '*', http: '^1.0.0' } }],
    ['App.csproj', `<Project><ItemGroup><PackageReference Include="Dapper" Version="2.0"/><ProjectReference Include="..\\Core\\Core.csproj" /></ItemGroup></Project>`, { kind: 'cs', name: '', about: '', needs: { Dapper: '2.0' }, uses: ['../Core/Core.csproj'] }],
    ['Web.csproj', `<Project><ItemGroup><Using Include="Shop.Core" /></ItemGroup></Project>`, { kind: 'cs', name: '', about: '', needs: {}, uses: [], usings: ['Shop.Core'] }],
    ['mix.exs', `def project, do: [app: :shop, description: "A shop"]\ndefp deps, do: [{:phoenix, "~> 1.7"}]`, { kind: 'ex', name: 'shop', about: 'A shop', needs: { phoenix: '~> 1.7' } }],
    ['Package.swift', `let package = Package(name: "Shop", targets: [\n  .target(name: "Core", dependencies: []),\n  .executableTarget(name: "App", dependencies: ["Core"], path: "Apps/App"),\n])`, { kind: 'swift', name: 'Shop', about: '', needs: {}, targets: { Core: '', App: 'Apps/App' } }],
    ['pom.xml', `<project><parent><artifactId>up</artifactId></parent><artifactId>shop</artifactId><dependencies><dependency><groupId>org.a</groupId><artifactId>b</artifactId><version>1</version></dependency><dependency><groupId>t</groupId><artifactId>t</artifactId><scope>test</scope></dependency></dependencies></project>`, { kind: 'jvm', name: 'shop', about: '', needs: { 'org.a:b': '1' } }],
    ['build.gradle.kts', `dependencies {\n  implementation("org.postgresql:postgresql:42.7")\n  // implementation("no:no:1")\n}`, { kind: 'jvm', name: '', about: '', needs: { 'org.postgresql:postgresql': '42.7' } }],
    ['Gemfile', `gem 'rails', '~> 7.0'\n# gem 'nope'\ngem "pg"`, { kind: 'ruby', name: '', about: '', needs: { rails: '~> 7.0', pg: '*' } }],
  ])('of %s', (path, text, said) => {
    expect(isManifest(path)).toBe(true)
    expect(manifestOf(path, text)).toEqual(said)
  })
  it.each([
    ['vue.config.js', `const path = require('path')\nfunction at(dir) { return path.join(__dirname, dir) }\nmodule.exports = { chainWebpack: (config) => {\n config.resolve.alias\n   .set('@', at('src'))\n   .set('assets', at('src/assets'))\n   .delete('x')\n   .set('parts', at('src/parts'))\n } }`, { ways: [['@', 'src'], ['assets', 'src/assets'], ['parts', 'src/parts']] }],
    ['vite.config.ts', `export default defineConfig({ resolve: { alias: [{ find: '@', replacement: fileURLToPath(new URL('./src', import.meta.url)) }, { find: /^~ui\\/(.*)$/, replacement: path.resolve(__dirname, '../ui/src') + '/$1' }, { find: /^(a|b)$/, replacement: 'x' }, { replacement: '/src/shared', find: 'shared' }] } })`, { ways: [['@', './src'], ['~ui/', '../ui/src/'], ['shared', '/src/shared']] }],
    ['webpack.common.js', `module.exports = { resolve: { modules: [path.resolve(__dirname, 'app'), 'node_modules'], alias: { Utilities: path.resolve(__dirname, 'src/utilities/'), unknown: path.join(paths.appSrc, 'x') } } }`, { ways: [['Utilities', 'src/utilities/']], folders: ['app'] }],
    ['svelte.config.js', `// alias: { $no: 'no' }\nconst config = { kit: { adapter: adapter(), alias: { $parts: 'src/parts', '$db/*': './src/server/db/*' } } }`, { ways: [['$parts', 'src/parts'], ['$db/*', './src/server/db/*']] }],
    ['next.config.mjs', `export default { webpack: (config) => { config.resolve.alias['@core'] = path.join(__dirname, 'packages/core/src'); config.resolve.alias.ui = path.join(__dirname, 'ui'); return config } }`, { ways: [['@core', 'packages/core/src'], ['ui', 'ui']] }],
    ['.babelrc', `{ "plugins": [["module-resolver", { "root": ["./src"], "alias": { "@app": "./src/app" } }]] }`, { ways: [['@app', './src/app']] }],
    ['vitest.config.ts', `const aliases: Record<string, string> = { '@/': \`\${root}/\` }\nconst root = path.resolve(__dirname, 'app/js')`, { ways: [['@/', 'app/js/']] }],
  ])('of a bundler are its short ways: %s', (path, text, said) => {
    expect(isManifest(path)).toBe(true)
    expect(manifestOf(path, text)).toEqual({ kind: 'bundler', ...said })
  })
  it('of a bundler without any says nothing', () => {
    expect(manifestOf('vite.config.ts', 'export default defineConfig({ plugins: [react()] })')).toBeNull()
    for (const text of ['alias: {', "alias.set('@', ", "alias['@'] =", 'alias: [{ find: /', 'modules: [']) expect(() => manifestOf('webpack.config.js', text)).not.toThrow()
  })
  it('of a compose file tells the containers, what they are made of and what they wait for', () => {
    const said = manifestOf('compose.yaml', `services:\n  web:\n    build: ./web\n    depends_on: [api]\n  api:\n    build:\n      context: ./api\n    depends_on:\n      db:\n        condition: service_healthy\n  db:\n    image: postgres:16\nvolumes:\n  data:\n`)
    expect(said.services).toEqual({ web: { build: './web', after: ['api'] }, api: { build: './api', after: ['db'] }, db: { image: 'postgres:16', after: [] } })
  })
  it('that is broken, or no manifest at all, says nothing', () => {
    expect(manifestOf('package.json', '{ no')).toBeNull()
    expect(manifestOf('package.json', '[]')).toMatchObject({ name: '' })
    expect(manifestOf('src/a.js', 'x')).toBeNull()
    for (const path of ['package.json', 'tsconfig.json', 'go.mod', 'Cargo.toml', 'compose.yml', 'pom.xml', 'Gemfile', 'README.md']) for (const text of ['', '\0', 'a:\n - b\n  c: d', '[[', '<x']) expect(() => manifestOf(path, text)).not.toThrow()
  })
})

describe('a README', () => {
  it('says what the project is in its first plain sentence', () => {
    expect(readme(`# Shop\n\n[![CI](x.svg)](y)\n\n<p align="center">Hi</p>\n\n**Shop** sells things to [people](x). It also ships them.\n`)).toBe('Shop sells things to people.')
    expect(readme(`# Shop\n\n- a list\n- of things\n\n\`\`\`\nnpm install the whole thing\n\`\`\`\n`)).toBe('')
  })
})

describe('what a paper says of the folders it names', () => {
  const said = (text) => Object.fromEntries(Object.entries(listed(text)).map(([path, [line, words]]) => [path, `${line}: ${words}`]))

  it('in a list, a table and under a heading', () => {
    expect(
      said(`# Shop

- \`apps/web\`: the shop itself, with <b>all</b> its pages. Written in Lit.
- **[services/api](./services/api)** - answers the shop, and goes on
  over the next line
* ./tools/ – scripts [we](x) run by hand
- \`web\`: the pages of it
1. [client](packages/client) = how the pages ask

| Folder | What it is | Who |
|---|---|---|
| \`internal/server\` | the HTTP server | Ada |

## \`crates/parser\`

Turns text into a tree.
It never fails.
`),
    ).toEqual({
      'apps/web': '3: The shop itself, with all its pages.',
      'services/api': '4: Answers the shop, and goes on over the next line',
      tools: '6: Scripts we run by hand',
      web: '7: The pages of it',
      client: '8: How the pages ask',
      'internal/server': '12: The HTTP server',
      'crates/parser': '14: Turns text into a tree.',
    })
  })
  it('beside a drawn tree', () => {
    expect(
      said("```\nshop/\n├── apps/\n│   ├── web/        # the shop itself\n│   └── office/     # where orders are looked after\n├── Makefile\n└── tools/  - by hand\n```\n\n```sh\nsrc/\n  lib/      // small helpers\n  main.ts   the way in\nnpm run build   # makes it\n```\n"),
    ).toEqual({ 'shop/apps/web': '4: The shop itself', 'shop/apps/office': '5: Where orders are looked after', 'shop/tools': '7: By hand', 'src/lib': '12: Small helpers', 'src/main.ts': '13: The way in' })
  })
  it('over several lines of a tree, with code left as it is', () => {
    expect(said('```\n├── build.py     wraps the pages in `<main>`, checks\n│                their links\n├── __init__.py  # what it is called\n│                # from outside\n└── site/        the pages\n```\n')).toEqual({ 'build.py': '2: Wraps the pages in <main>, checks their links', '__init__.py': '4: What it is called from outside', site: '6: The pages' })
    expect(said('- `a/__main__.py`: gives __all__ its `<head>` and <b>more</b>\n')).toEqual({ 'a/__main__.py': '1: Gives all its <head> and more' })
  })
  it('and not of what only looks like one', () => {
    expect(said('- **docs**: documentation only changes\n- `test`: adding tests that were missing\n- Note: read this first\n- see https://example.invalid/x: it helps\n- `apps/web`\n- a/b: short\n\nSome words - and more of them.\n')).toEqual({})
    expect(said(`${'- `a/b`: the same thing twice over\n'.repeat(3)}`)).toEqual({ 'a/b': '1: The same thing twice over' })
  })
  it('however long the paper is', () => {
    const long = Array.from({ length: 30_000 }, (_, i) => `- \`a/b${i}\`: words that say what it is for`).join('\n')
    const start = performance.now()
    expect(Object.keys(listed(long)).length).toBe(400)
    listed(`${'├── '.repeat(5000)}x`)
    listed(`- ${'a/'.repeat(20_000)}`)
    listed(`\`\`\`\n${' '.repeat(50_000)}x${'-'.repeat(50_000)}\n\`\`\``)
    expect(performance.now() - start).toBeLessThan(1500)
  })
})
