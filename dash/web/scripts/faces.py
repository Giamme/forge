# Writes extensions/model/vendor/faces.js: the typefaces that Model presses on bodies and makes bodies of, as outlines in
# text. They are outlines and not fonts, so that a word on a model looks the same on every computer, in a worker and
# without a browser as well.
#
# Run it by hand when a face is added or updated, with fonttools installed, on the files of Google Fonts' repository
# (ofl/<name>/, all SIL Open Font License 1.1):
#   python3 scripts/faces.py <folder with the .ttf files that FACES names>
#
# A face has a plain name of its own here, as some of their authors keep the names of theirs for what they made themselves.
import json
import os
import sys

from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.qu2cu import quadratic_to_curves
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "extensions", "model", "vendor", "faces.js")
# name here: its file, the axes of one that has them, and what it is
FACES = {
    "block": ("Barlow-SemiBold.ttf", None, "Barlow Semi-Bold"),
    "narrow": ("BarlowCondensed-SemiBold.ttf", None, "Barlow Condensed Semi-Bold"),
    "wide": ("Michroma-Regular.ttf", None, "Michroma"),
    "mono": ("B612Mono-Regular.ttf", None, "B612 Mono"),
    "stencil": ("SairaStencilOne-Regular.ttf", None, "Saira Stencil One"),
    "old stencil": ("StardosStencil-Bold.ttf", None, "Stardos Stencil Bold"),
    "serif": ("LibreCaslonText[wght].ttf", {"wght": 600}, "Libre Caslon Text, weight 600"),
    "slab": ("Rokkitt[wght].ttf", {"wght": 700}, "Rokkitt Bold"),
    "script": ("Yesteryear-Regular.ttf", None, "Yesteryear"),
}
WANTED = [
    *range(0x21, 0x7F),
    *(c for c in range(0xA1, 0x180) if c not in (0xAD, 0xAA, 0xBA, 0x149, 0x17F)),
    *map(ord, "–—‘’‚“”„•…‹›€™№←↑→↓−≈≤≥Ωπ∆■▲●◆★✓ȘșȚț"),
]
WITHOUT = {"wide": "€"}  # letters that a face has only a stand-in for
PAIRED = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789.,-'’:/"
LEAST = 15  # thousandths of an em: what is kerned by less is left as it is
NEAR = 0.8  # thousandths of an em: how far a curve may lie from the font's own, which have two or three where one does


def number(n):
    return str(int(n))


def joined(numbers):
    # As SVG has them: a minus stands for the gap before it.
    out = ""
    for n in map(number, numbers):
        out += n if not out or n.startswith("-") else " " + n
    return out


def contours(glyphs, name, scale):
    """The outlines of a letter: [(x, y, path)], each path beginning at its own 0 0."""
    pen = DecomposingRecordingPen(glyphs)
    glyphs[name].draw(pen)
    out = []
    at = start = None
    path = ""
    on = lambda p: (round(p[0] * scale), round(p[1] * scale))

    def line(p):
        nonlocal at, path
        dx, dy = p[0] - at[0], p[1] - at[1]
        if dx or dy:
            path += f"h{dx}" if not dy else f"v{dy}" if not dx else "l" + joined((dx, dy))
        at = p

    def curve(letter, *points):
        nonlocal at, path
        path += letter + joined([n for p in points for n in (p[0] - at[0], p[1] - at[1])])
        at = points[-1]

    last = None  # where it is in the font's own numbers
    for verb, points in pen.value:
        if verb == "moveTo":
            at = start = on(points[0])
            path = ""
        elif verb == "lineTo":
            line(on(points[0]))
        elif verb == "qCurveTo":
            if points[-1] is None:  # an outline of nothing but pulling points begins between two of them
                points = [*points[:-1]]
                first = tuple((points[-1][k] + points[0][k]) / 2 for k in (0, 1))
                at = start = on(first)
                points.append(first)
                last = first
            own = [[tuple(n * scale for n in p) for p in (last, *points)]]
            for one in quadratic_to_curves(own, max_err=NEAR, all_cubic=False):
                if len(one) == 4:
                    curve("c", *((round(x), round(y)) for x, y in one[1:]))
                else:
                    pulls = one[1:-1]
                    for i, pull in enumerate(pulls):
                        to = one[-1] if i == len(pulls) - 1 else tuple((pull[k] + pulls[i + 1][k]) / 2 for k in (0, 1))
                        curve("q", *((round(x), round(y)) for x, y in (pull, to)))
        elif verb == "curveTo":
            curve("c", *map(on, points))
        elif verb in ("closePath", "endPath") and path:
            # The line back to where it began goes without saying.
            out.append((*start, path))
        last = points[-1] if points else None
    return out


