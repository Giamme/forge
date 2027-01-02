# Writes extensions/model/vendor/people.js: the body of a human being that Model's shape "person" is made from, with what changes its
# form: wide and narrow heads, long noses, old and young, a smile. It is out of the base mesh and the targets of MakeHuman, which its
# authors gave away under CC0 1.0 (LICENSE.ASSETS.md there); nothing of its program is in it.
#
# Run it by hand when a form is added, with numpy installed, on the folder makehuman/data of
# https://github.com/makehumancommunity/makehuman:
#   python3 scripts/people.py <that folder>
#
# The mesh is the same on both sides, so only its middle and its left are kept: a point is a number below MIDDLE, one of the left side
# after these, and what is right has the number of its left one and so many more. All lengths are in tenths of a millimetre of a
# person about 1.66 m tall. A form that moves one side only, as that of an ear, has its other one by the same rule.
import base64
import json
import os
import sys
import zlib

import numpy as np

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "extensions", "model", "vendor", "people.js")
UNIT = 1000  # of a decimetre, which is what the mesh is in
BODY = 13380  # points of the body itself, which come first in the file
EYE, TEETH, TONGUE = "helper-l-eye", ("helper-upper-teeth", "helper-lower-teeth"), "helper-tongue"

# What a form is called here: the target that is it below 0, and the one above.
FORMS = {
    "head wide": "head/head-scale-horiz-*", "head tall": "head/head-scale-vert-*", "head deep": "head/head-scale-depth-*",
    "head fat": "head/head-fat-*", "head old": "head/head-age-*", "head angular": ("head/head-round", "head/head-square"),
    "head oval": (None, "head/head-oval"), "head long": (None, "head/head-rectangular"), "head diamond": (None, "head/head-diamond"),
    "head pointed": ("head/head-triangular", "head/head-invertedtriangular"), "head back": "head/head-back-scale-depth-*",
    "forehead tall": "forehead/forehead-scale-vert-*", "forehead round": "forehead/forehead-nubian-*", "forehead forward": "forehead/forehead-trans-backward|forward",
    "temples full": "forehead/forehead-temple-*",
    "brows forward": "eyebrows/eyebrows-trans-backward|forward", "brows high": "eyebrows/eyebrows-trans-down|up", "brows slanted": "eyebrows/eyebrows-angle-up|down",
    "eyes large": "eyes/l-eye-scale-*", "eyes high": "eyes/l-eye-trans-down|up", "eyes apart": "eyes/l-eye-trans-in|out",
    "eyes open": "eyes/l-eye-height2-*", "eyes open inside": "eyes/l-eye-height1-*", "eyes open outside": "eyes/l-eye-height3-*",
    "eye inner corners high": "eyes/l-eye-corner1-down|up", "eye outer corners high": "eyes/l-eye-corner2-down|up",
    "eyes forward": "eyes/l-eye-push1-in|out", "eye sockets full": "eyes/l-eye-push2-in|out",
    "lid folds low": "eyes/l-eye-eyefold-up|down", "lid folds full": "eyes/l-eye-eyefold-concave|convex", "lid folds slanted": "eyes/l-eye-eyefold-angle-up|down",
    "eye inner folds": "eyes/l-eye-epicanthus-out|in", "eye bags": "eyes/l-eye-bag-*", "eye bags out": "eyes/l-eye-bag-in|out", "eye bags tall": "eyes/l-eye-bag-height-*",
    "cheek bones": "cheek/l-cheek-bones-*", "cheeks full": "cheek/l-cheek-volume-*", "cheeks inner": "cheek/l-cheek-inner-*", "cheeks high": "cheek/l-cheek-trans-down|up",
    "nose long": "nose/nose-scale-vert-*", "nose wide": "nose/nose-scale-horiz-*", "nose out": "nose/nose-scale-depth-*", "nose high": "nose/nose-trans-down|up",
    "nose forward": "nose/nose-trans-backward|forward", "nose hump": "nose/nose-hump-*", "nose straight to the brow": "nose/nose-greek-*",
    "nose hooked": "nose/nose-curve-concave|convex", "nose tip high": "nose/nose-point-down|up", "nose tip wide": "nose/nose-point-width-*",
    "nose base high": "nose/nose-base-down|up", "nose bridge wide": "nose/nose-width1-*", "nose middle wide": "nose/nose-width2-*", "nose wings wide": "nose/nose-width3-*",
    "nostrils wide": "nose/nose-nostrils-width-*", "nostrils high": "nose/nose-nostrils-angle-down|up", "nostrils flared": "nose/nose-flaring-*",
    "nose full": "nose/nose-volume-*", "nose flat": "nose/nose-compression-uncompress|compress", "nose septum low": "nose/nose-septumangle-*",
    "mouth wide": "mouth/mouth-scale-horiz-*", "mouth tall": "mouth/mouth-scale-vert-*", "mouth out": "mouth/mouth-scale-depth-*", "mouth high": "mouth/mouth-trans-down|up",
    "mouth forward": "mouth/mouth-trans-backward|forward", "mouth corners high": "mouth/mouth-angles-down|up",
    "upper lip tall": "mouth/mouth-upperlip-height-*", "upper lip full": "mouth/mouth-upperlip-volume-*", "upper lip wide": "mouth/mouth-upperlip-width-*",
    "lower lip tall": "mouth/mouth-lowerlip-height-*", "lower lip full": "mouth/mouth-lowerlip-volume-*", "lower lip wide": "mouth/mouth-lowerlip-width-*",
    "cupid's bow": "mouth/mouth-cupidsbow-*", "philtrum": "mouth/mouth-philtrum-volume-*", "dimples": "mouth/mouth-dimples-out|in", "smile folds": "mouth/mouth-laugh-lines-out|in",
    "chin tall": "chin/chin-height-*", "chin wide": "chin/chin-width-*", "chin out": "chin/chin-prominent-*", "jaw forward": "chin/chin-prognathism-*",
    "jaw low": "chin/chin-jaw-drop-*", "jaw bones": "chin/chin-bones-*", "chin cleft": "chin/chin-cleft-*", "chin pointed": (None, "chin/chin-triangle"),
    "ears large": "ears/l-ear-scale-*", "ears tall": "ears/l-ear-scale-vert-*", "ears deep": "ears/l-ear-scale-depth-*", "ears pointed": (None, "ears/l-ear-shape-pointed"),
    "ears round": (None, "ears/l-ear-shape-round"), "ears square": (None, "ears/l-ear-shape-square"), "ears three-cornered": (None, "ears/l-ear-shape-triangle"),
    "ear lobes": "ears/l-ear-lobe-*", "ear rims": "ears/l-ear-flap-*", "ears out": "ears/l-ear-wing-*", "ears turned back": "ears/l-ear-rot-forward|backward",
    "ears high": "ears/l-ear-trans-down|up", "ears forward": "ears/l-ear-trans-backward|forward",
    "neck wide": "neck/neck-scale-horiz-*", "neck deep": "neck/neck-scale-depth-*", "neck long": "neck/neck-scale-vert-*", "double chin": "neck/neck-double-*",
    "neck back": "neck/neck-back-scale-depth-*", "neck forward": "neck/neck-trans-backward|forward",
    "chest wide": "torso/torso-scale-horiz-*", "chest deep": "torso/torso-scale-depth-*", "body long": "torso/torso-scale-vert-*", "shoulders over hips": "torso/torso-vshape-*",
    "chest muscle": "torso/torso-muscle-pectoral-*", "back muscle": "torso/torso-muscle-dorsi-*", "hips wide": "hip/hip-scale-horiz-*", "hips deep": "hip/hip-scale-depth-*",
    "waist high": "hip/hip-waist-down|up", "belly": "stomach/stomach-pregnant-*", "belly firm": "stomach/stomach-tone-*",
    "upper arms muscle": "armslegs/l-upperarm-muscle-*", "upper arms fat": "armslegs/l-upperarm-fat-*", "upper arms long": "armslegs/l-upperarm-scale-vert-*", "shoulders muscle": "armslegs/l-upperarm-shoulder-muscle-*",
    "lower arms muscle": "armslegs/l-lowerarm-muscle-*", "lower arms fat": "armslegs/l-lowerarm-fat-*", "lower arms long": "armslegs/l-lowerarm-scale-vert-*",
    "thighs muscle": "armslegs/l-upperleg-muscle-*", "thighs fat": "armslegs/l-upperleg-fat-*", "thighs long": "armslegs/l-upperleg-scale-vert-*",
    "calves muscle": "armslegs/l-lowerleg-muscle-*", "calves fat": "armslegs/l-lowerleg-fat-*", "calves long": "armslegs/l-lowerleg-scale-vert-*", "knock knees": "armslegs/l-leg-valgus-*",
    "hands large": "armslegs/l-hand-scale-*", "fingers long": "armslegs/l-hand-fingers-length-*", "fingers thick": "armslegs/l-hand-fingers-diameter-*", "fingers apart": "armslegs/l-hand-fingers-distance-*",
    "feet large": "armslegs/l-foot-scale-*", "feet wide": "armslegs/l-foot-scale-horiz-*", "feet long": "armslegs/l-foot-scale-depth-*",
}  # fmt: skip

