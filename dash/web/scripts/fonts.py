# Writes the app's two typefaces, src/theme/fonts/Inter.woff2 and JetBrainsMono.woff2, from the full files of
# Google Fonts' repository (ofl/inter, ofl/jetbrainsmono; both SIL Open Font License 1.1, no reserved name).
# Run it by hand when a face is updated, with fonttools and brotli installed:
#   python3 scripts/fonts.py Inter.ttf JetBrainsMono.ttf
#
# Inter keeps Latin with its accents, punctuation and the signs the app draws; what it lacks (another script, a
# rare sign) comes from the system's font, as before. JetBrains Mono keeps everything, because a terminal draws
# its boxes and blocks with it, but its ligatures: "!=" and "->" stand as they were typed.
import io
import os
import sys

from fontTools.subset import Options, Subsetter
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "src", "theme", "fonts")
# Latin with the accents of Europe and Vietnam, punctuation, prices, arrows, maths, keys (⌘ ⌥ ⇧), shapes, ticks.
LATIN = [(0x20, 0x17F), (0x192, 0x192), (0x1A0, 0x1B0), (0x218, 0x21B), (0x2C6, 0x2DD), (0x300, 0x36F), (0x1EA0, 0x1EF9), (0x2000, 0x20BF), (0x2100, 0x27BF)]


def write(source, name, ranges, features):
    font = TTFont(source)
    # The app uses 400 to 700. The narrowed font is read afresh: the subsetter loads its tables as it needs them.
    narrowed = io.BytesIO()
    instancer.instantiateVariableFont(font, {"wght": (400, 700)}).save(narrowed)
    font = TTFont(narrowed)
    options = Options()
    options.layout_features = features
    options.flavor = "woff2"
    options.notdef_outline = True
    options.name_IDs = [0, 1, 2, 3, 4, 5, 6, 13, 14]
    subset = Subsetter(options)
    subset.populate(unicodes=[c for a, b in ranges for c in range(a, b + 1)] if ranges else list(font.getBestCmap()))
    subset.subset(font)
    font.flavor = "woff2"
    path = os.path.normpath(os.path.join(OUT, name))
    font.save(path)
    print(path, os.path.getsize(path), "bytes,", len(font.getBestCmap()), "characters")


if __name__ == "__main__":
    inter, mono = sys.argv[1:3]
    os.makedirs(OUT, exist_ok=True)
    write(inter, "Inter.woff2", LATIN, ["kern", "mark", "mkmk", "ccmp", "locl", "calt", "case", "tnum", "zero", "ss03", "cv11"])
    write(mono, "JetBrainsMono.woff2", None, ["kern", "mark", "mkmk", "ccmp", "locl", "zero"])
