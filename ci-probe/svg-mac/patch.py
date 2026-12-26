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
for name in ('synth.json', 'eye.bin'):
    shutil.copy(here / name, svg / 'model' / name)
sub(svg / 'model/see.js', [
    ("  return planesOf(to.getImageData(0, 0, SIDE, SIDE).data)\n", "  const { data } = to.getImageData(0, 0, SIDE, SIDE)\n  globalThis.lookedAt?.(data, bitmap)\n  return planesOf(data)\n"),
])
sub(svg / 'background.js', [("import { Door } from './model/door.js'\n", "import './model/note.js'\nimport { Door } from './model/door.js'\n")])
sub(svg / 'model/open.js', [
    ("  const spelling = new Spelling(", "  note('reads')\n  const spelling = new Spelling("),
    ("      this.card ??= new Card(this.ort.env.webgpu.device, 'SVG Studio')\n", "      this.card ??= new Card(this.ort.env.webgpu.device, 'SVG Studio')\n      note(name, 'is open', globalThis.card?.())\n"),
    ("      const leave = () => parts.card.skip(1)\n", "      await globalThis.checkEye?.(ort, see)\n      const leave = () => parts.card.skip(1)\n"),
    ("      seen = { mark, pieces }\n", "      seen = { mark, pieces }\n      note('it saw the picture', pieces.length, [...pieces.slice(0, 6)].map((n) => n.toFixed(4)), `${pieces.findIndex((n) => Number.isNaN(n))} is the first that is no number`, globalThis.card?.())\n"),
])
sub(svg / 'model/open.js', [
    ("      const graph = await this.bytes(FILES[name], at)\n", "      const graph = name === 'see' ? new Uint8Array(await (await fetch(new URL('./eye.bin', import.meta.url))).arrayBuffer()) : await this.bytes(FILES[name], at)\n"),
])
sub(svg / 'model/writer.js', [
    ("[1, 3, SIDE, SIDE]) }))\n", "[1, 3, SIDE, SIDE]) }, ['image_features']))\n"),
    ("        from = to\n", "        from = to\n        note('it has read', to, globalThis.card?.())\n"),
    ("        yield token\n", "        this.many = (this.many ?? 0) + 1\n        if (this.many < 4 || this.many % 50 === 0) note('token', this.many, token, globalThis.card?.())\n        yield token\n"),
])
sub(svg / 'model/room.js', [
    ("      throw inWords(error, gone)\n", "      note('work failed', String(error?.stack ?? error).slice(0, 900), `gone ${gone}`, globalThis.card?.())\n      throw inWords(error, gone)\n"),
])
sub(kit / 'portions.js', [
    ("      const done = this.clock()\n", "      const done = this.clock()\n      const w = (globalThis.waits ??= { portions: 0, longest: 0 })\n      w.portions++\n      w.longest = Math.max(w.longest, done - since)\n"),
])
sub(kit / 'card.js', [
    ("  setTimeout(load, ANSWERED)", "  globalThis.note?.('the page is loaded again soon')\n  setTimeout(load, ANSWERED)") if "\n  setTimeout(load, ANSWERED)" in (kit / 'card.js').read_text() else ("  if (had) setTimeout(load, ANSWERED)\n", "  globalThis.note?.('no card for this page', `it had one: ${had}`)\n  if (had) setTimeout(load, ANSWERED)\n"),
])
print('patched')