# What a face does, each from 0 to 1.
UNITS = "expression/units/caucasian/"
FACES = {
    "eyes shut": "eye-left-closure", "eyes wide": "eye-left-opened-up", "eyes narrow": "eye-left-slit",
    "brows down": "eyebrows-left-down", "brows up": "eyebrows-left-up", "brows up inside": "eyebrows-left-inner-up", "brows up outside": "eyebrows-left-extern-up",
    "nose wrinkled": "nose-left-elevation", "nostrils open": "nose-left-dilatation", "nose down": "nose-depression", "nostrils narrow": "nose-compression",
    "mouth open": "mouth-open", "smile": "mouth-corner-puller", "grin": "mouth-part-later", "mouth drawn back": "mouth-retraction", "sneer": "mouth-upward-retraction",
    "corners down": "mouth-depression", "lips down": "mouth-depression-retraction", "lips apart": "mouth-parling", "lips pressed": "mouth-compression", "lips up": "mouth-elevation",
    "pout": "mouth-protusion", "kiss": "mouth-pursing", "lips turned out": "mouth-eversion", "neck tight": "neck-platysma",
}  # fmt: skip

M = "macrodetails/"
# Whole bodies: each is the sum of some targets, times what stands before them.
YOUNG = {sex: [(1, f"{M}caucasian-{sex}-young"), (1, f"{M}universal-{sex}-young-averagemuscle-averageweight")] for sex in ("male", "female")}
OLD = {sex: [(1, f"{M}caucasian-{sex}-old"), (1, f"{M}universal-{sex}-old-averagemuscle-averageweight")] for sex in ("male", "female")}
without = lambda some: [(-n, name) for n, name in some]
BODIES = {}
for sex in ("male", "female"):
    average = f"{M}universal-{sex}-young-averagemuscle-averageweight"
    BODIES[sex] = YOUNG[sex]
    BODIES[f"{sex} old"] = OLD[sex] + without(YOUNG[sex])
    for who in ("african", "asian"):
        BODIES[f"{sex} {who}"] = [(1, f"{M}{who}-{sex}-young"), (-1, f"{M}caucasian-{sex}-young")]
    for what, much in {"strong": "maxmuscle-averageweight", "weak": "minmuscle-averageweight", "heavy": "averagemuscle-maxweight", "thin": "averagemuscle-minweight"}.items():
        BODIES[f"{sex} {what}"] = [(1, f"{M}universal-{sex}-young-{much}"), (-1, average)]


