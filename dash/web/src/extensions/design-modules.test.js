// What a module asks of another has to be there. A browser takes no module that asks for a name that is not, and shows nothing of the
// page; here such a name is undefined, and only what calls it fails. The modules are read and not loaded: vite gives a file of a
// folder that is not the app's own only once another one has asked for it, so what loads would hang on the order of the files.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { expect, it } from 'vitest'

const HOME = resolve(dirname(fileURLToPath(import.meta.url)), '../../../internal/extensions/builtin/design')
const KIT = resolve(HOME, '../../kit')
const placeOf = (file, from) => (from.includes('~kit/') ? join(KIT, from.split('~kit/')[1]) : resolve(dirname(file), from))

const read = new Map()
function linesOf(file) {
  if (!read.has(file)) read.set(file, ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest).statements)
  return read.get(file)
}

const namesIn = (name) => (ts.isIdentifier(name) ? [name.text] : name.elements.flatMap((one) => (one.name ? namesIn(one.name) : [])))
const isGiven = (line) => ts.canHaveModifiers(line) && !!ts.getModifiers(line)?.some(({ kind }) => kind === ts.SyntaxKind.ExportKeyword)

// givesOf are the names that a module gives, with those that it hands on from others.
function givesOf(file) {
  return new Set(linesOf(file).flatMap((line) => {
    if (ts.isExportDeclaration(line)) return line.exportClause?.elements?.map(({ name }) => name.text) ?? [...givesOf(placeOf(file, line.moduleSpecifier.text))]
    if (!isGiven(line)) return []
    return ts.isVariableStatement(line) ? line.declarationList.declarations.flatMap(({ name }) => namesIn(name)) : [line.name.text]
  }))
}

it('asks no module of Design, or of the kit, for a name that it does not give', () => {
  const [lost, asked] = [[], new Set()]
  for (const file of readdirSync(HOME, { recursive: true }).filter((name) => name.endsWith('.js')).map((name) => join(HOME, name))) {
    for (const line of linesOf(file)) {
      if (!ts.isImportDeclaration(line) || !line.moduleSpecifier.text.startsWith('.')) continue
      const at = placeOf(file, line.moduleSpecifier.text)
      if (!existsSync(at)) lost.push(`${relative(HOME, file)}: ${relative(HOME, at)} is not there`)
      const names = existsSync(at) ? (line.importClause?.namedBindings?.elements ?? []) : []
      if (!names.length) continue
      asked.add(at)
      const gives = givesOf(at)
      for (const { name, propertyName } of names) if (!gives.has((propertyName ?? name).text)) lost.push(`${relative(HOME, file)}: ${(propertyName ?? name).text} of ${relative(HOME, at)}`)
    }
  }
  expect(asked.size).toBeGreaterThan(50)
  expect(lost).toEqual([])
})
