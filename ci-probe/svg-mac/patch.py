# patch.py CHECKOUT: SVG Studio in this checkout notes what its small model does (note.js). For the trial only.
import pathlib, shutil, sys
here = pathlib.Path(__file__).parent
svg = pathlib.Path(sys.argv[1]) / 'dash/internal/extensions/builtin/svg'
kit = pathlib.Path(sys.argv[1]) / 'dash/internal/extensions/kit'

def sub(path, pairs):
    text = path.read_text()
    for old, new in pairs:
        assert text.count(old) == 1, (path.name, old, text.count(old))
        text = text.replace(old, new)
    path.write_text(text)

shutil.copy(here / 'note.js', svg / 'model/note.js')
eye = (here / 'with-eye').exists()
if eye:
    for name in ('synth.json', 'eye-A.bin', 'eye-B.bin', 'eye-C.bin', 'eye-D.bin'):
        shutil.copy(here / name, svg / 'model' / name)
# A tool's call may take half an hour here: what a drawing takes on this slow computer is not what is asked.
sub(svg / 'ai/tools.js', [('const PATIENCE = 560_000 ', 'const PATIENCE = 1_760_000 ')])
sub(svg / 'forge-extension.json', [('"timeout": 600', '"timeout": 1800')])
schema = kit.parent / 'schema.json'
schema.write_text(schema.read_text().replace('"minimum": 1, "maximum": 600 }', '"minimum": 1, "maximum": 3600 }'))
sub(svg / 'model/see.js', [
    ("  return planesOf(to.getImageData(0, 0, SIDE, SIDE).data)\n", "  const { data } = to.getImageData(0, 0, SIDE, SIDE)\n  globalThis.lookedAt?.(data, bitmap)\n  return planesOf(data)\n"),
])
sub(svg / 'background.js', [("import { Door } from './model/door.js'\n", "import './model/note.js'\nimport { Door } from './model/door.js'\n")])
sub(svg / 'model/open.js', [
    ("  const spelling = new Spelling(", "  note('reads')\n  const spelling = new Spelling("),
    ("      this.card ??= new Card(this.ort.env.webgpu.device, 'SVG Studio')\n", "      this.card ??= new Card(this.ort.env.webgpu.device, 'SVG Studio')\n      note(name, 'is open', globalThis.card?.())\n"),
    ("      seen = { mark, pieces }\n", "      seen = { mark, pieces }\n      note('it saw the picture', pieces.length, [...pieces.slice(0, 6)].map((n) => n.toFixed(4)), `${pieces.findIndex((n) => Number.isNaN(n))} is the first that is no number`, globalThis.card?.())\n"),
])
# With the eyes: first each of them is tried, then the studio's own draws.
if eye: sub(svg / 'model/open.js', [
    ("      const file = await this.bytes(FILES[name], at)\n", "      if (name === 'see') await globalThis.tryEyes?.(this.ort, () => this.bytes(FILES[name] + WEIGHTS, () => {}))\n      const file = await this.bytes(FILES[name], at)\n"),
])
sub(svg / 'model/writer.js', [
    ("[1, 3, SIDE, SIDE]) }))\n", "[1, 3, SIDE, SIDE]) }, ['image_features']))\n"),
    ("        from = to\n", "        from = to\n        note('it has read', to, globalThis.card?.())\n"),
    ("        yield token\n", "        this.many = (this.many ?? 0) + 1\n        if (this.many < 4 || this.many % 50 === 0) note('token', this.many, token, globalThis.card?.())\n        yield token\n"),
])
sub(svg / 'model/room.js', [
    ("        text += spell(token)\n", "        text += spell(token)\n        globalThis.wrote?.(text)\n"),
    ("      throw inWords(error, gone)\n", "      note('work failed', String(error?.stack ?? error).slice(0, 900), `gone ${gone}`, globalThis.card?.())\n      throw inWords(error, gone)\n"),
])
sub(kit / 'portions.js', [
    ("      const done = this.clock()\n", "      const done = this.clock()\n      const w = (globalThis.waits ??= { portions: 0, longest: 0 })\n      w.portions++\n      w.longest = Math.max(w.longest, done - since)\n"),
])
sub(kit / 'card.js', [
    ("  setTimeout(load, ANSWERED)", "  globalThis.note?.('the page is loaded again soon')\n  setTimeout(load, ANSWERED)") if "\n  setTimeout(load, ANSWERED)" in (kit / 'card.js').read_text() else ("  if (had) setTimeout(load, ANSWERED)\n", "  globalThis.note?.('no card for this page', `it had one: ${had}`)\n  if (had) setTimeout(load, ANSWERED)\n"),
])
# Imagine: its background page notes the same, and how far its model is.
imagine = pathlib.Path(sys.argv[1]) / 'dash/extensions/imagine'
if imagine.exists():
    shutil.copy(here / 'note.js', imagine / 'engine/note.js')
    sub(imagine / 'background.js', [("import { Desk } from './~kit/desk.js'\n", "import './engine/note.js'\nimport { Desk } from './~kit/desk.js'\n")])
    sub(imagine / 'forge-extension.json', [('"changes": "document",\n      "timeout": 600', '"changes": "document",\n      "timeout": 1800')])
    sub(imagine / 'engine/bonsai.js', [
        ("    this.halves[half] = await this.card.during(comes)\n", "    note('reads', half)\n    this.halves[half] = await this.card.during(comes)\n    note(half, 'is on the card', globalThis.card?.())\n"),
        ("    await sweep.over()\n  }\n", "    await sweep.over()\n    note(half, 'swept', globalThis.card?.())\n  }\n"),
        ("      if (signal?.aborted) states.destroy()", "      note('it has read the words', globalThis.card?.())\n      if (signal?.aborted) states.destroy()"),
        ("        if (signal?.aborted) return\n        step = before + 1\n", "        if (signal?.aborted) return\n        step = before + 1\n        note('step', step, globalThis.card?.())\n"),
        ("    const { images } = await card.during(drawing)\n", "    const { images } = await card.during(drawing)\n    note('drawn', globalThis.card?.())\n"),
        ("      } catch (error) {\n        if (how.signal?.aborted", "      } catch (error) {\n        note('work failed', String(error?.stack ?? error).slice(0, 900), globalThis.card?.())\n        if (how.signal?.aborted"),
    ])
print('patched')
