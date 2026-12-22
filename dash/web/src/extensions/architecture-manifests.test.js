// What Architecture takes from the files that describe a project's packages.
import { describe, expect, it } from 'vitest'
import { isManifest, json, manifestOf, readme, toml, yaml } from '../../../internal/extensions/builtin/architecture/read/manifests.js'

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
    ['Cargo.toml', `[package]\nname = "shop-core"\ndescription = "Core"\n[dependencies]\nserde = { version = "1.0" }\nutil = { path = "../util" }\n[dev-dependencies]\nrstest = "0.18"\n[lib]\npath = "src/core.rs"`, { kind: 'cargo', name: 'shop-core', about: 'Core', needs: { serde: '1.0', util: 'path:../util' }, dev: ['rstest'], at: 'src/core.rs' }],
    ['pyproject.toml', `[project]\nname = "shop"\ndescription = "A shop"\ndependencies = [\n  "fastapi>=0.100",\n  "sqlalchemy[asyncio]~=2.0",\n]`, { kind: 'py', name: 'shop', about: 'A shop', needs: { fastapi: '>=0.100', sqlalchemy: '~=2.0' } }],
    ['setup.py', `setup(name='old', description="An old one", install_requires=['requests>=2', "six"])`, { kind: 'py', name: 'old', about: 'An old one', needs: { requests: '>=2', six: '*' } }],
    ['requirements.txt', `# hi\nflask==2.0\n-r other.txt`, { kind: 'py', name: '', about: '', needs: { flask: '==2.0' } }],
    ['composer.json', `{ "name": "a/shop", "autoload": { "psr-4": { "App\\\\": "src/" } }, "require": { "php": ">=8", "stripe/stripe-php": "*" } }`, { kind: 'php', name: 'a/shop', about: '', needs: { 'stripe/stripe-php': '*' }, roots: { 'App\\': 'src/' } }],
    ['pubspec.yaml', `name: shop\ndescription: An app\ndependencies:\n  flutter:\n    sdk: flutter\n  http: ^1.0.0`, { kind: 'dart', name: 'shop', about: 'An app', needs: { flutter: '*', http: '^1.0.0' } }],
    ['App.csproj', `<Project><ItemGroup><PackageReference Include="Dapper" Version="2.0"/><ProjectReference Include="..\\Core\\Core.csproj" /></ItemGroup></Project>`, { kind: 'cs', name: '', about: '', needs: { Dapper: '2.0' }, uses: ['../Core/Core.csproj'] }],
    ['mix.exs', `def project, do: [app: :shop, description: "A shop"]\ndefp deps, do: [{:phoenix, "~> 1.7"}]`, { kind: 'ex', name: 'shop', about: 'A shop', needs: { phoenix: '~> 1.7' } }],
    ['Package.swift', `let package = Package(name: "Shop", targets: [\n  .target(name: "Core", dependencies: []),\n  .executableTarget(name: "App", dependencies: ["Core"], path: "Apps/App"),\n])`, { kind: 'swift', name: 'Shop', about: '', needs: {}, targets: { Core: '', App: 'Apps/App' } }],
    ['pom.xml', `<project><parent><artifactId>up</artifactId></parent><artifactId>shop</artifactId><dependencies><dependency><groupId>org.a</groupId><artifactId>b</artifactId><version>1</version></dependency><dependency><groupId>t</groupId><artifactId>t</artifactId><scope>test</scope></dependency></dependencies></project>`, { kind: 'jvm', name: 'shop', about: '', needs: { 'org.a:b': '1' } }],
    ['build.gradle.kts', `dependencies {\n  implementation("org.postgresql:postgresql:42.7")\n  // implementation("no:no:1")\n}`, { kind: 'jvm', name: '', about: '', needs: { 'org.postgresql:postgresql': '42.7' } }],
    ['Gemfile', `gem 'rails', '~> 7.0'\n# gem 'nope'\ngem "pg"`, { kind: 'ruby', name: '', about: '', needs: { rails: '~> 7.0', pg: '*' } }],
  ])('of %s', (path, text, said) => {
    expect(isManifest(path)).toBe(true)
    expect(manifestOf(path, text)).toEqual(said)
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
