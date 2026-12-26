# patch.py CHECKOUT: SVG Studio in this checkout notes what its small model does (note.js). For the trial only.
import pathlib, shutil, sys
here = pathlib.Path(__file__).parent
svg = pathlib.Path(sys.argv[1]) / 'dash/internal/extensions/builtin/svg'

def sub(name, pairs):
    path = svg / name
    text = path.read_text()
    for old, new in pairs:
        assert text.count(old) == 1, (name, old, text.count(old))
        text = text.replace(old, new)
    path.write_text(text)

shutil.copy(here / 'note.js', svg / 'model/note.js')
sub('background.js', [("import { Door } from './model/door.js'\n", "import './model/note.js'\nimport { Door } from './model/door.js'\n")])
sub('model/open.js', [
    ("  const spelling = new Spelling(", "  note('reads', size)\n  const spelling = new Spelling("),
    ("  const parts = {}\n  const close", "  note('the engine is read')\n  const parts = {}\n  const close"),
    ("        ...(name !== 'see' && { preferredOutputLocation: 'gpu-buffer' }),\n      })\n", "        ...(name !== 'see' && { preferredOutputLocation: 'gpu-buffer' }),\n      })\n      note(name, 'is open', globalThis.card?.())\n"),
    ("  } catch (error) {\n    await close()", "  } catch (error) {\n    note('open failed', String(error?.stack ?? error).slice(0, 900), globalThis.card?.())\n    await close()"),
])
sub('model/writer.js', [
    ("    const known = await parts.know.run(", "    note('it ran over the picture', globalThis.card?.())\n    const known = await parts.know.run("),
    ("      const pieces = await features.getData()\n", "      note('what it is asked is known')\n      const pieces = await features.getData()\n      note('it saw the picture', features.dims, [...pieces.slice(0, 6)].map((n) => n.toFixed(4)), `${pieces.findIndex((n) => Number.isNaN(n))} is the first that is no number`, globalThis.card?.())\n"),
    ("        from = to\n", "        from = to\n        note('it has read', to, globalThis.card?.())\n"),
    ("        yield token\n", "        this.many = (this.many ?? 0) + 1\n        if (this.many < 4 || this.many % 50 === 0) note('token', this.many, token, globalThis.card?.())\n        yield token\n"),
])
sub('model/room.js', [
    ("      // What failed on the card may have left it in any state: next time it begins anew.\n", "      note('work failed', String(error?.stack ?? error).slice(0, 900), globalThis.card?.())\n      // What failed on the card may have left it in any state: next time it begins anew.\n"),
])
print('patched')
