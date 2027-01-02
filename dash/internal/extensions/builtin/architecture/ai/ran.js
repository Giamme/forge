// ran.js: the tool that tells which lines the tests ran, by the coverage reports of the project's own test tools: of the
// project or a part of it, and of what a run, a branch or two versions bring.
import { barest, percent, rangeWords, shareOf } from '../map/covered.js'
import { many } from '../map/names.js'
import { nameOf } from '../map/words.js'
import { runsIn } from '../read/coverage.js'
import { ago } from '../view/words.js'
import { compares, cut, quoted } from './answer.js'
import { atlasAt, comparisonOf, pairOf, partOf } from './ask.js'

const NONE = 'There is no coverage report here, so nobody knows which lines the tests ran. Run them with coverage once (vitest run --coverage --coverage.reporter=lcov, jest --coverage, go test -coverprofile=coverage.out ./..., pytest --cov --cov-report=xml, and so on) and leave the report in the project, ignored by git or not. The map reads lcov, Istanbul, Cobertura, coverage.py, JaCoCo, Go, Clover and SimpleCov.'
const FEW = 12

const figures = (own) => `${percent(own)}%, ${own.covered.toLocaleString('en')} of ${many(own.total, 'line')}${own.files > 1 ? ` in ${own.known.toLocaleString('en')} of ${many(own.files, 'file')}` : ''}${own.stale ? `; ${many(own.stale, 'file')} changed since, not counted` : ''}`

// bareWords says which lines a comparison brings that no test ran; '' where the reports know of none that changed.
export function bareWords({ files, lines, told, unknown }, { most = 30 } = {}) {
  const out = []
  if (lines) out.push(`No test ran ${lines} of the ${many(told, 'changed line')} that the reports tell of:`, ...files.slice(0, most).map(({ path, runs }) => `- ${path}:${rangeWords(runs, 12)}`), ...(files.length > most ? [`- and ${files.length - most} more files`] : []))
  else if (told) out.push(`The tests ran all ${many(told, 'changed line')} that the reports tell of.`)
  if (unknown.length) out.push(`${told ? 'Not known is' : 'The reports say nothing of what changed:'} ${told ? 'what the tests ran of ' : ''}${unknown.slice(0, 8).join(', ')}${unknown.length > 8 ? ` and ${unknown.length - 8} more` : ''}: ${unknown.length === 1 ? 'it is' : 'they are'} in no report, or changed after the tests ran. Run the tests with coverage again.`)
  return out.join('\n')
}

const sourceWords = ({ reports, large }) => `By ${reports.map(({ path, files, seen, strange }) => `${path} (${many(files, 'file')}, first seen ${ago(seen / 1000)}${strange ? `; ${strange} of its files are not in the project` : ''})`).join(', ')}.${large.length ? ` ${large.join(', ')} is more than the app reads at once: have the tests write lcov too.` : ''}`

export function ranFor(desks) {
  return {
    coverage: ({ path = '', ...asked }, call) =>
      desks.at(call, async (desk, project) => {
        if (compares(asked)) {
          const pair = await pairOf(desk, call, asked)
          const { atlas, compare } = await comparisonOf(desk, project, pair)
          const covered = await desk.covered(compare.after)
          if (!covered) return NONE
          return cut(`${quoted(compare.title)}. ${bareWords(await desk.bare(atlas, compare)) || 'It changes no line that a test could run.'}\n\n${sourceWords(covered)}`, 'Compare one task of it.')
        }
        const atlas = await atlasAt(desk, project)
        const covered = await desk.covered(atlas.after)
        if (!covered) return NONE
        const id = partOf(atlas, path)
        const own = shareOf(atlas, covered, id)
        if (!own) throw new Error('Tests run the project’s own code: name a folder or a file.')
        const name = id === '' ? project.name : nameOf(atlas, id)
        if (atlas.get(id).kind === 'file') {
          const lines = covered.files.get(id)?.lines
          if (!own.known) return `${own.stale ? `${name} changed since the tests ran, so its lines are not known. Run them with coverage again.` : `No report tells of ${name}: no test loads it, or it was left out of the coverage.`} ${sourceWords(covered)}`
          const bare = [...(lines ?? [])].filter(([, ran]) => !ran).map(([line]) => line)
          return `Tests ran ${figures(own)} of ${name}.${bare.length ? ` Not run: lines ${rangeWords(runsIn(bare), 40)}.` : ''}\n\n${sourceWords(covered)}`
        }
        const rows = atlas
          .get(id)
          .parts.map((one) => [one, shareOf(atlas, covered, one)])
          .filter(([, share]) => share?.total || share?.stale)
          .sort(([, a], [, b]) => b.total - b.covered - (a.total - a.covered))
        const least = barest(atlas, covered, id).map((one) => ({ ...one, users: new Set(atlas.linksOf(one.id, 'to').map((link) => link.from)).size }))
        // What many use and no test runs is where a mistake is felt the most.
        const felt = least.filter(({ users, total, covered: ran }) => users > 2 && ran / total < 0.5).sort((a, b) => b.users * b.missed - a.users * a.missed)
        return cut(
          [
            `Tests ran ${figures(own)} of ${name}.`,
            rows.length ? `## Its parts, those with the most left out first\n${rows.slice(0, 40).map(([one, share]) => `- ${nameOf(atlas, one)}: ${figures(share)}`).join('\n')}` : '',
            least.length ? `## Files with the most lines no test ran\n${least.slice(0, FEW).map(({ id: one, missed, total }) => `- ${one}: ${missed} of ${total}`).join('\n')}` : 'The tests ran every line that the reports tell of.',
            felt.length ? `## Used by many, and hardly run\n${felt.slice(0, FEW).map(({ id: one, users, covered: ran, total }) => `- ${one}: used by ${many(users, 'file')}, ${percent({ covered: ran, total })}%`).join('\n')}` : '',
            sourceWords(covered),
          ].filter(Boolean).join('\n\n'),
          'Ask for one folder, by path.',
        )
      }),
  }
}