def kerning(font, scale, letters):
    """What brings two letters nearer to one another: {(left, right): thousandths}."""
    cmap = font.getBestCmap()
    named = {}
    for letter in letters:
        if ord(letter) in cmap:
            named.setdefault(cmap[ord(letter)], letter)
    out = {}
    if "GPOS" in font:
        table = font["GPOS"].table
        wanted = {i for record in table.FeatureList.FeatureRecord if record.FeatureTag == "kern" for i in record.Feature.LookupListIndex}
        for i in sorted(wanted):
            lookup = table.LookupList.Lookup[i]
            seen = set()
            for sub in lookup.SubTable:
                sub = getattr(sub, "ExtSubTable", sub)
                if sub.LookupType != 2:
                    continue
                for n, left in enumerate(sub.Coverage.glyphs):
                    if left not in named:
                        continue
                    if sub.Format == 1:
                        rows = [(r.SecondGlyph, r.Value1) for r in sub.PairSet[n].PairValueRecord]
                    else:
                        record = sub.Class1Record[sub.ClassDef1.classDefs.get(left, 0)].Class2Record
                        rows = [(right, record[sub.ClassDef2.classDefs.get(right, 0)].Value1) for right in named]
                    for right, value in rows:
                        if right not in named or (left, right) in seen:
                            continue
                        by = getattr(value, "XAdvance", 0) or 0
                        if sub.Format == 1 or by:
                            seen.add((left, right))
                        if by:
                            key = (named[left], named[right])
                            out[key] = out.get(key, 0) + by
    elif "kern" in font:
        for (left, right), by in font["kern"].kernTables[0].kernTable.items():
            if left in named and right in named:
                out[(named[left], named[right])] = by
    return {pair: round(by * scale) for pair, by in out.items() if abs(by * scale) >= LEAST}


def faced(name, folder, file, axes, title):
    font = TTFont(os.path.join(folder, file))
    if axes:
        font = instancer.instantiateVariableFont(font, axes)
    scale = 1000 / font["head"].unitsPerEm
    glyphs, cmap = font.getGlyphSet(), font.getBestCmap()
    shapes, letters = {}, {}
    for code in WANTED:
        if code not in cmap or chr(code) in WITHOUT.get(name, ""):
            continue
        own = contours(glyphs, cmap[code], scale)
        if not own:
            continue
        row = [round(glyphs[cmap[code]].width * scale)]
        for x, y, path in own:
            row += [shapes.setdefault(path, len(shapes)), x, y]
        letters[chr(code)] = " ".join(map(number, row))
    pairs = {}
    for (left, right), by in kerning(font, scale, PAIRED).items():
        pairs.setdefault(by, []).append(left + right)
    high = lambda letter: round(max(y for c in [contours(glyphs, cmap[ord(letter)], scale)] for _, y in tops(c)))
    return {
        "of": title,
        "capital": high("H"),
        "small": high("x"),
        "space": round(glyphs[cmap[32]].width * scale),
        "shapes": "|".join(shapes),
        "letters": letters,
        "pairs": {str(by): "".join(sorted(pairs[by])) for by in sorted(pairs)},
    }


def tops(own):
    # The corners of outlines that are made of lines, which H and x are.
    import re

    for x, y, path in own:
        yield x, y
        for letter, numbers in re.findall(r"([a-z])([^a-z]*)", path):
            n = [int(one) for one in re.findall(r"-?\d+", numbers)]
            pairs = [(n[0], 0)] if letter == "h" else [(0, n[0])] if letter == "v" else [(n[i], n[i + 1]) for i in range(0, len(n), 2)]
            for dx, dy in pairs:
                end = (x + dx, y + dy)
                yield end
            x, y = end


HEAD = """// faces.js: typefaces as outlines, for words that are pressed on a body and for bodies made of words.
//
// Written by dash/web/scripts/faces.py out of the faces that it names, all under the SIL Open Font License 1.1. Do not
// edit. THIRD_PARTY_NOTICES.md says whose they are and has the licence.
//
// Each: capital and small are how tall an H and an x are, space is how wide a space is, all in thousandths of an em.
// shapes are outlines as SVG path data that begins at 0 0, with y going up and "|" between them. A letter is how far it
// goes on, and then each of its outlines: which one, and where it begins. pairs are letters that stand nearer to one
// another, or further apart, by so much: two letters each.
export const FACES = """


if __name__ == "__main__":
    folder = sys.argv[1]
    out = {name: faced(name, folder, *one) for name, one in FACES.items()}
    lines = []
    for name, face in out.items():
        own = [f"    {key}: {json.dumps(face[key], ensure_ascii=False)}," for key in ("of", "capital", "small", "space", "shapes")]
        own.append("    letters: {" + ", ".join(f"{json.dumps(letter, ensure_ascii=False)}: {json.dumps(row)}" for letter, row in face["letters"].items()) + "},")
        own.append("    pairs: {" + ", ".join(f"{json.dumps(by)}: {json.dumps(row, ensure_ascii=False)}" for by, row in face["pairs"].items()) + "},")
        lines.append(f"  {json.dumps(name)}: {{\n" + "\n".join(own) + "\n  },")
        print(f"{name:12} {len(face['letters'])} letters, {face['shapes'].count('|') + 1} outlines, {sum(len(row) // 2 for row in face['pairs'].values())} pairs, {sum(map(len, own)) // 1024} KB")
    with open(OUT, "w", encoding="utf-8") as file:
        file.write(HEAD + "{\n" + "\n".join(lines) + "\n}\n")
    print(os.path.normpath(OUT), os.path.getsize(OUT) // 1024, "KB")