def read(folder):
    points, faces, group = [], {}, None
    with open(os.path.join(folder, "3dobjs", "base.obj")) as file:
        for line in file:
            word, *rest = line.split() or [""]
            if word == "v":
                points.append([float(n) for n in rest[:3]])
            elif word == "g":
                group = rest[0]
            elif word == "f":
                faces.setdefault(group, []).append([int(one.split("/")[0]) - 1 for one in rest])
    return np.array(points), faces


def ends(said):
    """The two targets of a form, by how FORMS writes them."""
    if isinstance(said, tuple):
        return said
    if said.endswith("*"):
        return said[:-1] + "decr", said[:-1] + "incr"
    head, last = said.rsplit("-", 1)
    low, high = last.split("|")
    return f"{head}-{low}", f"{head}-{high}"


class Packer:
    def __init__(self, folder):
        self.folder = folder
        self.points, self.faces = read(folder)
        self.bytes = []
        self.kept = []  # the points that are kept, in their new order, by their old numbers
        self.order()

    def order(self):
        body = self.points[:BODY]
        middle = [i for i in range(BODY) if abs(body[i, 0]) < 1e-4]
        left = [i for i in range(BODY) if body[i, 0] >= 1e-4]
        more = {name: sorted({i for face in self.faces[name] for i in face}) for name in (EYE, *TEETH, TONGUE)}
        self.middle = len(middle)
        self.kept = middle + left
        self.half = len(self.kept)
        self.more = {}
        for name, own in more.items():
            self.more[name] = [len(self.kept), len(own)]
            self.kept += own
        self.at = {old: new for new, old in enumerate(self.kept)}

    def put(self, numbers):
        """Whole numbers as bytes: the low ones first, and then the high ones, which are nearly all alike."""
        numbers = np.asarray(numbers, dtype=np.int64)
        folded = np.where(numbers < 0, -2 * numbers - 1, 2 * numbers)
        if folded.size and folded.max() > 65535:
            raise SystemExit("a number is too large to be packed")
        self.bytes.append((folded & 255).astype(np.uint8).tobytes() + (folded >> 8).astype(np.uint8).tobytes())

    def steps(self, table):
        """Each column by how far it goes from one row to the next."""
        for column in np.asarray(table).T:
            self.put(np.diff(column, prepend=0))

    def target(self, name):
        out = np.zeros_like(self.points)
        with open(os.path.join(self.folder, "targets", f"{name}.target")) as file:
            for line in file:
                words = line.split()
                if len(words) == 4 and not line.startswith("#"):
                    out[int(words[0])] = [float(n) for n in words[1:]]
        return out

    def form(self, moves, unit):
        """What a form moves: which points, as bits, and then by how much."""
        by = np.round(moves[self.kept] * UNIT / unit).astype(int)
        which = (by != 0).any(1)
        self.bytes.append(np.packbits(which).tobytes())
        self.steps(by[which])
        return [int(which.sum()), unit]

    def pack(self):
        self.steps(np.round(self.points[self.kept] * UNIT).astype(int))
        own = [[self.at[i] for i in face] for face in self.faces["body"] if all(i in self.at for i in face)]
        self.steps(own)
        table = {"middle": self.middle, "half": self.half, "points": len(self.kept), "faces": len(own)}
        for key, name in {"eye": EYE, "upper": TEETH[0], "lower": TEETH[1], "tongue": TONGUE}.items():
            faces = [[self.at[i] for i in face] for face in self.faces[name]]
            self.steps(faces)
            table[key] = [*self.more[name], len(faces)]
        table["forms"] = {name: [None if one is None else self.form(self.target(one), 1) for one in ends(said)] for name, said in FORMS.items()}
        table["faces of it"] = {name: self.form(self.target(UNITS + one), 1) for name, one in FACES.items()}
        table["bodies"] = {name: self.form(sum(n * self.target(one) for n, one in some), 2) for name, some in BODIES.items()}
        table["bones"] = self.bones()
        return table

    def bones(self):
        """Where the joints are: each in the middle of some points that go along with it, and so it is a form like the others."""
        names = [name for name in self.faces if name.startswith("joint-") and not name.startswith("joint-r-") and "target" not in name]
        return {name[6:]: [round(float(n), 4) for n in self.points[sorted({i for face in self.faces[name] for i in face})].mean(0)] for name in names}


def main():
    packer = Packer(sys.argv[1])
    table = packer.pack()
    packed = base64.b64encode(zlib.compress(b"".join(packer.bytes), 9)[2:-4]).decode()
    about = [
        "// people.js: the body of a human being, and what changes its form, for the shape person (geo/person.js).",
        "//",
        "// Written by dash/web/scripts/people.py out of the base mesh and the targets of MakeHuman, which are CC0 1.0. Do not edit.",
        "// THIRD_PARTY_NOTICES.md says whose they are.",
        "//",
        "// TABLE says how many numbers each thing has in BYTES, in their order; BYTES is deflated, as base64.",
    ]
    with open(OUT, "w") as file:
        file.write("\n".join(about) + f"\nexport const TABLE = {json.dumps(table, separators=(',', ':'))}\nexport const BYTES =\n  '{packed}'\n")
    print(f"{os.path.getsize(OUT) // 1024} KB: {len(table['forms'])} forms, {len(table['faces of it'])} faces, {len(table['bodies'])} bodies, {packer.half} points of one side")


main()
