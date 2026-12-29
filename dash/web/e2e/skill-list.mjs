// skill-list.mjs: the skills marketplace of a pass. The app shows forge's list, which is on GitHub, and GitHub does not
// always answer. Forge keeps a copy of the list for an hour: a pass lays one of its own (fixtures/skills-index.json)
// where that copy is. FORGE_SKILLS_INDEX would not do it, since the app hands that on to nothing it starts.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const LAY = `
import json, pathlib, sys, time
scripts, index = sys.argv[1:]
sys.path.insert(0, scripts)
import forge_market
kept = forge_market.cache_file()
kept.parent.mkdir(parents=True, exist_ok=True)
copy = {'url': forge_market.INDEX_URL, 'fetched': time.time(), 'index': pathlib.Path(index).read_text(encoding='utf-8')}
kept.write_text(json.dumps(copy), encoding='utf-8')
`

// ownSkills lays the list for the forge at root and gives the names of its skills. python runs Python with the arguments
// it is given, in the environment of the pass.
export function ownSkills(root, python) {
  const index = join(root, 'dash', 'web', 'e2e', 'fixtures', 'skills-index.json')
  python(['-X', 'utf8', '-I', '-c', LAY, join(root, 'scripts'), index])
  return JSON.parse(readFileSync(index, 'utf8')).skills.map(({ name }) => name)
}
