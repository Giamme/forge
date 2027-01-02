# The format of a model

A model is `models/<name>/scene.json`, a text file of the project. What the file does not say is as it is when left out, so say only
what is different. `title` is what people call the model, where that is another name than its folder's; `about` says what it is for.
Fields that Model does not know stay in the file. A name of a ready material, a colour or a look may stand where an
object says its material.

```json
{ "forge_model": 1, "title": "…", "about": "…", "world": {}, "materials": { "Name": {} }, "objects": [], "clips": { "name": {} } }
```

A small one, whole:

```json
{
  "forge_model": 1,
  "title": "The lamp of the harbour master",
  "about": "Nods when it is spoken to",
  "world": { "light": "studio", "strength": 0.5, "ground": "floor" },
  "materials": {
    "Red": { "color": "#b3261e", "roughness": 0.4 },
    "steel": { "color": "#c3c7cb", "metalness": 1, "roughness": 0.32 }
  },
  "objects": [
    { "name": "Foot", "shape": "cylinder", "radius": 0.08, "height": 0.02, "origin": "bottom", "material": "Red" },
    {
      "name": "Arm", "position": [0, 0.02, 0],
      "children": [
        { "name": "Rod", "shape": "capsule", "radius": 0.006, "height": 0.2, "origin": "bottom", "material": "steel" },
        {
          "name": "Head", "position": [0, 0.2, 0],
          "children": [
            { "name": "Shade", "shape": "cylinder", "radius": 0.06, "top": 0.02, "height": 0.06, "material": "Red" }
          ]
        }
      ]
    }
  ],
  "clips": {
    "nod": {
      "length": 1,
      "tracks": {
        "Head": { "rotation": [[0, [0, 0, 0]], [0.5, [20, 0, 0]], [1, [0, 0, 0]]] }
      }
    }
  }
}
```

## Objects

Metres; x to the right, y up, z to the front, towards who looks at it. The ground is y = 0. Angles in degrees.

An object is JSON: { "name", and "shape" | "light" | "camera": true | nothing for a group, its fields, "position", "rotation", "scale", "material", "children": […] }. Names are unique in a model.

What lies in children is placed from its group: it moves and turns with it. A joint is a group whose own place is the pivot: put the group at the joint, and in it what hangs there.

A shape stands around its own middle. Only what is made of points stands where those are: a lathe, an extrude (its depth goes both ways from z 0), a tube and a mesh. origin puts another point of its box at its position: "bottom" has it stand there.

For every object:

- `position` ([x, y, z] in metres; when left out [0,0,0]): where it is in the group it lies in, in metres: x to the right, y up, z to the front
- `rotation` ([x, y, z] in degrees; when left out [0,0,0]): how it is turned about x, y and z, in degrees
- `scale` (one number or [x, y, z]; when left out [1,1,1]): how large it is, one number or one for each axis
- `material` (a text): the name of its material; one with none has that of its group
- `hidden` (true or false; when left out false): is not drawn
- `locked` (true or false; when left out false): cannot be picked in the view
- `high` (true or false; when left out false): it is high-poly, or all that lies in the group: a sculpt with as many faces as it likes, whose bumps are baked onto a light body. It is not for the game: export leaves it out, and the check finds it never too heavy. The tool light makes the light version
- `origin` (center | bottom | top | left | right | front | back, two of them such as "bottom left", or three numbers from -1 to 1): the point of its box that its position is about, and that it turns about
- `mirror` ("x" | "y" | "z", or a list of them): it is there a second time, mirrored across the middle of its group. Both are one object: a change is of both.
- `repeat` ({ count, offset, turn, grow } for a row, { count, around, angle } for a ring, { places } for any, or a list of them): live copies.
  - `count` (a whole number, from 2 to 200; when left out 3): how many there are, the first one with them
  - `offset` ([x, y, z] in metres; when left out [0,0,0]): how far each is from the one before, along the axes of the group or the scene that it lies in, however it is turned itself
  - `turn` ([x, y, z] in degrees; when left out [0,0,0]): how far each is turned against the one before
  - `grow` (a number, from 0.01 to 100; when left out 1): how large each is against the one before
  - `around` (x | y | z): the axis of the group they stand around, in a ring
  - `angle` (degrees, from -3600 to 3600; when left out 360): how far round the ring goes
  - `places` ([[x, y, z, rx, ry, rz], …]): where each of them stands instead, [x, y, z] or [x, y, z, rx, ry, rz], counted from the object itself, along its own axes as it is turned; the tool attach sets many on a surface and writes them
- `onto` ({ object, side, pattern, … }), in create and add only: sets it on the surface of another, once or many times, turned as the surface is: no place has to be reckoned. guide parts has it.
- `look` (the name of an object, or [x, y, z]): a camera looks at it, a light shines on it, all else turns its front to it
- `modifiers` ([{ kind, … }], one after the other): what is done to a shape. guide modifiers lists them.

A body with few faces that stands for a high-poly one in a game says so; the tool light writes all of it, and guide game has the whole way:

- `looksOf` (a name, or a list): it is the light version of these high-poly bodies: bake puts their bumps and colours on it when from is left out
- `budget` (a whole number, from 1 to 1000000): how many triangles it may have: the check says when it has more
- `baked`: what bake writes down of the pictures that it made of looksOf, to make them the same way again, and for the check to see whether something is another since. Leave it to bake

## Shapes

The shapes and their own fields, all in metres. Every one also takes what guide objects says.

**box**: a box, with round edges when it has a bevel

- `size` ([width, height, depth]; when left out [1,1,1]): its width, height and depth
- `bevel` (metres; when left out 0): how far its edges are rounded
- `bevelSteps` (a whole number, from 1 to 12; when left out 4): how finely a rounded edge is drawn; 1 cuts it straight
- `flat` (true or false; when left out false): draws every face flat, for a low-poly look

**cylinder**: a cylinder; with another top it is a cone, with few sides a prism, with a wall a pipe

- `radius` (metres; when left out 0.5): the radius of its foot
- `height` (metres; when left out 1): its height
- `top` (metres): the radius of its top, when it is another; 0 makes a point
- `sides` (a whole number, from 3 to 256; when left out 0): how many sides its circle has; few make a prism, and none given makes it round
- `arc` (degrees, from 1 to 360; when left out 360): how far round it goes, 360 for all the way; the open part is at the back
- `wall` (metres; when left out 0): the thickness of its wall, which makes it a pipe, open at both ends
- `bevel` (metres; when left out 0): how far its edges are rounded
- `bevelSteps` (a whole number, from 1 to 12; when left out 4): how finely a rounded edge is drawn; 1 cuts it straight
- `detail` (low, normal, high or a number; when left out normal): how finely its curves are drawn: low, normal, high, or a number such as 0.5
- `flat` (true or false; when left out false): draws every face flat, for a low-poly look

**sphere**: a ball; with a part of 0.5 it is a dome

- `radius` (metres; when left out 0.5): its radius
- `part` (0 to 1, from 0.02; when left out 1): how much of it there is, from the top down: 0.5 is a dome, flat below
- `sides` (a whole number, from 3 to 256; when left out 0): how many sides its circle has; few make a prism, and none given makes it round
- `arc` (degrees, from 1 to 360; when left out 360): how far round it goes, 360 for all the way; the open part is at the back
- `detail` (low, normal, high or a number; when left out normal): how finely its curves are drawn: low, normal, high, or a number such as 0.5
- `flat` (true or false; when left out false): draws every face flat, for a low-poly look

**icosphere**: a ball of even triangles, for rocks, gems and low-poly things

- `radius` (metres; when left out 0.5): its radius
- `steps` (a whole number, from 0 to 5; when left out 2): how often its 20 faces are cut in four
- `flat` (true or false; when left out false): draws every face flat, for a low-poly look

**capsule**: a cylinder with round ends

- `radius` (metres; when left out 0.25): its radius
- `height` (metres; when left out 1): its height with both ends
- `sides` (a whole number, from 3 to 256; when left out 0): how many sides its circle has; few make a prism, and none given makes it round
- `detail` (low, normal, high or a number; when left out normal): how finely its curves are drawn: low, normal, high, or a number such as 0.5
- `flat` (true or false; when left out false): draws every face flat, for a low-poly look

**torus**: a ring lying flat

- `radius` (metres; when left out 0.4): from its middle to the middle of its tube
- `tube` (metres; when left out 0.12): the radius of its tube
- `sides` (a whole number, from 3 to 256; when left out 0): how many sides its circle has; few make a prism, and none given makes it round
- `arc` (degrees, from 1 to 360; when left out 360): how far round it goes, 360 for all the way; the open part is at the back
- `detail` (low, normal, high or a number; when left out normal): how finely its curves are drawn: low, normal, high, or a number such as 0.5
- `flat` (true or false; when left out false): draws every face flat, for a low-poly look

**plane**: a flat sheet lying on the ground, seen from both sides

- `size` ([width, depth]; when left out [1,1]): its width and its depth
- `flat` (true or false; when left out false): draws every face flat, for a low-poly look

**lathe**: a profile turned about its middle: vases, bottles, bowls, chess pieces, wheels

- `profile` ([[out, up], …]; when left out [[0.3,0],[0.4,0.3],[0.2,0.7],[0.25,0.8]]): its outline from below to above, each point [out from the middle, up]; it is closed to the middle at both ends, and one that ends where it began is a ring
- `smooth` (true or false; when left out false): draws a smooth curve through the points
- `wall` (metres; when left out 0): the thickness of its wall, which leaves it open at the top like a glass; it has a floor where its profile begins in the middle, at [0, …], and none where it begins further out, like a lampshade
- `sides` (a whole number, from 3 to 256; when left out 0): how many sides its circle has; few make a prism, and none given makes it round
- `arc` (degrees, from 1 to 360; when left out 360): how far round it goes, 360 for all the way; the open part is at the back
- `bevel` (metres; when left out 0): how far its edges are rounded
- `detail` (low, normal, high or a number; when left out normal): how finely its curves are drawn: low, normal, high, or a number such as 0.5
- `flat` (true or false; when left out false): draws every face flat, for a low-poly look

**extrude**: an outline with a thickness: signs, letters, gears, brackets, stars

- `path` (SVG path data or [[x, y], …]; when left out M-0.5 -0.5H0.5V0.5H-0.5Z): its outline as SVG path data in metres, with y going up, holes as outlines within and outlines that cross as one body, or a list of points [x, y]
- `depth` (metres; when left out 0.2): its thickness, front to back
- `bevel` (metres; when left out 0): how far the rims of its front and its back are rounded; the corners of the outline are as round as the outline has them
- `bevelSteps` (a whole number, from 1 to 12; when left out 4): how finely a rounded edge is drawn; 1 cuts it straight
- `twist` (degrees, from -3600 to 3600; when left out 0): how far its front is turned against its back
- `taper` (a number, to 100; when left out 1): how large its front is against its back
- `detail` (low, normal, high or a number; when left out normal): how finely its curves are drawn: low, normal, high, or a number such as 0.5
- `flat` (true or false; when left out false): draws every face flat, for a low-poly look

**text**: words as a body, which read from the front: cast letters, a name in chrome, a shop sign, a number on a door. Words that only lie on a surface are paint (guide marks)

- `text` (a text; when left out Text): the words; \n begins a new line
- `font` (block | narrow | wide | mono | stencil | old stencil | serif | slab | script; when left out block): its letters
- `size` (metres; when left out 0.1): how tall a capital is
- `depth` (metres; when left out 0.02): its thickness, front to back
- `bevel` (metres; when left out 0): how far its edges are rounded
- `bevelSteps` (a whole number, from 1 to 12; when left out 4): how finely a rounded edge is drawn; 1 cuts it straight
- `weight` (0 to 1; when left out 0.4): how bold it is; .4 is as the face was drawn
- `spacing` (a number, from -0.2 to 3; when left out 0): how much further apart its letters stand, in capitals
- `align` (left | center | right; when left out center): how its lines stand to one another
- `detail` (low, normal, high or a number; when left out normal): how finely its curves are drawn: low, normal, high, or a number such as 0.5
- `flat` (true or false; when left out false): draws every face flat, for a low-poly look

**tube**: a round line through points: cables, handles, branches, tails, limbs

- `points` ([[x, y, z], …]; when left out [[-0.5,0,0],[0,0.3,0],[0.5,0,0]]): where it goes, each point [x, y, z]
- `radius` (metres, or a list; when left out 0.05): its radius, or a list with one for each point; 0 at an end makes a tip
- `smooth` (true or false; when left out true): curves through its points instead of going straight from one to the next
- `closed` (true or false; when left out false): joins its end to its beginning
- `round` (true or false; when left out true): rounds its ends
- `sides` (a whole number, from 3 to 256; when left out 0): how many sides its circle has; few make a prism, and none given makes it round
- `detail` (low, normal, high or a number; when left out normal): how finely its curves are drawn: low, normal, high, or a number such as 0.5
- `flat` (true or false; when left out false): draws every face flat, for a low-poly look

**sweep**: a section drawn along a line: steel angle and channel, square tube, mouldings, straps, seals, ribbed hoses, ropes, with mitred or round corners. In a section the first number goes outwards, away from the middle of what the line bends round, and the second up from what it lies on

- `points` ([[x, y, z], …]; when left out [[-0.5,0,0],[0.5,0,0]]): where it goes, each point [x, y, z]
- `section` (one of these names, or an outline of your own: SVG path data, or [[x, y], …]; when left out angle): what is drawn along it: angle (an L of sheet: the line is the edge that it guards, one leg lies on top of that, the other goes down its outside); channel (a U that lies on its back, open to the top); T bar (a T upside down: a flat foot with a wall on it); I beam (a girder: the line runs through its middle); square tube (a hollow bar with four sides: frames, legs, racks. The line runs through its middle); pipe (a round pipe, hollow at its ends. The line runs through its middle); square bar (a solid bar with four sides, its middle on the line: iron work with twist, or what cuts a groove); flat bar (a flat bar that lies on the line); half round (a bead: flat below, round above); strap (webbing as of bags and belts, with ribs along it); moulding (a moulded strip, high at its outer side and low at its inner one: frames, doors, table tops, plinths); seal (a rubber seal, round on a flat foot: round doors, lids and windows); rope (three strands laid round one another. The line runs through its middle); hose (a ribbed hose. The line runs through its middle); or an outline of your own
- `size` (metres, or [width, height]): how wide and how high its section is, or the width alone; none has it as large as it usually is
- `wall` (metres): how thick what is made of sheet or hollow is
- `closed` (true or false; when left out false): joins its end to its beginning, as of a frame
- `smooth` (true or false; when left out false): curves through its points, instead of a mitre at each
- `bend` (metres; when left out 0): the radius that it goes round its corners with, as what is bent does
- `turn` (degrees; when left out 0): how far its section is turned about the line
- `twist` (degrees, from -36000 to 36000; when left out 0): how far it turns about the line on its way, as twisted iron does
- `bevel` (metres; when left out 0): how far its edges are rounded
- `up` (up, down, left, right, front, back, or [x, y, z]): where the top of its section looks; none looks out of the plane that the line lies in, or up
- `detail` (low, normal, high or a number; when left out normal): how finely its curves are drawn: low, normal, high, or a number such as 0.5
- `flat` (true or false; when left out false): draws every face flat, for a low-poly look

**loft**: a body that goes from section to section: blades, wings, hulls, grips, horns, claws, leaves, shoes, seats

- `sections` (a list of { at, size, turn, outline, round }): its sections from one end to the other
  - `at` ([x, y, z] in metres; needed): where its middle is, [x, y, z]
  - `size` (a number, or two, from 0 to 10000; needed): how wide it is across, and how high towards up; 0 makes a tip
  - `turn` (degrees; when left out 0): how far it is turned about the way on
  - `outline` (one of these names, or an outline of your own: SVG path data, or [[x, y], …]): its own outline
  - `round` (0 to 1): of a box: how round its corners are
- `outline` (one of these names, or an outline of your own: SVG path data, or [[x, y], …]; when left out round): the outline of those that say none: round (an ellipse), box (a board with round corners: round says how round, 0 to 1), foil (the section of a wing or a blade: thick and round where it meets the air, at its left, sharp at its right, a little hollow below), lens (two arcs that meet in a sharp edge on both sides: a leaf, a sword), or one of your own
- `smooth` (true or false; when left out true): curves through its sections instead of going straight from one to the next
- `parallel` (true or false; when left out false): all its sections lie one way, across the line from the first to the last, as in a blade or a hull; otherwise each lies across the line where it is, as in a horn
- `ends` (flat | round; when left out flat): how it ends
- `up` (up, down, left, right, front, back, or [x, y, z]): where the top of its sections looks
- `detail` (low, normal, high or a number; when left out normal): how finely its curves are drawn: low, normal, high, or a number such as 0.5
- `flat` (true or false; when left out false): draws every face flat, for a low-poly look

**mesh**: any form, from points and faces; the subdivide modifier makes a smooth one of a rough cage

- `points` ([[x, y, z], …]; when left out [[-0.5,0,0.5],[0.5,0,0.5],[0.5,0,-0.5],[-0.5,0,-0.5],[0,0.8,0]]): its points, each [x, y, z]; [] together with faces [] is a mesh with nothing in it yet, for faces that lay puts down one by one
- `faces` ([[0, 1, 2], …]; when left out [[3,2,1,0],[0,1,4],[1,2,4],[2,3,4],[3,0,4]]): its faces, each the numbers of three or more points, counter-clockwise seen from outside; the first point is 0
- `smooth` (true or false; when left out false): shades it as one smooth surface
- `flat` (true or false; when left out false): draws every face flat, for a low-poly look

**part**: a part as one buys it, such as a bolt, a latch, a hinge, a handle, a vent, a lamp or a foot: its back is at its place, its front looks to +z, its top is up

- `part` (hex bolt | nut | cap screw | button screw | pan screw | flat screw | slot screw | rivet | blind rivet | nail | eyebolt | weld | toggle latch | hasp | padlock | hinge | strap hinge | keyhole plate | pipe clamp | bail handle | bow handle | lever handle | T handle | hand wheel | knob | star knob | ring handle | door knob | hook | lashing ring | vent | grille | fan | louvre | connector | cable gland | flange | filler cap | speaker | lamp | cage lamp | light bar | headlight | lens | screen | gauge | button | toggle switch | rocker switch | lock | keypad | corner guard | corner block | ball corner | edge guard | corner plate | bracket | gusset | panel | rib | name plate | rail | foot | levelling foot | castor | buckle | D ring | snap | eyelet | stitches | zip | chain | spring | gear | bearing | piston; when left out hex bolt): which one it is
- `size` (metres, or [width, height, depth]): its width, or [width, height], or [width, height, depth]; none has it as large as they usually are
- `count` (a whole number, from 1 to 400): how many slats, knuckles, spokes, holes, teeth, links or stitches it has; none has as many as fit
- `open` (degrees, from 0 to 360; when left out 0): how far that of it is turned or opened which turns or opens
- `pieces` ({ a piece: a material, … }): which of its pieces are of another material than it is, such as { "grip": "rubber", "screws": "steel" }; guide parts says what the pieces of each are called
- `detail` (low, normal, high or a number; when left out normal): how finely its curves are drawn: low, normal, high, or a number such as 0.5
- `flat` (true or false; when left out false): draws every face flat, for a low-poly look

**person**: a head, a bust, a figure, a hand or a foot of a human being, or of a creature that was one: something living to begin from, with its front to +z. It stands on its foot or its cut. Guide people has its forms, its faces, its folds and the names of its places

- `part` (head | bust | figure | hand | foot; when left out head): how much of it; a figure stands with its arms a little away from it, in a plain suit from its neck to its thighs
- `size` (metres): how high it is; none has it as large as people are, a head about .28
- `pieces` ({ a piece: a material, … }): another material for the suit of a figure: suit
- `age` (a number, from 18 to 110; when left out 30): its years: folds, hanging skin and a bent nose come by themselves
- `feminine` (0 to 1; when left out 0.5): from the build of a man, 0, to that of a woman, 1
- `weight` (a number, from -1.5 to 1.5; when left out 0): from gaunt, -1, to heavy, 1
- `muscle` (a number, from -1.5 to 1.5; when left out 0): from slack, -1, to strong, 1
- `descent` ({ a name: a number from 0 to 1, … }, the names being in guide people): where its forebears are from, in parts; none is a mix of all
- `form` ({ a name: a number from -4 to 4, … }, the names being in guide people): its features, each from -1 to 1 within what people have, and further for a creature
- `face` ({ a name: a number from 0 to 1.5, … }, the names being in guide people): what its face does
- `folds` ({ a name: a number from 0 to 2.5, … }, the names being in guide people): how deep its folds are; those that are not named are as its age and its face have them
- `moles` (a whole number, from 0 to 60; when left out 0): how many moles it has
- `uneven` (0 to 1; when left out 0.4): how unlike its left and its right are, as nobody is the same on both
- `detail` (a whole number, from 0 to 4; when left out 2): how fine it is, each step four times as many faces: a head has 9,000 triangles at 0, 140,000 at 2 and 570,000 at 3, which its folds need from near
- `seed` (a whole number, from 0 to 9999; when left out 1): another number has other folds, moles and sides

**eyes**: the eyes of a person, in their place behind its lids wherever that person stands, or one alone that looks to +z: a white with veins, a real iris, a pupil, and a clear wet skin over them. Their colours are their own

- `of` (the name of an object): the person whose they are; none makes one eye alone, for a creature of your own
- `size` (metres): how wide an eye is; none has them as they fit, or .024
- `iris` (a colour such as #d9a83a; when left out #6b4a2b): the colour of the iris
- `wide` (a number, from 0.3 to 0.8; when left out 0.5): how wide the iris is, of the eye: .5 is human, .7 an animal or a creature that shows little white
- `white` (a colour such as #d9a83a; when left out #e9e0d4): the colour of the white
- `pupil` (round | slit | level slit; when left out round): its form: slit is that of a cat, level slit that of a goat
- `open` (0 to 1; when left out 0.36): how wide the pupil is, of the iris
- `gaze` (a number, or two, from -60 to 60; when left out [0,0]): where they look, in degrees: [to its left, up]
- `veins` (0 to 1; when left out 0.4): how red the white is with veins
- `clear` (true or false; when left out true): has the clear skin over them, which makes them wet
- `rims` (a colour such as #d9a83a; when left out #a06a5a): the colour of the wet rims of the lids, where those of a person touch its eyes
- `pieces` ({ a piece: a material, … }): another material for some of its pieces: white, iris, pupil, clear, rims
- `detail` (a whole number, from 0 to 3; when left out 2): how fine they are
- `seed` (a whole number, from 0 to 9999; when left out 1): another number has other veins and fibres

**teeth**: the teeth, gums and tongue of a person, in their place behind its lips: seen where its mouth is open. They open and shut with its face

- `of` (the name of an object): the person whose they are
- `pointed` (0 to 1; when left out 0): how pointed they are, up to those of a beast
- `gaps` (0 to 1; when left out 0.05): how far apart they stand
- `uneven` (0 to 1; when left out 0.15): how crooked they are
- `missing` (0 to 1; when left out 0): how many of them are gone, in parts of all
- `wide` (a number, from 0.5 to 1.4; when left out 1): how wide the rows are, against what the cheeks leave them room for
- `tongue` (true or false; when left out true): has a tongue
- `pieces` ({ a piece: a material, … }): another material for some of its pieces: teeth, gums, tongue
- `detail` (a whole number, from 0 to 3; when left out 2): how fine they are
- `seed` (a whole number, from 0 to 9999; when left out 1): another number has other ones crooked or gone

**file**: a .glb, .gltf or .obj of the project as it is, in one piece. bring with apart, or ungroup later, makes a group of its parts, which are objects like all others then. Their materials come along as those of the scene, with their pictures as files in the folder of the model, but for one with more to it than a material here can say: that stays in the file, and a part shows it for as long as it has none of the scene.

- `file` (a text): a .glb, .gltf or .obj file, by its path in the project
- `part` (a text): only this part of it, by the name the file gives it, with the parts that lie in it
- `alone` (true or false; when left out false): without the parts that lie in it, which are objects of their own then
- `size` (metres; when left out 0): how long its longest side is, in metres; 0 leaves it as it is

## Parts

Ready parts, as one buys them: { "shape": "toggle latch", "size": 0.05, "material": "steel" }. They are made in real metres with round edges, screws and threads, and each has a light body too (detail low). Its back lies at its position, its front looks to +z, its top is up; what goes into the wall behind it goes to -z.

size is its width in metres, or [width, height, depth]; with the width alone the rest follows, but what is long gets longer and no thicker. Say one wherever the thing is not the size that stands here, in millimetres. pieces gives some of it another material, by the names after "pieces": { "pieces": { "grip": "rubber" } }; what is in brackets there it has by itself. count and open are for what says so.

Bolts and screws:

- hex bolt (16 x 16 x 9): the head of a bolt with six sides, on its washer; as wide as from flat to flat. pieces: washer
- `nut` (16 x 16 x 20): a nut on a washer, with the end of its bolt and the thread standing out. pieces: washer, stud
- cap screw (13 x 13 x 8): a high round head with a socket of six sides: machines, weapons, tools
- button screw (14 x 14 x 4.5): a low round head with a socket of six sides
- pan screw (8 x 8 x 3): a small screw with a round head and a cross in it: housings, plates, electronics
- flat screw (8 x 8 x 0.6): a screw that is sunk in, so that hardly more than its face shows, with a cross
- slot screw (8 x 8 x 3.2): a screw with one slot: old things, wood, brass, instruments
- `rivet` (10 x 10 x 4): a rivet with a round head: plates, aircraft, leather
- blind rivet (8 x 8 x 1.8): a flat rivet with a hole in its middle: sheet metal
- `nail` (9 x 9 x 1.6): the head of a nail, hammered and not quite round: planks, boxes, old doors
- `eyebolt` (30 x 44 x 12): a ring on a collar, to lift or to tie something by; it stands out to the front
- `weld` (80 x 7 x 3): a seam of weld, as long as it is wide said: where two pieces of steel meet. count is how many ripples it has

Latches and hinges:

- toggle latch (44 x 96 x 22): the latch of a case: a lever with a bail that is hooked over a plate above the gap. The gap lies at two thirds of its height. open lifts the lever, 0 to 150. pieces: bail (steel), screws (steel)
- `hasp` (100 x 32 x 24): a hinged strap over a staple, for a padlock: doors, chests, sheds. The gap is left of its middle. pieces: screws (steel)
- `padlock` (40 x 62 x 18): a padlock that hangs, its shackle above; its middle is that of the body. pieces: shackle (chrome)
- `hinge` (64 x 50 x 10): a butt hinge: as wide as its pin is long, which lies across, and as high as both leaves. count is how many knuckles it has; open turns the upper leaf. pieces: pin (steel), screws (steel)
- strap hinge (260 x 60 x 14): a long hinge for gates, barns and chests: its knuckle at the left, the strap to the right, with a spear at its end. pieces: screws
- keyhole plate (26 x 52 x 2.2): an old plate with a keyhole, pinned on: chests, drawers, doors. pieces: hole (black plastic), nails
- pipe clamp (54 x 18 x 27): a saddle that holds a pipe or a cable to a wall, with a screw at each side; the pipe runs up and down through it, as thick as its depth is less 1.5 mm each way. pieces: screws (steel)

Handles and knobs:

- bail handle (140 x 66 x 20): a handle that hangs from two pivots and swings out: cases, chests, tool boxes. open swings it, 0 to 90. pieces: grip (rubber), screws (steel)
- bow handle (130 x 18 x 40): a fixed handle of round rod that stands out between two feet: doors, drawers, racks. pieces: screws (steel)
- lever handle (120 x 50 x 55): the handle of a door, on a round rose, its lever to the right. open turns it down. pieces: screws (steel)
- T handle (70 x 60 x 42): a bar on a stem that one turns or pulls, on a round plate with a keyhole. open turns it
- hand wheel (160 x 160 x 46): the wheel of a valve or a hatch, on its stem. count is how many spokes it has. pieces: nut (steel)
- `knob` (22 x 22 x 17): a knob that one turns, with grooves for the fingers and a line that points. open turns it. pieces: line (white plastic)
- star knob (40 x 40 x 26): a knob with lobes, to clamp something by hand: jigs, tripods, covers. count is how many lobes
- ring handle (56 x 74 x 16): a ring that hangs from a boss on a round plate: old chests, gates, drawers. open lifts it, 0 to 90. pieces: nails
- door knob (54 x 54 x 62): a round knob on a rose, for doors and cupboards; a small one is for a drawer
- `hook` (22 x 70 x 46): a hook on a plate, open to the top: coats, tools, straps. pieces: screws (steel)
- lashing ring (58 x 62 x 14): a ring under a bridge on a plate, to tie a load to: crates, trucks, boats. open lifts the ring, 0 to 120. pieces: ring, screws (steel)

Vents and pipes:

- `vent` (160 x 90 x 12): a frame with slats that lean, dark behind them. count is how many slats. pieces: slats, dark (black metal), screws (steel)
- `grille` (90 x 90 x 4): a plate with rows of round holes, dark behind: loudspeakers, cooling. count is how many holes stand side by side. pieces: dark (black metal), screws (steel)
- `fan` (120 x 120 x 26): a fan in a square frame, behind a guard of rings. pieces: blades (black plastic), dark (black metal), guard (chrome), screws (steel)
- `louvre` (70 x 11 x 6): a slot pressed out of sheet metal, open below; repeat has a row of them: hoods, housings, lockers. As long as its width says. pieces: dark (black metal)
- `connector` (36 x 36 x 22): a round socket with pins on a square flange: machines, military gear, stages. count is how many pins. pieces: insert (black plastic), pins (brass), screws (steel)
- cable gland (24 x 24 x 60): where a cable comes out of a housing: a nut, a dome nut, and a stub of the cable that goes on to the front. pieces: cable (rubber)
- `flange` (120 x 120 x 40): the end of a pipe with a ring of bolts; the pipe goes on to the front. count is how many bolts. pieces: bolts (steel)
- filler cap (80 x 80 x 28): the cap of a tank, with grips round its edge and a bar to turn it by
- `speaker` (90 x 90 x 14): a loudspeaker: a ring, its surround, a cone that goes in and a cap in the middle. pieces: cone (black plastic), cap (black metal), screws (steel)

Lamps and controls:

- `lamp` (22 x 22 x 16): a signal lamp in a ring of metal; its lens glows when its material does. pieces: lens (warm light)
- cage lamp (170 x 105 x 80): an oval lamp behind bars, for a wall: ships, tunnels, workshops. pieces: glass (warm light), cage, screws (steel)
- light bar (200 x 22 x 14): a narrow lamp in a housing with end caps, as long as its width says: machines, vehicles, ships. pieces: lens (cold light)
- `headlight` (150 x 150 x 60): a round lamp with a mirror behind a ribbed glass: cars, bikes, trains, robots. pieces: bowl (chrome), bulb (warm light), glass (glass)
- `lens` (46 x 46 x 30): the lens of a camera with a ribbed ring: cameras, drones, the eyes of robots. pieces: glass (screen), grip (rubber)
- `screen` (120 x 76 x 12): a screen in a frame: what it shows is painted on its glass. pieces: glass (screen), screws (steel)
- `gauge` (63 x 63 x 30): a dial with a needle: pressure, speed, volts. open is where the needle stands, 0 to 270. A glass is before it where pieces gives one. pieces: face (white plastic), marks (black plastic), needle (red plastic), glass
- `button` (30 x 30 x 24): a push button with a wide round cap, as for an emergency; a flat one is said by a smaller depth. pieces: cap (red plastic)
- toggle switch (14 x 22 x 26): a small lever in a nut, that is flicked up or down. open 1 has it down. pieces: plate
- rocker switch (22 x 30 x 11): a switch that tips over its middle, in a frame. open 1 has its lower half pressed. pieces: rocker (black plastic), marks (white plastic)
- `lock` (20 x 20 x 7): the face of a cylinder lock with its keyhole. pieces: key
- `keypad` (62 x 82 x 9): a plate with keys in rows of three under a small screen. count is how many rows. pieces: keys (black plastic), screen (screen)

Plates and feet:

- corner guard (60 x 60 x 60): a cap of sheet over the corner of a box: it stands with its position at the corner itself, and covers the one to the right, above, in front. mirror ["x", "y", "z"] on it, or on its group, has all eight. pieces: rivets (steel)
- corner block (110 x 110 x 110): a thick cast corner for a heavy case, with one large bolt on each side and small ones round it. It stands at the corner as the corner guard does; mirror has it on the others. pieces: bolts (steel)
- ball corner (56 x 56 x 56): the round corner of a flight case. It stands at the corner as the corner guard does. pieces: rivets (steel)
- edge guard (400 x 26 x 26): an angle along the edge of a box, as long as its width says: its position is on the edge itself, the box below and behind it. count is how many rivets each side has. pieces: rivets (steel)
- corner plate (70 x 70 x 3): a flat plate in the corner of a panel, its outer corner above to the right; mirror has it in the others. pieces: rivets (steel)
- `bracket` (50 x 50 x 50): an angle that holds a shelf or a beam to a wall, with a rib: one side on the wall, the other goes to the front at its foot. pieces: bolts (steel)
- `gusset` (8 x 90 x 90): a rib of plate between a wall and what stands out at its foot: it makes a frame look strong. As wide as the plate is thick
- `panel` (320 x 200 x 14): a raised frame with a sheet that lies deep in it, screwed down all round: it breaks up a large plain side. What stands on the sheet begins at a sixth of its depth. count is how many screws along its width. pieces: sheet, screws (steel)
- `rib` (240 x 24 x 7): a long swelling with round ends, as it is pressed into sheet to make it stiff: two or three side by side on a lid, a door or a tank. As long as its width says
- name plate (90 x 45 x 1.4): a thin plate with a raised rim and a rivet at each corner: write on it with paint. pieces: rivets (steel)
- `rail` (160 x 21 x 11): a rail with slots across it that other things are clamped to: weapons, cameras, machines. As long as its width says; count is how many slots. pieces: screws
- `foot` (32 x 32 x 16): a round foot of rubber with its screw. Under a thing it is turned by rotation [90, 0, 0]. pieces: pad (rubber), screws (steel)
- levelling foot (40 x 40 x 50): a foot on a threaded rod, to stand level: machines, cupboards. Under a thing it is turned by rotation [90, 0, 0]. pieces: pad (black plastic), stud (steel)
- `castor` (75 x 75 x 105): a wheel that swivels, under its plate: trolleys, cases, chairs. Under a thing it is turned by rotation [90, 0, 0]. pieces: tyre (rubber), bolts (steel)

Straps and cords:

- `buckle` (38 x 42 x 7): the buckle of a strap that runs up and down through it, with its prong: belts, satchels, harness. The strap is a part of one’s own. pieces: prong
- D ring (34 x 44 x 7): a ring like a D that hangs on a folded tab, to clip a strap to. pieces: tab (leather), rivets (brass)
- `snap` (13 x 13 x 4): a press stud: bags, jackets, pouches
- `eyelet` (12 x 12 x 2): a ring of metal round a hole, for a lace or a rope: shoes, tarpaulins, flags. pieces: dark (black plastic)
- `stitches` (100 x 1.1 x 0.8): a row of stitches of thick thread, as long as its width says. count is how many
- `zip` (160 x 7 x 2.4): a zip that is shut, its slider at the right end, on its tape. count is how many teeth. pieces: tape (cloth), slider
- `chain` (200 x 14 x 14): a chain that hangs straight, as long as its width says: turn it by rotation [0, 0, -90] to hang down. count is how many links

Gears and springs:

- `spring` (20 x 20 x 50): a coil that stands out to the front. count is how many turns it has
- `gear` (60 x 60 x 10): a wheel with teeth, a hub and holes, flat on the wall. count is how many teeth
- `bearing` (32 x 32 x 9): a ring in a ring with balls between: wheels, axles, arms of robots. pieces: balls (chrome)
- `piston` (30 x 220 x 34): a cylinder with its rod, an eye at each end, standing up: diggers, doors, robots. open is how far the rod is out, 0 to 100. pieces: rod (chrome)

onto has an object of create or add stand on the surface of another, and the tool attach does it to one that is there: { "name": "Lid bolts", "shape": "hex bolt", "size": 0.008, "material": "steel", "onto": { "object": "Lid", "side": "top", "pattern": "edges", "inset": 0.015, "spacing": 0.08 } }. All of them are one object, whose copies stand where its repeat says; what it stands on may be made in the same call, before it. It takes:

- `object` (the name of an object; needed): what it is set on: an object, or a group with all in it
- `side` (a text): on which side of that, or on several, such as "left right": front (when left out), back, left, right, top, bottom
- `faces` (a choice: see guide mesh): on these faces of it instead, chosen as mesh chooses them, such as { "tag": "panel" } or { "near": [0, 0.3, 0.2] }: the pattern follows their outline
- `at` (a place, or a list of them): where: [right, up] from the middle of that side, or [x, y, z] in the scene, and the surface next to it is what it stands on; on a person also a name, such as "left lobe of the ear". A list for several
- `pattern` (corners | edges | row | column | ring | grid): instead of at: corners (one in each of its corners), edges (all along its edges, one in each corner too), row (side by side), column (one above the other), ring (in a circle), grid (in rows and columns)
- `inset` (metres): how far a pattern stays from the edges of that side. Left out: so far that what stands there does not reach over them, and 0 for what belongs to a corner or an edge
- `count` (a whole number, or [across, up]): how many a pattern has: in a row or a ring, along each edge, or [across, up]
- `spacing` (metres): instead of count: about how far from one to the next
- `radius` (metres): of a ring
- `align` (a text): where a row, a column or a ring lies on that side, such as "top"; for corners and edges, which of them, such as "top bottom"
- `outward` (true or false): true turns each so that its top looks out of the middle of that side: for what belongs to a corner or an edge
- `turn` (degrees, or [x, y, z] of them): turned as it stands there, by degrees: a number about the way that it looks, or [x, y, z]
- `gap` (metres, below 0 the other way; when left out 0): how far it stands off the surface; less than 0 sinks it in
- `foot` (back | bottom): which side of it lies on the surface. Left out: the back of a ready part and of what is flat, the bottom of what stands, such as a cylinder

What a body runs round or along is a sweep: a frame of steel angle, a seal, a strap, a hose (guide shapes). What belongs on the eight corners of a box: a corner guard with { "side": "front back", "pattern": "corners" }. A part that is not here: build it once as a group with its back at z 0, and set that.

## Marks

What is written on a thing, as paint on its body: { "kind": "text" | "label" | "decal", "at": [x, y, z], … } for the tool paint. Real things have many of them: what it is called, a number, a data plate with small print, a warning, which side is up, a barcode, a maker.

**text**: words or a number pressed on in one place, in one of ten typefaces

- `text` (a text; needed): the words; \n begins a new line
- `at` ([x, y, z] in metres; needed): the place on the body that its middle is at
- `size` (metres; when left out 0.05): how tall a capital is
- `font` (round | block | narrow | wide | mono | stencil | old stencil | serif | slab | script; when left out block): its letters
- `weight` (0 to 1; when left out 0.4): how bold it is; .4 is as the face was drawn
- `spacing` (a number, from -0.2 to 3; when left out 0): how much further apart its letters stand, in capitals: .1 to .3 for a word in small capitals
- `align` (left | center | right; when left out center): how its lines stand to one another
- `worn` (0 to 1; when left out 0): how much of it is rubbed and torn off, its corners first. On chipped paint a mask by layer does better: it goes where the paint went
- `facing` (up, down, left, right, front, back, or [x, y, z]): where it is seen from; when left out from where the body looks there
- `depth` (metres): how deep it goes into the body: more lets it lie on what is strongly bent
- `mirror` (x | y | z, or a list): x, y or z, or a list of them: the same on the other side of the body’s own middle

**label**: a label, data plate or sign pressed on in one place, set from rows: headings, small print, barcodes, signs, lines, stripes. They find their places by themselves

- `rows` (a list of { text, code, square, signs, line, stripes, high, font, weight, spacing, align, ink, band, frame, gap }, needed): what is on it from above down, each row one thing: [{ "text": "WARNING", "band": "#c8321f", "high": 0.09 }, { "text": "High voltage.\nDisconnect first." }, { "code": "KX7-0098" }]
  - `text` (a text): words; \n begins a new line, and " | " a new column: "SERIAL NO. | 0471\nWEIGHT | 42 kg". What is too long gets smaller
  - `code` (a text): a barcode of this text, which a scanner reads (Code 128), with the text below
  - `square` (a text): a QR code of this text or address
  - `signs` (warning | electric | radiation | biohazard | flammable | toxic | explosive | laser | hot | cold | magnetic | up | fragile | dry | recycle | medical | lift | drop | gear | power | ground | radio | lock | smoke | eye | star | anchor | chevrons | arrow, or a list): signs side by side
  - `line` (0 to 1): a line across, so thick as a part of the width: .005
  - `stripes` (true or false): a band of slanting stripes, black on the colour that band says, else on yellow
  - `high` (0 to 1): how tall a capital, the bars, the square, the signs or the stripes are, as a part of the label's width: .03 is small print, .055 what is usual, .1 and more a heading
  - `font` (block | narrow | wide | mono | stencil | old stencil | serif | slab | script): its letters, where they are not those of the label
  - `weight` (0 to 1): how bold it is; .4 is as the face was drawn
  - `spacing` (a number, from -0.2 to 3): how much further apart its letters stand, in capitals: .1 to .3 for a word in small capitals
  - `align` (left | center | right): where it stands in its row, left when left out
  - `ink` (a colour such as #d9a83a): its colour, where it is not that of the label
  - `band` (a colour such as #d9a83a): it lies on a band of this colour from side to side: a heading
  - `frame` (none | triangle | ring | disc | diamond | square): what its signs stand in, in place of what each has by itself
  - `gap` (0 to 1): the room above it, as a part of the width
- `at` ([x, y, z] in metres; needed): the place on the body that its middle is at
- `size` (metres; when left out 0.1): how wide it is
- `tall` (metres): how tall it is; left out as tall as its rows need
- `paper` (a colour such as #d9a83a; when left out #e6e1d3): the colour of what it is printed on: paper, yellow, metal
- `ink` (a colour such as #d9a83a; when left out #1b1b1a): the colour of what is printed
- `clear` (true or false; when left out false): it has no paper: only the ink is on the body, as sprayed through a stencil
- `border` (0 to 1; when left out 0): a line round it, so thick as a part of its width: .01
- `round` (0 to 1; when left out 0.015): how round its corners are, as a part of its width
- `font` (block | narrow | wide | mono | stencil | old stencil | serif | slab | script; when left out block): its letters
- `sign` (warning | electric | radiation | biohazard | flammable | toxic | explosive | laser | hot | cold | magnetic | up | fragile | dry | recycle | medical | lift | drop | gear | power | ground | radio | lock | smoke | eye | star | anchor | chevrons | arrow): a sign at its left, beside all rows that lie on no band
- `frame` (none | triangle | ring | disc | diamond | square): what its signs stand in, in place of what each has by itself
- `worn` (0 to 1; when left out 0): how much of it is rubbed and torn off, its corners first. On chipped paint a mask by layer does better: it goes where the paint went
- `facing` (up, down, left, right, front, back, or [x, y, z]): where it is seen from; when left out from where the body looks there
- `depth` (metres): how deep it goes into the body: more lets it lie on what is strongly bent
- `mirror` (x | y | z, or a list): x, y or z, or a list of them: the same on the other side of the body’s own middle

**decal**: a picture of the project pressed on in one place: a label, a sign, a face. Where it is clear, the body shows

- `file` (a text; needed): the picture, a .png, .jpg, .webp or .svg, by its path in the project. Words in an .svg come in a font of the computer: turn them into outlines, or press them on by text
- `at` ([x, y, z] in metres; needed): the place on the body that its middle is at
- `size` (metres; when left out 0.1): how wide it is
- `worn` (0 to 1; when left out 0): how much of it is rubbed and torn off, its corners first. On chipped paint a mask by layer does better: it goes where the paint went
- `facing` (up, down, left, right, front, back, or [x, y, z]): where it is seen from; when left out from where the body looks there
- `depth` (metres): how deep it goes into the body: more lets it lie on what is strongly bent
- `mirror` (x | y | z, or a list): x, y or z, or a list of them: the same on the other side of the body’s own middle

Fonts: round (even lines with round ends, as somebody engraves or plots them); block (plain and sturdy: machines, crates, signs); narrow (the same, condensed: data plates, much in little room); wide (wide and thin, each letter about 1.3 times as wide as it is high: instruments, space ships); mono (each letter as wide as the next: serial numbers, displays); stencil (heavy, cut as a spray stencil is); old stencil (a stencil with serifs: old army and tea crates); serif (of a book: old labels, brass plates, shops); slab (with thick serifs: old machines, posters); script (joined handwriting: names on radios and cars of the fifties).

Signs: warning (an exclamation mark); electric (a flash: high voltage); radiation (radioactive); biohazard (germs); flammable (a flame); toxic (a skull over bones: poison); explosive (a burst); laser (a beam of light); hot (a hot surface); cold (a snow crystal: keep it cold); magnetic (a horseshoe magnet); up (two arrows: this side up); fragile (a wine glass); dry (an umbrella in the rain: keep it dry); recycle (three arrows that go round); medical (an upright cross); lift (a hook: lift it here); drop (a drop: oil, water, fuel); gear (a cog wheel); power (the sign of a switch); ground (earth of a circuit); radio (waves from a mast); lock (a padlock); smoke (a cigarette); eye (an eye: look, or cover it); star (five points); anchor (of a ship); chevrons (three angles of a rank); arrow (to the right).

Frames of signs: none (the sign by itself); triangle (yellow with a black rim: it warns); ring (a red ring with a bar: it forbids); disc (blue with a white sign: it orders); diamond (on its corner with a line within: dangerous goods); square (green with a white sign: it helps).

On a material whose paint chips off (the worn ones), the tool paint lays them right on that paint ("on": "Paint"): a letter is gone where the paint is, and scratches and dirt go over it. That is what makes them part of the thing.

They are as fine as the texture of the body: with 1,024 on a body of 1 m a pixel is about 2 mm, so capitals of 3 cm are sharp and small print is a grey line, as it is on a photo. What has to be read from near gets a thin plate of its own (the part name plate, or a box 0.5 mm thick, set on with onto), and a texture of 512 for that alone.

Stamped, cast and engraved words are text with height: -0.0008 is punched in, 0.001 is cast on. Letters that stand out as a body of their own are the shape text.

## Joins

A group with "join" is one body made of what lies in it. Its children stay: change one, and it is joined anew. The tool group makes one of objects that are there.

**union**: makes one body of them

**subtract**: takes the others away from the first

**intersect**: leaves what all of them share

**hull**: makes the tightest skin around them all

- `join` (union | subtract | intersect | hull): makes one body of what is in the group
- `blend` (metres; when left out 0): how softly its parts run into one another, in metres; 0 is a hard edge
- `detail` (low, normal, high or a number; when left out normal): how finely its curves are drawn: low, normal, high, or a number such as 0.5

Cut: the first child is what is cut, all others are taken away from it. Have them reach a little past its surface, or a thin skin stays. A child with a material gives it to the cut. A join with a material of its own is all of that.

With blend the parts melt into one another: limbs into a body, a spout into a pot. Several materials then run from one colour into the other.

## Modifiers

modifiers is a list; each works on what the one before left, along the shape's own axes. A shape, a join and a file take them. guide mesh has those that work on faces, edges and points, guide sculpt the brushes.

What shapes all of a body:

**bend**: bends it like a stem, from its lower end on

- `angle` (degrees, from -720 to 720; when left out 45): how far its end is turned
- `along` (x | y | z; when left out y): the axis of the shape it goes along
- `to` (x | y | z; when left out x): the axis it leans to
- `from` (0 to 1; when left out 0): where along it that begins: 0 is its lower end; what is before stays as it is
- `until` (0 to 1; when left out 1): and where it ends: what comes after goes along as it is
- `select` (a choice: see guide mesh): only these of its points, and those that soft has go along

**twist**: turns its end against its beginning

- `angle` (degrees, from -3600 to 3600; when left out 90): how far its end is turned
- `along` (x | y | z; when left out y): the axis of the shape it goes along
- `from` (0 to 1; when left out 0): where along it that begins: 0 is its lower end; what is before stays as it is
- `until` (0 to 1; when left out 1): and where it ends: what comes after goes along as it is
- `select` (a choice: see guide mesh): only these of its points, and those that soft has go along

**taper**: makes it thinner or wider towards its end

- `to` (a number, from 0 to 100; when left out 0.5): how wide its end is against its beginning
- `along` (x | y | z; when left out y): the axis of the shape it goes along
- `from` (0 to 1; when left out 0): where along it that begins: 0 is its lower end; what is before stays as it is
- `until` (0 to 1; when left out 1): and where it ends: what comes after goes along as it is
- `select` (a choice: see guide mesh): only these of its points, and those that soft has go along

**subdivide**: cuts each face in smaller ones and rounds it off: a rough cage becomes a soft form

- `times` (a whole number, from 1 to 4; when left out 2): how often

**noise**: pushes its surface in and out by chance: rock, ground, bark, clouds

- `amount` (metres; when left out 0.05): how far at most, in metres
- `size` (metres; when left out 0.3): how wide a bump is, in metres
- `seed` (a whole number, from 0 to 99999; when left out 1): another number gives other bumps
- `select` (a choice: see guide mesh): only these of its points, and those that soft has go along

**lattice**: has a cage of points round it, and what is in the cage goes along when some of them are moved, turned or set wider: the usual way to give a form another stance. A cage is x points wide, y high and z deep, evenly over its box

- `x` (a whole number, from 2 to 8; when left out 3): points of the cage from left to right
- `y` (a whole number, from 2 to 8; when left out 3): from bottom to top
- `z` (a whole number, from 2 to 8; when left out 3): from back to front
- `moves` (a list of { part, by, size, turn }, needed): what is done to the cage, one after the other
  - `part` (a text; when left out all): which of its points: words such as "top", "top front" or "middle", for the rows in between, or rows by their number, "y1 x0", from 0 at the left, at the bottom and at the back
  - `by` ([x, y, z] in metres; when left out [0,0,0]): how far they go
  - `size` (one number or [x, y, z]; when left out [1,1,1]): how far they stand apart from their middle, against before: one number, or one for each axis
  - `turn` ([x, y, z] in degrees; when left out [0,0,0]): how they turn about their middle
- `select` (a choice: see guide mesh): only these of its points, and those that soft has go along; when left out all

**follow**: lays it along a line of points, as a snake or a road: its lower end is at the first of them, and it bends with the line

- `path` ([[x, y, z], …]; needed): the places that it goes through, in a smooth curve
- `along` (x | y | z; when left out y): the axis of the body that is laid along it
- `fit` (true or false; when left out true): it is as long as the path; false leaves it as long as it was, and beyond the end it goes straight on
- `roll` (degrees, from -3600 to 3600; when left out 0): how far it is turned about itself by its end
- `turn` (degrees, from -360 to 360; when left out 0): how far it is turned about itself all along
- `sizes` (a list of { at, size }): how thick it is along the path, against before
  - `at` (0 to 1; when left out 0): where: 0 is its beginning, 1 its end
  - `size` (a number, from 0 to 100; when left out 1): how thick it is there

**wrap**: presses it onto another body: a label on a bottle, a shirt on a chest, a road on a hill

- `onto` (the name of an object; needed): the object, or a group of them
- `offset` (metres, below 0 the other way; when left out 0.001): how far off its surface it lies
- `how` (onto | clear; when left out onto): onto lays every point on the surface; clear only brings those out that are within it or nearer than the offset, so that clothes keep their folds. A sheet for them, which gets its thickness afterwards
- `way` (up, down, left, right, front, back, or [x, y, z]): goes this way until it meets the body, as a stamp does; when left out to its nearest place
- `select` (a choice: see guide mesh): only these of its points, and those that soft has go along; when left out all
- `part` (0 to 1; when left out 1): how much of the way it goes
- `detail` (metres): makes its edges this short first, in metres, so that it can lie on what is round

**cast**: brings it nearer to a ball, a cylinder or a box about its middle, or further away from it

- `to` (ball | cylinder | box; when left out ball): what it becomes
- `part` (a number, from -2 to 2; when left out 0.5): 1 is wholly that, 0 as it is; below 0 it goes away from it
- `radius` (metres; when left out 0): the radius of the ball or the cylinder, or half the side of the box; 0 is what it has in the mean
- `along` (x | y | z; when left out y): the axis of the cylinder
- `select` (a choice: see guide mesh): only these of its points, and those that soft has go along; when left out all

**stretch**: makes it longer and thinner by as much, or shorter and thicker, so that it fills as much as before: rubber, dough, a jump in a cartoon

- `by` (a number, from 0.05 to 20; when left out 1.5): how long it is against before
- `along` (x | y | z; when left out y): the axis that it is stretched along
- `ends` (true or false; when left out false): its ends stay as wide as they are, and its middle gives way
- `select` (a choice: see guide mesh): only these of its points, and those that soft has go along; when left out all

**shear**: has it lean to a side with its foot in place and its layers level, as italic letters do

- `angle` (degrees, from -80 to 80; when left out 15): how far it leans
- `along` (x | y | z; when left out y): the axis that leans
- `to` (x | y | z; when left out x): the axis it leans to
- `select` (a choice: see guide mesh): only these of its points, and those that soft has go along; when left out all

**displace**: pushes its surface in and out by a pattern: hills, stone, bricks, scales, bark, waves, or by a picture of heights

- `pattern` (soft | rough | ridged | cells | cracks | pores | warts | waves | bark | scales | bricks | weave; when left out soft): soft, soft hills, as of clay or cloth; rough, rough on every scale, as broken stone; ridged, sharp ridges with valleys between, as mountains and wrinkles; cells, pebbles that lie side by side; cracks, thin cracks between flat pieces, as dry earth; pores, small round dents, as in skin or an orange; warts, small round bumps, as on a toad; waves, even waves that run along y; bark, long furrows up and down, as bark; scales, scales that lie over one another, as of a fish or a dragon; bricks, bricks with their joints between, twice as wide as high; weave, threads over and under one another, as cloth
- `height` (metres, below 0 the other way; when left out 0.02): how far it goes out or in at most, in metres; below 0 what stood out goes in
- `size` (metres; when left out 0.2): how wide one bump, brick or scale is, in metres, or the picture
- `file` (a text): a picture of heights in the place of a pattern, by its path in the project (.png, .jpg, .webp): light goes out by the height; best is a .png of 16 bits
- `lay` (sides | places; when left out sides): how the picture lies on it: sides again and again from all six sides, size wide, without seams; places by its own places for pictures (uv), once over the whole square: for a map that was made for this body
- `ground` (0 to 1): the grey of the picture that stays where it is: 0, 0.5 or 1; when left out what most of it is
- `turn` (degrees, or [x, y, z] of them; when left out [0,0,0]): how it is turned about x, y and z; a number alone turns a picture on each side where it lies
- `seed` (a whole number, from 0 to 99999; when left out 1): another number gives another one of the kind
- `way` (up, down, left, right, front, back, or [x, y, z]): pushes this way; when left out the way the surface looks
- `select` (a choice: see guide mesh): only these of its points, and those that soft has go along; when left out all
- `detail` (metres): how short its edges are made first, in metres; when left out a sixth of the size, or as short as the picture needs, and 0 leaves them
- `within` (true or false; when left out false): makes only those edges short that lie where select says, and not all of the body

**smooth**: takes small bumps out of all of a body, and leaves its form and what it holds as they are. relax evens out chosen points between those beside them; the brush smooth of sculpt does it where it goes

- `size` (metres): what is smaller than that goes, in metres; when left out twice as long as its edges are
- `part` (0 to 1; when left out 1): how much of it
- `form` (true or false; when left out false): leaves only the large form, as a stroke of sculpt with keep has it: for a size many times as long as the edges are, where the usual way does not reach
- `select` (a choice: see guide mesh): only these of its points, and those that soft has go along; when left out all

**drape**: lets it fall as cloth until it lies on other objects or hangs where it is pinned: a tablecloth, a cape, a flag. It begins where it is: put a sheet (a plane) over what it falls on

- `over` (a name, or a list): the objects it falls on, by name; a group stands for all in it
- `pin` (a choice: see guide mesh): the points that are held
- `gap` (metres; when left out 0.004): how far from their surface it lies: about its thickness
- `stiff` (0 to 1; when left out 0.2): 0 is silk, 1 is felt
- `time` (a number, from 0.1 to 20; when left out 3): for how many seconds it falls: less is still in the air
- `wind` ([x, y, z] in metres; when left out [0,0,0]): the wind that blows at it, in metres a second, such as [4, 0, 1] for a flag
- `way` (up, down, left, right, front, back, or [x, y, z]; when left out down): which way it falls
- `detail` (metres): how short its edges are made first, in metres: folds need several each, and to lie around a thin rim they are no longer than that is thick; when left out a 32nd of its longest side, and 0 leaves them

**like**: moves as another object does in one of its forms, each point as far as the place of that object goes that is nearest to it. It is for the forms of a light version: "forms": { "smile": { "modifiers": [{ "kind": "like", "over": "Head high", "form": "smile" }] } }. The tool light makes them

- `over` (the name of an object; needed): the object that it goes along with, or a group: as it is by itself, wherever the two stand
- `form` (a text; needed): which form of that object, all of it
- `select` (a choice: see guide mesh): only these of its points go along, and those that soft has in part; when left out all

Another mesh of the same form:

**remesh**: gives it an even mesh, nearly all of faces with four corners, by what it fills: parts that overlap become one skin, holes are closed. What brushes work on best. Materials, tags, masks and colours stay where they were, a uv does not. The rims of thin plates come out ragged, unless its faces are far smaller than they are thick: finer keeps them

- `edge` (metres): how long its edges are, in metres: a quarter of the narrowest brush, and less than half of its thinnest part
- `faces` (a whole number, from 50 to 1000000): or about how many faces it has; when neither is said as many as it had, but 5000 at least and 125000 at the most. Say it before you sculpt: with more than 250000 a body of few round faces comes out a little smaller
- `sharp` (true or false; when left out true): keeps its sharp edges; false rounds them off by the width of a face
- `wall` (metres; when left out 0): of a body that is not closed: makes a wall of this thickness of it. 0 closes its holes

**fewer**: takes faces away where that shows least, for a game or a web page. Open rims, sharp edges, borders of materials and tags and the seams of its uv stay

- `part` (0 to 1, from 0.001; when left out 0.5): how many stay, as a part of its triangles
- `to` (a whole number, from 4 to 1000000): or how many triangles stay

**finer**: cuts faces in smaller ones, evenly, and leaves its form as it is: so that a part of it can bend, or be sculpted

- `edge` (metres; needed): how long an edge may be at most, in metres
- `select` (a choice: see guide mesh): which faces; when left out all

**quads**: puts pairs of triangles together to faces with four corners, which are cut in loops and smoothed better

- `angle` (degrees, from 0 to 90; when left out 30): by how much two of them may turn at most

**flow**: gives it a light mesh, or makes one over a dense object, all of faces with four corners, whose edges run along lines that you draw and along the form elsewhere: long loops, few points without four edges, faces that are smaller where the form is. What a sculpt becomes for a game, for bones and for a uv. A closed body stays closed, and one with walls keeps both their sides. Sharp edges that are there stay

- `over` (the name of an object): takes its form of this object, or of a group of them, instead of itself, as that is by itself, wherever the two stand: so the sculpt stays, and the light body is an object of its own with { "shape": "mesh" }, best with the position, rotation and scale of the sculpt
- `faces` (a whole number, from 8 to 250000): about how many faces it has, each of them two triangles; 3000 when neither this nor edge is said
- `edge` (metres): or how long its edges are where the form is plain
- `mirror` (x | y | z, or a list): makes the side where x (or y, z) is above 0, and has the other be that one in a mirror, to the last bit; there is a line in the middle then. Lines need to be said on one side only
- `dense` (a list of { at, radius, times }): where the faces are smaller than elsewhere, as at a face or a hand
  - `at` ([x, y, z] in metres; needed): the middle of the place
  - `radius` (metres; needed): how far it goes
  - `times` (a number, from 1 to 6; when left out 2): how many times as short their edges are
- `lines` (a list of { path, closed, ring, way, round, radius, rings, sharp }): lines on its surface that its edges run along, each one of path, ring, round, sharp
  - `path` ([[x, y, z], …]): places on the surface that the line goes through, in a smooth curve
  - `closed` (true or false; when left out false): with path: it goes on from its last place to its first, as round a mouth
  - `ring` ([x, y, z] in metres): or a place: the line goes from there all the way round, as round a neck, a wrist or an elbow
  - `way` (up, down, left, right, front, back, or [x, y, z]): with ring: which way that looks, as up for a level one; when left out the way in which it is shortest
  - `round` ([x, y, z] in metres): or a place that rings lie about, as an eye, or the middle of a hole that they go round
  - `radius` (metres): with round: how far from the place the outermost lies
  - `rings` (a whole number, from 1 to 12; when left out 2): with round: how many, evenly from the place out to there
  - `sharp` (degrees, from 5 to 170): or its sharp edges: all that turn by more than this

**lighter**: takes its form from another object, a high-poly one, with few faces, and gives each of them a place on a picture, for bake to put the bumps of the other on it. Tags and marks of the other are there on it too, at the same places. What the shape was before does not count: { "shape": "mesh", "modifiers": [{ "kind": "lighter", "over": "Helmet high", "triangles": 5000 }] }. The tool light makes all of that

- `over` (the name of an object; needed): the object whose form it takes, or a group of them: as it is by itself, wherever the two stand. What is hidden in a group stays out, but for a high-poly part: that is in it, and its own light version is not
- `triangles` (a whole number, from 20 to 1000000; when left out 5000): how many triangles it has at most
- `how` (parts | fewer | soft | even): parts builds it anew out of the same parts, each with few faces: for all that is made of parts. fewer takes faces of the sculpt itself away and keeps each edge: machines, weapons, what is cut. soft leaves out of the form first what is finer than its faces can show: skin, stone, cloth, and all that is rough. even is a mesh of four-cornered faces of one size, for what bends or is edited; its outline is worse. When left out the first two are tried, and the one is taken that lies nearer, or soft where both lie about as near
- `loose` (metres): parts of the other that hang on nothing and are no longer than this stay out of its form as a whole, and are only in its bumps: bolts, rivets, stitches. When left out it is as long as one of its faces, or as much longer as it takes to come down to so few triangles; 0 has all of them in it
- `inside` (true or false; when left out false): true keeps the faces that nobody sees from outside, such as the walls of a room that one walks into

A place for pictures and paint:

**unwrap**: gives each face a place on the square of a picture. Only pictures of the project need it (map, normalMap, …): layers and paint find their places by themselves

- `how` (smart | box | cylinder | ball | plane | keep; when left out smart): smart in pieces that look about one way and end at sharp edges, with little stretch; box from the six sides, as a box is wrapped; cylinder once round an axis, as a label on a tin; ball as a map of the world; plane as it is seen from one side, what lies behind with it; keep the pieces it has already, only packed anew
- `select` (a choice: see guide mesh): only these faces, the others keep their places; all when left out
- `seams` (a choice: see guide mesh): with smart: the edges along which it is cut open, in the place of those it would find, such as { "sharp": 60 } or { "loop": [0, 1, 0] }
- `angle` (degrees, from 10 to 85; when left out 60): with smart: how far the faces of one piece look away from its middle: less makes more pieces with less stretch
- `size` (metres; when left out 0): how many metres of the body one picture covers, which goes on beyond that again and again; 0 has all of the body in one picture
- `strips` (true or false; when left out false): with smart: a long thin body, a blade or a pole, has its pieces cut across and laid side by side where they would leave most of the square empty. The cuts follow edges of the body: a few loops round it (loopcut) give them their place
- `margin` (0 to 1; when left out 0.006): how far apart the pieces stand, as a part of the square
- `from` (up, down, left, right, front, back, or [x, y, z]; when left out front): with plane: the side that it is seen from
- `along` (x | y | z; when left out y): with cylinder and ball: the axis it goes round
- `turn` (degrees, from -360 to 360; when left out 0): turns the picture on it

## Mesh

What works on parts of a body stands in its modifiers with all else, and the tool mesh adds to them. Places are told in the body's own place, before its origin, position, rotation and scale; the tools mesh, sculpt and probe also take and tell them in the scene.

Each op works on what the one before left. Numbers of faces and points change with every cut, so choose by where things look and lie, by { "tag": "new" }, or by a name that tag gave. A limb: inset a face, circle and extrude { "tag": "new" } with a smaller size, bend or through. A panel: inset with each and a depth below 0, then bevel { "tag": "new", "outline": true }. A mug's handle: loopcut the wall into rows, then bridge two of its faces with bow 1. A soft form: a rough cage of four-cornered faces, hold or two loopcuts near what stays crisp, then subdivide. A symmetrical one: work on one half, then mirror.

What works on its faces, edges and points:

**extrude**: pulls faces out of the body, or pushes them into it, with walls behind them: a limb, a horn, a chimney, a recess. Its end is "new", its walls are "around". Open edges are pulled into new faces

- `select` (a choice: see guide mesh; needed): which faces; or which open edges, such as { "rim": true }
- `by` (metres, below 0 the other way): how far, in metres: above 0 outwards, below 0 into the body
- `what` (faces | edges): which of the two is chosen; when left out edges where the choice has a word that is about them, as rim, loop or outline, and else faces
- `along` (up, down, left, right, front, back, or [x, y, z]): which way; when left out each part goes where its faces look, and an edge where its surface goes on
- `each` (true or false; when left out false): pulls every face by itself, in place of all that hang together as one
- `swell` (true or false; when left out false): has each point go along its own normal, so that a curved part or a band round a body grows evenly
- `steps` (a whole number, from 1 to 128): rows of walls; when left out 1, and more where it bends
- `size` (a number, from 0 to 100; when left out 1): how large its end is against its beginning; 0 makes a tip
- `twist` (degrees, from -3600 to 3600; when left out 0): how far its end is turned about the way it goes
- `bend` (degrees, from -720 to 720; when left out 0): how far it bends on its way, as a horn or a finger does
- `to` (up, down, left, right, front, back, or [x, y, z]): which way it bends; when left out up, or to the front where it goes up or down
- `through` ([[x, y, z], …]): places that it goes through one after the other, in place of by: an arm, a tail, a handle
- `on` (the name of an object): with open edges: has the new faces go on over the surface of this object, as that is by itself: the next row of a light mesh on its sculpt. Each point goes its own way there, unless along says one for all
- `mirror` (x | y | z, or a list): with on: does the same on the other side of the middle, where x (or y, z) is 0: what is alike on both sides stays so to the last bit, and what lies in the middle stays there. For what was made with mirror

**inset**: makes faces smaller within their own outline, with a frame around them: a panel, a window, the ground for a limb. What is inside is "new", the frame is "around"

- `select` (a choice: see guide mesh; needed): which faces
- `by` (metres; when left out 0.05): how wide the frame is, in metres
- `depth` (metres, below 0 the other way; when left out 0): how far what is inside then goes out, or in when it is below 0
- `each` (true or false; when left out false): gives every face a frame of its own, in place of one around all that hang together

**bevel**: cuts edges off, flat or round, or corners: what makes a thing look made. The strips are "new"

- `select` (a choice: see guide mesh; needed): which edges, such as { "sharp": 30 } for all of a box, or { "tag": "new", "outline": true }
- `width` (metres; when left out 0.02): how far from the edge it begins on both faces, in metres
- `steps` (a whole number, from 1 to 16; when left out 1): rows of faces across it: 1 is one flat cut, 3 is round
- `round` (0 to 1; when left out 1): with steps: 1 is truly round, 0 flat
- `what` (edges | points; when left out edges): points cuts the chosen corners off, and leaves the edges

**loopcut**: cuts a band of four-cornered faces across, all round the body: rows to pull, move and bend. Two of them near an edge keep it crisp under subdivide. With more than one the bands between them are "new", those beside them "around"

- `near` ([x, y, z] in metres; needed): a place on or near one of the edges that are cut across: to cut a pillar in rings, a place on one of its upright edges
- `count` (a whole number, from 1 to 64; when left out 1): how many cuts
- `here` (true or false; when left out false): has a single cut go through that very place, in place of the middle
- `slide` (a number, from -0.98 to 0.98; when left out 0): moves them along: towards 1 to the end of the edge that is nearer to the place, towards -1 to the other
- `spread` (0 to 1): with more than one: how much of the edge lies between the first and the last, 0.9 has them near both ends; when left out they are even

**knife**: cuts straight through along a plane, and takes one side away when it is told to. The face that closes the cut is "new"; without one the faces that were cut are

- `at` ([x, y, z] in metres; when left out [0,0,0]): a place that the plane goes through
- `way` (up, down, left, right, front, back, or [x, y, z]; when left out up): which way the plane looks: up is a level cut
- `keep` (both | ahead | behind; when left out both): what stays: all of it, only what lies ahead of the plane, where it looks, or only what lies behind it
- `close` (true or false; when left out true): closes the hole where a side was taken away
- `select` (a choice: see guide mesh): cuts only these faces; when left out all

**divide**: cuts faces in smaller ones and keeps their form: detail where it is needed, for a brush, a limb or a dent. The small ones are "new"

- `select` (a choice: see guide mesh; needed): which faces
- `times` (a whole number, from 1 to 6; when left out 1): how often: each time every face becomes as many as it has corners

**connect**: cuts faces from point to point, or from the middle of one edge to that of the next: a new edge just where it is wanted. The faces that were cut are "new"

- `select` (a choice: see guide mesh; needed): which points, two or more of a face; or which edges
- `what` (points | edges; when left out points): edges goes from the middle of each chosen edge to that of the next one of the same face

**bridge**: joins two open rims, or two groups of faces which it takes away, by a tunnel or a handle: a hole through a body when they lie on two sides of it, a handle when they look the same way and it bows, one limb with another. What is between them is "new"

- `from` (a choice: see guide mesh; needed): the faces at one end, all in one piece; or an open rim, by a place near it: { "rim": [0, 1, 0] }
- `to` (a choice: see guide mesh; needed): the faces at the other end, or the other rim: as many edges round it give the best mesh
- `steps` (a whole number, from 1 to 128): rows of faces between them; when left out 1, and 12 where it bows
- `bow` (a number, from 0 to 5; when left out 0): how far it goes out before it turns to the other end: 0 is straight, 1 is as round as half a circle, for the handle of a mug
- `twist` (degrees, from -3600 to 3600; when left out 0): turns it on its way: by whole edges, as near to this as they allow
- `size` (a number, from 0.01 to 100; when left out 1): how thick it is in the middle, against its ends

**fill**: closes open rims with faces, which are "new"

- `select` (a choice: see guide mesh): which rims, by any of their edges, or a place near one: { "rim": [0, 1, 0] }; when left out all that are open
- `how` (face | fan | grid; when left out face): face is one face with as many corners as the rim has, fan has a point in the middle, grid is rows of four-cornered faces, for what is to be bent, brushed or subdivided
- `out` (metres, below 0 the other way; when left out 0): with fan and grid: how far its middle stands out, in metres

**delete**: takes faces away and leaves the body open there: fill, bridge or solidify go on from the rim

- `select` (a choice: see guide mesh; needed): which faces

**dissolve**: takes edges, points or faces out and leaves the surface closed: what was beside them is one face, which is "new"

- `select` (a choice: see guide mesh; needed): which faces, edges or points
- `what` (faces | edges | points; when left out faces): faces makes all that hang together one; edges makes the two faces beside each one; points makes all faces round each one

**merge**: makes points one: those that lie very near to one another, which welds seams and doubles, or all that are chosen

- `select` (a choice: see guide mesh): which points; when left out all
- `how` (near | one | parts; when left out near): near makes those one that lie closer together than within says, one makes all of them one in their middle, parts makes each patch that hangs together one point
- `within` (metres; when left out 0.001): with near: how close, in metres

**split**: sets faces loose from the rest, as a sheet of their own in the same place; it is "new". With copy the body stays whole and the sheet lies on it: solidify makes a plate or a cover of it

- `select` (a choice: see guide mesh; needed): which faces
- `copy` (true or false; when left out false): leaves those faces where they are as well

**move**: moves, turns and sizes faces, edges or points, all with one centre. With soft in the choice what lies around goes along, less and less

- `select` (a choice: see guide mesh; needed): what moves; soft in it has the points beyond go along, such as { "near": [0, 1, 0], "radius": 0.1, "soft": 0.3 }
- `by` ([x, y, z] in metres; when left out [0,0,0]): how far, [x, y, z] in metres
- `turn` ([x, y, z] in degrees; when left out [0,0,0]): how it is turned about x, y and z, in degrees
- `size` (one number or [x, y, z]; when left out [1,1,1]): how large it becomes, one number or one for each axis
- `out` (metres, below 0 the other way; when left out 0): how far each point goes along its own normal, in metres: above 0 swells it, below 0 draws it in
- `limit` (a number, from 1 to 12; when left out 12): how many times as far as out a point on an edge goes at the most, for both its sides to go out evenly: 2 keeps a thin edge from flying off
- `about` ([x, y, z] in metres): the place that it is turned and sized about; when left out the middle of what is chosen
- `each` (true or false; when left out false): turns and sizes each patch that hangs together about its own middle
- `on` (the name of an object): has what it moves stay on the surface of this object, as that is by itself: a light mesh on its sculpt, wherever the two stand

**level**: lays points on one plane: a flat top, a straight cut, a foot that stands

- `select` (a choice: see guide mesh; needed): which faces, edges or points
- `way` (up, down, left, right, front, back, or [x, y, z]): which way the plane looks, up for a level one; when left out as they lie on the whole
- `at` ([x, y, z] in metres): a place that the plane goes through; when left out their middle
- `part` (0 to 1; when left out 1): how far they go there: 0.5 is half of the way

**circle**: makes the outline of faces, or loops of edges, a circle: the ground for a limb, a neck, a spout or a hole

- `select` (a choice: see guide mesh; needed): faces, whose outline becomes round, or a loop of edges, such as { "loop": [0, 1, 0.5] }; each patch by itself
- `radius` (metres): its radius in metres; when left out as far out as they are on the whole
- `even` (true or false; when left out true): spreads the points evenly round it
- `flat` (true or false; when left out true): lays it on a plane
- `part` (0 to 1; when left out 1): how far they go there: 0.5 is half of the way

**slide**: moves a loop of edges, or points, along the edges that lead away from it: a seam or a row goes elsewhere and the form stays

- `select` (a choice: see guide mesh; needed): which edges or points, such as { "loop": [0.5, 0, 0.5] }
- `to` (up, down, left, right, front, back, or [x, y, z]; needed): which way
- `part` (a number, from 0.001 to 0.98; when left out 0.5): how far along the edge that leads there: 0.5 is half of it
- `on` (the name of an object): has what it moves stay on the surface of this object, as that is by itself: a light mesh on its sculpt, wherever the two stand

**relax**: evens points out between those beside them: takes dents and crowding away after moving things about. What is not chosen stays, and holds the rest

- `select` (a choice: see guide mesh; needed): which faces, edges or points; without keep or on all of a body draws it together a little
- `times` (a whole number, from 1 to 200; when left out 5): how often: the more, the smoother
- `part` (0 to 1; when left out 0.5): how far each goes at a time
- `keep` (true or false; when left out false): has them slide over the surface only, so that the form stays and just the faces get even. Open rims stay too: their points spread along them, and their corners stay
- `on` (the name of an object): has what it moves stay on the surface of this object, as that is by itself: a light mesh on its sculpt, wherever the two stand. Open rims stay as with keep
- `mirror` (x | y | z, or a list): does the same on the other side of the middle, where x (or y, z) is 0: what is alike on both sides stays so to the last bit, and what lies in the middle stays there. For what was made with mirror

**solidify**: gives a surface a thickness: an open one becomes a closed body with an edge all round, a closed one becomes hollow. The new side is "new", the edge is "around"

- `by` (metres; when left out 0.02): how thick, in metres
- `side` (in | out | both; when left out in): to which side of the surface it grows
- `select` (a choice: see guide mesh): only some pieces that hang together with nothing else, such as a sheet that split set loose; when left out all

**mirror**: makes one side of the body the mirror of the other: it is cut in the middle, and what stays is there a second time, in one piece with it. Work on one half of a face or a creature, then mirror. The mirrored half is "new"

- `from` (up, down, left, right, front, back, or [x, y, z]; when left out right): the side that stays; the other one goes, and becomes its mirror
- `at` ([x, y, z] in metres): a place in the middle, where the mirror stands; when left out the middle that the body was made about

**boolean**: cuts another object out of the body, joins it on, or leaves what both share. That object stays as it is, so hide it: hidden true. The faces that come of it are "new" and have its material when it has one. Both have to be closed

- `with` (the name of an object; needed): the other object, by its name: a shape, a join, a file, or a group of them. Have it reach a little past the surface
- `how` (subtract | union | intersect; when left out subtract): subtract takes it away, union joins it on, intersect leaves what both share

**hold**: keeps edges sharp under every subdivide that comes after it, wholly or in part, and has them drawn as edges

- `select` (a choice: see guide mesh; needed): which edges, such as { "sharp": 60 }
- `part` (0 to 1; when left out 1): how strongly: 1 stays as it is, 0.5 gets a small round, 0 lets go of them again

**shade**: says from which turn on an edge is drawn as an edge: 0 shows every face flat, 180 draws all as one smooth surface. The form stays

- `angle` (degrees, from 0 to 180; when left out 40): how far two faces have to turn, in degrees

**triangulate**: cuts faces in triangles, for a game or a printer that takes no others, or for a low-poly look. It is seldom needed: what is drawn and exported is cut anyway

- `select` (a choice: see guide mesh): which faces; when left out all

**flip**: has faces look the other way. outward does it for a whole body, just where it is needed

- `select` (a choice: see guide mesh): which faces; when left out all

**outward**: has all faces look out of the body, and those round a hollow into it: mends a file whose faces look all ways

**lay**: lays faces with four corners on the surface of another object, by hand: a quad, a strip along a line, a band round a limb or an eye, a patch between four lines. Their corners lie on that surface, or become points of this mesh that are near. For a light mesh over a sculpt where flow is not to decide, and for what is missing in one. What it lays is "new"

- `over` (the name of an object; needed): the object that they lie on, as the sculpt, or a group: as it is by itself, wherever the two stand
- `faces` (a list of { quad, strip, closed, ring, radius, way, width, count, patch, along, across, mirror }, needed): the pieces, each one of quad, strip, ring, patch; a later one joins those before it
  - `quad` ([[x, y, z], …]): four places: one face with its corners there
  - `strip` ([[x, y, z], …]): or places that a row of faces goes along, in a smooth curve
  - `closed` (true or false; when left out false): with strip: it goes on from its last place to its first
  - `ring` ([x, y, z] in metres): or a place: with radius a band of faces round it, as about an eye; without one a band from there all the way round what it is on, as round an arm
  - `radius` (metres): with ring: how far the middle of the band is from the place
  - `way` (up, down, left, right, front, back, or [x, y, z]): with ring and no radius: which way the ring looks; when left out the way in which it is shortest
  - `width` (metres): with strip and ring, needed there: how wide it is
  - `count` (a whole number, from 1 to 2000): with strip and ring: how many faces it has along it; when left out as many as make them square
  - `patch` ([[[x, y, z], …], …]): or four paths, the sides of a field of faces, one after the other round it. A side along points that are there already goes from one of them to the next
  - `along` (a whole number, from 1 to 500): with patch: how many faces lie along its first side and its third
  - `across` (a whole number, from 1 to 500): with patch: how many lie along its second side and its fourth
  - `mirror` (x | y | z, or a list): lays the same on the other side of the middle, where x (or y, z) is 0, to the last bit. What goes over the middle is said on one side only, and what ends there meets its mirror
- `weld` (metres): how near a corner has to be to a point that is there to become that one; when left out 0.4 of how long the edges of the piece are
- `alone` (true or false; when left out false): has only these faces be there, whatever the body was before: how a light mesh by hand begins, { "shape": "mesh", "modifiers": [{ "kind": "lay", "over": "Head high", "alone": true, "faces": […] }] }; those of later changes come to them

**tag**: gives faces a name, which a choice of what comes after finds them by, also when they were cut since

- `select` (a choice: see guide mesh; needed): which faces
- `name` (a text; when left out part): the name

**mark**: marks points from 0 to 1 under a name: a mask for brushes and for what moves points

- `select` (a choice: see guide mesh; needed): which points; soft lets it fade out
- `name` (a text; when left out mask): the name
- `value` (0 to 1; when left out 1): how strongly
- `how` (add | less | only; when left out add): add takes the stronger of what was there and this, less takes this away from it, only forgets what was there

**dress**: gives some of its faces a material of their own

- `select` (a choice: see guide mesh; needed): which faces
- `material` (a text): the name of a material of the scene, or nothing for that of the object

A choice says which faces, edges or points: { "facing": "up" }, { "near": [0, 1, 0], "radius": 0.1 }, a name for a tag, or "all". What it says holds all at once:

- `all` (true): all of it
- `facing` (up | down | left | right | front | back, or [x, y, z]): faces that look that way
- `within` (degrees; when left out 45, and 20 with side): with facing: how far they may look past it; with side: how far two faces of it may turn
- `box` ([[x, y, z], [x, y, z]]): what lies in a box, by its least and its greatest corner
- `near` ([x, y, z]): the one nearest to a place; with radius, all that lie in a ball about it
- `radius` (metres): with near: how large that ball is
- `loop` ([x, y, z]): the loop of edges that goes through the edge nearest to a place: one near the middle of an edge, as at a corner several are as near
- `ring` ([x, y, z]): the band of faces across the edge nearest to a place, such as the one between two cuts, or the edges that it crosses
- `part` ([x, y, z]): all that hangs together with the face nearest to a place
- `side` ([x, y, z]): the whole flat or gently curved side that the face nearest to a place is of, up to where it turns: one side of a box, all round a pipe
- `sharp` (degrees): edges whose faces turn by at least that much
- `rim` (true, or [x, y, z]): open edges, with a face on one side only; with a place the whole of the rim that is nearest to it
- `outline` (true): only the edges around the faces that the rest says, not those between them
- `tag` (a name, or a list): faces that were given that name; "new" are those that the change before made: the end of an extrude or an inset, the strips of a bevel; "around" are the walls that it made around them
- `mark` (a name): points as strongly as a mark says
- `material` (a name, or a list): faces of that material
- `faces` ([0, 4, …]): faces by their numbers
- `points` ([0, 4, …]): points by their numbers
- `every` (a whole number): only each second, third … of them, in the order of their numbers, such as every other side of a cylinder
- `grow` (a whole number): that many rows more round it, or fewer when it is below 0
- `soft` (metres): points beyond it go along, less and less up to that far
- `any` ([choice, …]): what one of several choices says
- `not` (choice): without what that choice says

forms are what a body can turn into: { "smile": { "value": 0, "modifiers": […] } }, where modifiers only move its points. change keeps what you do not say of one, so { "forms": { "smile": { "value": 1 } } } shows it, and null takes one away. A clip moves how much there is of one: "form smile": [[0, 0], [1, 1]].

- `value` (a number, from -2 to 2; when left out 0): how much of it there is at rest: 0 none, 1 all
- `from` (a text): of a body out of a 3D file, which form of the file it is

## Sculpt

Strokes push and pull the surface of a body as fingers do clay. The tool sculpt takes them, and looks at what came of them. The shortest one is { "brush": "draw", "at": [0, 0.2, 0.1], "radius": 0.05 }: its height goes by its radius. One that goes along has a "path" of places.

The brushes:

- `draw`: raises the surface, or lowers it with a strength below 0
- `clay`: puts on a flat layer of clay that fills what is lower first; below 0 it takes one off
- `inflate`: blows up: each point goes out the way it looks itself
- `layer`: raises all under it by the same height, with a steep rim: a plate, a badge, a lip; below 0 a recess
- `crease`: cuts a sharp fold and draws its sides together: height is how deep it cuts, below 0 a sharp ridge stands out
- `pinch`: draws the surface together toward the stroke, so that an edge gets sharper; below 0 it spreads it
- `smooth`: smooths out what is small against its radius, only where it goes: the modifier smooth does all of a body
- `flatten`: makes it flat: what stands out goes down, what lies deep comes up
- `scrape`: takes off what stands out, down to a plane
- `fill`: fills what lies deep, up to a plane
- `pattern`: puts a pattern in it: pores, scales, bark, cracks, or a picture of yours that goes on and on
- `stamp`: has a picture stand out of the surface, one print of it or one after the other along a path: scars, letters, bolts, stitches, skin; below 0 it goes in
- `grab`: takes hold of what is under it and moves it along, on both sides of a thin part. On a way that is long for its radius it pushes on what lies ahead, and folds nothing
- `snake`: pulls a horn, a tentacle or a branch out along its path; radius says how thick it is at each place
- `twist`: turns what is under it about the way that it looks there
- `grow`: makes what is under it larger about its place, or smaller with a strength below 0

stamp presses a picture of the project in, and pattern and the modifier displace take one with file in the place of a pattern. Light goes out by the height and dark stays, or goes in where the ground is grey; what is clear is left alone. A .png of 16 bits is best, one of 8 bits is evened out, .jpg and .webp work as well. A print lies on the surface as a sticker, so nothing is smeared over a round form; the longer side of the picture is as wide as twice the radius. It stands upright, turn turns it, a path has one print after the other. The mesh gets as fine under it as the picture needs: many small prints make it heavy, so for pores and scars strewn all over paint a layer with height instead, and press only what stands out.

keep says what a stroke leaves alone: with keep 0.02 it shapes the form beneath, and all that is smaller than 2 cm, pores, folds, a scar, stays on top of it, as high as it was and turned with it. So a nose can still be moved once the skin is done. Where the form is drawn out its detail is too: the further a grab goes for its radius, the longer a round bolt becomes. It goes with every brush that shapes a form, on any mesh, and adds no points. A brush should be wider than keep. The tool shows with without how the body is when that detail is left out.

The patterns, of the brush pattern and of the modifier displace:

- `soft`: soft hills, as of clay or cloth
- `rough`: rough on every scale, as broken stone
- `ridged`: sharp ridges with valleys between, as mountains and wrinkles
- `cells`: pebbles that lie side by side
- `cracks`: thin cracks between flat pieces, as dry earth
- `pores`: small round dents, as in skin or an orange
- `warts`: small round bumps, as on a toad
- `waves`: even waves that run along y
- `bark`: long furrows up and down, as bark
- `scales`: scales that lie over one another, as of a fish or a dragon
- `bricks`: bricks with their joints between, twice as wide as high
- `weave`: threads over and under one another, as cloth

How to go about it: begin with a body that has about the form, a ball or a soft join of a few. Have remesh give it an even mesh, with edges a quarter as long as the narrowest brush, or say detail with a stroke, which makes the mesh finer under it alone. First the large forms with wide strokes (grab, draw, clay), then smaller ones and creases, each some three times as narrow as before, stamps and patterns last. To change a large form after that, say keep. Look after every few strokes. Take the last ones back rather than mend them with more. smooth between the steps, with the width of what it is to even out. mirror does both sides at once.

Places are told in the body's own place, as its modifiers have them; the tool sculpt takes them as they are in the scene, unless it is told places "body". They need not be on the surface, only nearer to it than the radius. mirror goes by the body's own axes.

Brushes:

**sculpt**: works on it with brushes, one stroke after the other

- `strokes` (a list of { brush, at, path, curve, radius, strength, height, by, angle, falloff, way, mirror, mask, detail, through, keep, pattern, file, ground, size, turn, spacing, follow, scatter, vary, seed }, needed): the strokes in their order. The shortest is a brush, a place and a radius
  - `brush` (draw | clay | inflate | layer | crease | pinch | smooth | flatten | scrape | fill | pattern | stamp | grab | snake | twist | grow; needed): what it does there
  - `at` ([x, y, z] in metres): the place on the surface where it works; it goes to the nearest place of it
  - `path` ([[x, y, z], …]): or places that it goes through, one after the other. Between them it stays on the surface; only snake goes through the air
  - `curve` (true or false; when left out true): a path of three places or more is a curve through them; false goes straight from one to the next
  - `radius` (metres, or a list; needed): how far it reaches from its place, in metres, or one for each place of the path: a brow of 5 cm has about 0.02
  - `strength` (a number, from -4 to 4; when left out 1): how strongly; 1 is as much as usual, below 0 it goes the other way. At 1 draw goes 0.3, clay goes 0.16, inflate goes 0.3, layer goes 0.14, crease goes 0.25, pattern goes 0.08, stamp goes 0.1 of its radius
  - `height` (metres, below 0 the other way): how far it goes in its middle, in metres, in the place of strength, for draw, clay, inflate, layer, crease, pattern, stamp: above 0 out of the body and below 0 into it, but for crease, which goes in above 0; with a way, that way. With a list of radii it goes so far where that is largest, and less where the stroke is thinner, but for layer, stamp; for flatten, scrape, fill how much further out the plane lies, or in below 0
  - `by` ([x, y, z] in metres): for grab: how far and which way, such as [0, 0.1, 0]
  - `angle` (degrees, from -720 to 720; when left out 45): for twist: how far it turns
  - `falloff` (soft | round | sharp | cone | flat): how it fades out toward its rim: flat works evenly nearly to there, sharp only in its middle. When left out soft for draw, inflate, pinch, smooth, grab, twist, grow; sharp for crease; flat for clay, layer, flatten, scrape, fill, pattern, snake
  - `way` (up, down, left, right, front, back, or [x, y, z]): goes this way, and not the way that the surface looks; for twist the axis
  - `mirror` (x | y | z, or a list): does the same on the other side: "x" for left and right, across the middle of the body's own place, or several of x, y and z
  - `mask` (a choice: see guide mesh): only there: the name of a mark, or of a tag, or a choice; { "not": … } for all but that
  - `detail` (metres): makes the mesh under it as fine as this, in metres, or as coarse. When left out the mesh stays as it is, but for pattern, stamp, snake, which make what they need; 0 keeps it there too
  - `through` (true or false; when left out false): takes all within its radius, also what looks away or hangs together elsewhere: a thin wall is dented on both its sides
  - `keep` (metres): shapes the form below, and all that is smaller than this, in metres, stays on top of it: as high as it was, turned with the form, and drawn out where that is. For draw, clay, inflate, layer, crease, pinch, smooth, flatten, scrape, fill, grab, twist, grow
  - `pattern` (soft | rough | ridged | cells | cracks | pores | warts | waves | bark | scales | bricks | weave; when left out pores): for pattern: which one
  - `file` (a text): for stamp, and for pattern in the place of a pattern: a picture of heights, by its path in the project (.png, .jpg, .webp). Light goes out by the height; best is a .png of 16 bits. Where it is clear nothing is done
  - `ground` (0 to 1): the grey of the picture that stays where it is: 0 for white on black, 0.5 for one that goes both ways, 1 for black on white; when left out what its rim has, and for pattern what most of it is
  - `size` (metres): for pattern: how wide one bump, scale or brick is, in metres; when left out a quarter of the radius. With file how wide the picture is, or as wide as the radius
  - `turn` (degrees, or [x, y, z] of them; when left out [0,0,0]): for stamp and pattern: how it is turned where it lies, in degrees, to the left; a pattern can also be turned about x, y and z
  - `spacing` (a number, from 0.02 to 50): for stamp along a path: how far one print is from the next, as a part of the radius; when left out they lie side by side
  - `follow` (true or false; when left out true): for stamp along a path: what is up in the picture goes the way of the path; false leaves it upright
  - `scatter` (a number, to 20; when left out 0): for stamp along a path: how far beside it prints land, as a part of the radius
  - `vary` (0 to 1; when left out 0): for stamp along a path: how much prints differ in size, turn and height
  - `seed` (a whole number, from 0 to 99999; when left out 1): for pattern, scatter and vary: another number gives another one of the kind

## People

Something living begins with the shape person, and not with a ball: a head, a bust, a figure, a hand or a foot with real anatomy, lids with a thickness, ears with a rim and a hollow, rows of faces that go round the eyes and the mouth, and a place for a texture. It goes from any human being to a creature that was one. Its front looks to +z, and its left is x above 0: who looks at its face has its left ear on the right of the picture, and the view right shows its left side.

A whole one is three objects and a material each: { "name": "Head", "shape": "person", "age": 70, "detail": 3, "material": "old skin" }, { "name": "Eyes", "shape": "eyes", "of": "Head", "iris": "#6f8a5a" } and, where its mouth is open, { "name": "Teeth", "shape": "teeth", "of": "Head" }. Eyes and teeth find their place behind its lids and lips by themselves, also where the head moves, and need no position. Where the gums show through thin cheeks ("cheeks full" far below 0) or beside a mouth drawn wide, give the teeth a `wide` of 0.8. Behind thin lips the rows go back by themselves; a `position` does nothing to them. Where check says that gums stick out through a lip, give fuller lips, or less grin and sneer. The eyes have wet rims along the lids, whose colour is `rims`. The skins colour the inside of the mouth by themselves.

Give it a character before you touch a brush: five to fifteen forms, some of them strong, a face that does something, folds, moles. A head with all its forms at 0 is nobody. What makes a creature is far from human and goes together: two or three forms that say who it is go on to 3 or 4, and the others stay within 1.5. Where all of them are strong, cheeks, nose and lips swell into one another like dough, and skin goes through skin, which shows as black holes: check names those places. To change some of them later, say only those to change: form, face and folds keep what you do not name, and null takes one away. What shows from a distance first are the outline, the ears, the nose, the chin and the eyes; then the folds; then the skin.

form, how much there is of each, from -1 to 1 within what people have, and up to 4 where it is to be no human being: head wide, head tall, head deep (from front to back), head fat, head old (hanging, with hollows), head angular (from round to square), head oval (from 0), head long (from 0), head diamond (from 0: wide at the cheekbones), head pointed (from wide below to wide above), head back (how far the back of the head stands out), forehead tall, forehead round, forehead forward, temples full, brows forward, brows high, brows slanted (the inner ends lower, as in anger), eyes large, eyes high, eyes apart, eyes open, eyes open inside, eyes open outside, eye inner corners high, eye outer corners high, eyes forward (from deep-set to bulging), eye sockets full, lid folds low, lid folds full, lid folds slanted, eye inner folds (over the inner corners), eye bags, eye bags out, eye bags tall, cheek bones, cheeks full, cheeks inner, cheeks high, nose long, nose wide, nose out, nose high, nose forward, nose hump, nose straight to the brow, nose hooked (from hollow to hooked), nose tip high, nose tip wide, nose base high, nose bridge wide, nose middle wide, nose wings wide, nostrils wide, nostrils high, nostrils flared, nose full, nose flat, nose septum low, mouth wide, mouth tall, mouth out, mouth high, mouth forward, mouth corners high, upper lip tall, upper lip full, upper lip wide, lower lip tall, lower lip full, lower lip wide, cupid's bow, philtrum (the groove under the nose), dimples, smile folds, chin tall, chin wide, chin out, jaw forward, jaw low, jaw bones, chin cleft, chin pointed (from 0), ears large, ears tall, ears deep, ears pointed (from 0), ears round (from 0), ears square (from 0), ears three-cornered (from 0), ear lobes, ear rims, ears out, ears turned back, ears high, ears forward, neck wide, neck deep, neck long, double chin, neck back, neck forward, chest wide, chest deep, body long, shoulders over hips, chest muscle, back muscle, hips wide, hips deep, waist high, belly, belly firm, upper arms muscle, upper arms fat, upper arms long, shoulders muscle, lower arms muscle, lower arms fat, lower arms long, thighs muscle, thighs fat, thighs long, calves muscle, calves fat, calves long, knock knees, hands large, fingers long, fingers thick, fingers apart, feet large, feet wide, feet long, ears drawn out (from 0: draws the ears out to long points, sideways and back), ears drawn up (from 0: draws the ears out to long points, upwards), nose drawn out (from 0: draws the nose out to the front), nose drawn down (from 0: has the nose hang down over the mouth), chin drawn out (from 0: draws the chin out to a point), brow ridge (from 0: has the bone over the eyes stand out), skull long (from 0: draws the skull out to the back and up)

face, what it does, from 0 to 1, several at once: eyes shut, eyes wide, eyes narrow, brows down, brows up, brows up inside, brows up outside, nose wrinkled, nostrils open, nose down, nostrils narrow, mouth open, smile, grin, mouth drawn back, sneer, corners down, lips down, lips apart, lips pressed, lips up, pout, kiss, lips turned out, neck tight

folds, how deep they are, from 0 to 2.5: forehead (lines across the forehead), frown (upright lines between the brows), nose (lines across the root of the nose and down its sides), crow's feet (lines that fan out from the outer corners of the eyes), bags (folds under the eyes), lids (folds of the upper lids, which hang), smile (the folds from the nose down past the mouth), mouth corners (the folds from the corners of the mouth down), cheeks (long folds down the cheeks), lips (short upright lines over and under the lips), chin (the crease over the chin, and what goes round it), neck (lines round the neck). Those that you do not name are as its age and its face have them. They need detail 2, and 3 from near. Somebody old, or a creature, has most of them at 1.2 to 2, and never all alike: two deep ones that one sees from across the room, the rest shallower. Skin in life has lines in groups: make more of them by hand beside those that are there, five to eight close together over the brows, three or four under an eye and beside the mouth, each of another length and depth, with crease strokes as wide as 0.002 to 0.004.

descent, in parts: african, asian, european.

Places have names, which the tools take instead of [x, y, z]: sculpt and brush ("at": "left brow", "path": ["left inner brow", "left brow", "left outer brow"]), look (at), probe (at), attach and onto (at), place (to), and near in a choice of mesh. With several persons say "left brow of Head". In the middle: crown, back of the head, hairline, forehead, between the brows, bridge of the nose, middle of the nose, tip of the nose, under the nose, upper lip, middle of the mouth, lower lip, under the lip, chin, under the chin, throat, pit of the throat, nape, breastbone, navel, middle of the back, small of the back. With left or right before them: eye, brow, inner brow, outer brow, temple, upper lid, lower lid, inner corner of the eye, outer corner of the eye, bag under the eye, cheekbone, cheek, hollow of the cheek, nostril, wing of the nose, corner of the mouth, smile fold, jaw, side of the chin, ear, top of the ear, rim of the ear, hollow of the ear, lobe of the ear, side of the head, side of the neck, collarbone, shoulder, armpit, elbow, inside of the elbow, wrist, palm, back of the hand, tip of the thumb, tip of the forefinger, tip of the middle finger, tip of the ring finger, tip of the little finger, hip, knee, back of the knee, shin, calf, ankle, heel, top of the foot, sole, big toe, little toe. A part has those that are on it.

Regions are marks on it, which a mask takes ({ "by": "mark", "name": "ears" }) and a brush too (mask): nose (the nose, most of all its tip and wings), ears (the ears, most of all their rims), lips (the red of the lips), mouth (the inside of the mouth, behind the lips), lids (the lids, round the eyes), lid rims (the wet rims of the lids, where they touch the eye), cheeks (the cheeks), chin (the chin), brow (the ridge over the eyes), forehead (the forehead), scalp (where hair grows on others), throat (the front of the neck), palms (the inside of the hands), folds (the grooves of its folds), moles (its moles), knuckles (the knuckles), soles (the soles of the feet).

Skins are ready materials with such masks: human skin, dark skin, old skin, green skin, grey skin. The tool texture turns their knobs, { "base": "green skin", "turn": { "Skin": "#8f9657", "Ruddy": 0.8 } }: Skin, Blood, Round the eyes, Lips and Moles are colours, and Ruddy, Spots, Coarse and Shine numbers from 0 to 1. So every other colour is a skin. Skin is how it looks in full light, and that is light, also of a creature: below about #707848 it shines more than it is lit, and looks like wet rubber. A head that is shown by itself gets its pores from its light version: say size: 4096 there, in light, and leave the skin of the sculpt as it is, where that much takes minutes and shows no better. Its wrinkles, grain, spots and dark hollows are in it: do not paint patches of a second colour over a face, which look like camouflage and hide its forms. Red, brown or grey belongs to ears, nose, lids and lips alone. Skin that is green or grey stays calm: what is red shows through where it is thin, and not in patches all over. Light goes into them (scattering), so ears, nose and lids glow where a light is behind them.

A figure wears a plain suit, the piece "suit", with a material of its own. Dress it with objects over that: a cloak from a sheet with cloth, plates with attach. rig gives it bones.

Leave out hair, fur, brows and whiskers: thin tubes look like wire. What is bald is so on purpose, with folds and spots on its scalp.

Then work on it by hand: sculpt with keep shapes the large form and leaves the folds on it, clay and crease deepen what you want to see: the fold from the wing of the nose past the corner of the mouth, the cheek that the smile lifts against the lower lid, the hollow under the cheek bone. Where a cheek bone hangs over the cheek, go round it, or the stroke pushes skin through it. Then paint adds scars, dirt and paint. Each stroke with keep takes some seconds on a head of detail 2, and four times as long with 3: do the large forms with 2 and set 3 at the end, and say no more than about ten such strokes in a call. Where a call runs out of its time the work may be done all the same: look before you say it again. Say strokes for one side with mirror "x", and give each side something of its own at the end: uneven already has them differ a little. The rim of a cut or a notch becomes flesh with the sculpt brush smooth along it, { "brush": "smooth", "detail": 0.0012, "through": true }, and not with the changes finer and smooth, which tear it. A tusk or horn needs a swelling of skin about its foot, or it looks stuck on.

For a game: light makes the version with few faces as for everything else, and it keeps the rows of faces round eyes and mouth. Eyes and teeth stay objects of their own, so that they can move. Their colours lie on their points, so the eyes of detail 0 have a blurred iris: take it only for somebody who is never seen from near.

A tested one, in one call of add: { "objects": [{ "name": "Count", "shape": "person", "age": 52, "feminine": 0.2, "detail": 3, "weight": -0.8, "material": "grey skin", "form": { "ears pointed": 1, "ears large": 0.6, "nose hooked": 1, "nose long": 0.7, "cheek bones": 1, "cheeks full": -1, "chin pointed": 0.8, "brows slanted": 0.8, "brow ridge": 0.5, "eyes forward": -0.6, "forehead tall": 0.7 }, "face": { "sneer": 0.5, "lips apart": 0.6, "brows down": 0.4 }, "folds": { "smile": 1.2, "forehead": 0.5 } }, { "name": "Eyes of Count", "shape": "eyes", "of": "Count", "iris": "#b3261e", "veins": 0.8 }, { "name": "Teeth of Count", "shape": "teeth", "of": "Count", "pointed": 0.8 }] }, and world with { "light": "dark" }.

- `part` (head | bust | figure | hand | foot; when left out head): how much of it; a figure stands with its arms a little away from it, in a plain suit from its neck to its thighs
- `size` (metres): how high it is; none has it as large as people are, a head about .28
- `pieces` ({ a piece: a material, … }): another material for the suit of a figure: suit
- `age` (a number, from 18 to 110; when left out 30): its years: folds, hanging skin and a bent nose come by themselves
- `feminine` (0 to 1; when left out 0.5): from the build of a man, 0, to that of a woman, 1
- `weight` (a number, from -1.5 to 1.5; when left out 0): from gaunt, -1, to heavy, 1
- `muscle` (a number, from -1.5 to 1.5; when left out 0): from slack, -1, to strong, 1
- `descent` ({ a name: a number from 0 to 1, … }, the names being in guide people): where its forebears are from, in parts; none is a mix of all
- `form` ({ a name: a number from -4 to 4, … }, the names being in guide people): its features, each from -1 to 1 within what people have, and further for a creature
- `face` ({ a name: a number from 0 to 1.5, … }, the names being in guide people): what its face does
- `folds` ({ a name: a number from 0 to 2.5, … }, the names being in guide people): how deep its folds are; those that are not named are as its age and its face have them
- `moles` (a whole number, from 0 to 60; when left out 0): how many moles it has
- `uneven` (0 to 1; when left out 0.4): how unlike its left and its right are, as nobody is the same on both
- `detail` (a whole number, from 0 to 4; when left out 2): how fine it is, each step four times as many faces: a head has 9,000 triangles at 0, 140,000 at 2 and 570,000 at 3, which its folds need from near
- `seed` (a whole number, from 0 to 9999; when left out 1): another number has other folds, moles and sides

**eyes**:

- `of` (the name of an object): the person whose they are; none makes one eye alone, for a creature of your own
- `size` (metres): how wide an eye is; none has them as they fit, or .024
- `iris` (a colour such as #d9a83a; when left out #6b4a2b): the colour of the iris
- `wide` (a number, from 0.3 to 0.8; when left out 0.5): how wide the iris is, of the eye: .5 is human, .7 an animal or a creature that shows little white
- `white` (a colour such as #d9a83a; when left out #e9e0d4): the colour of the white
- `pupil` (round | slit | level slit; when left out round): its form: slit is that of a cat, level slit that of a goat
- `open` (0 to 1; when left out 0.36): how wide the pupil is, of the iris
- `gaze` (a number, or two, from -60 to 60; when left out [0,0]): where they look, in degrees: [to its left, up]
- `veins` (0 to 1; when left out 0.4): how red the white is with veins
- `clear` (true or false; when left out true): has the clear skin over them, which makes them wet
- `rims` (a colour such as #d9a83a; when left out #a06a5a): the colour of the wet rims of the lids, where those of a person touch its eyes
- `pieces` ({ a piece: a material, … }): another material for some of its pieces: white, iris, pupil, clear, rims
- `detail` (a whole number, from 0 to 3; when left out 2): how fine they are
- `seed` (a whole number, from 0 to 9999; when left out 1): another number has other veins and fibres

**teeth**:

- `of` (the name of an object): the person whose they are
- `pointed` (0 to 1; when left out 0): how pointed they are, up to those of a beast
- `gaps` (0 to 1; when left out 0.05): how far apart they stand
- `uneven` (0 to 1; when left out 0.15): how crooked they are
- `missing` (0 to 1; when left out 0): how many of them are gone, in parts of all
- `wide` (a number, from 0.5 to 1.4; when left out 1): how wide the rows are, against what the cheeks leave them room for
- `tongue` (true or false; when left out true): has a tongue
- `pieces` ({ a piece: a material, … }): another material for some of its pieces: teeth, gums, tongue
- `detail` (a whole number, from 0 to 3; when left out 2): how fine they are
- `seed` (a whole number, from 0 to 9999; when left out 1): another number has other ones crooked or gone

## Flow

A sculpt of a million faces becomes a body for a game by a light mesh over it. The tool flow makes one: { "object": "Head high", "faces": 3000, "mirror": "x", "lines": […] }. It is a body of its own, { "shape": "mesh", "modifiers": [{ "kind": "flow", "over": "Head high", … }] }, and is made anew when the sculpt is another. Without over the change flow gives a body itself such a mesh. guide modifiers has its fields.

By itself it has long rows of faces with four corners along the form, small ones where the form is small. Lines say what it cannot know: where something will bend, open or shut, and what belongs together. Say few, and only such:

- a head that speaks: about each eye a closed path along the rim of its lids, and a second one a little further out. Where the lids are cut open, probe tells that rim: { "object", "select": { "tag": what the cut was named, "outline": true }, "as": "edges" }. Of an eye that is shut, or one with the skin, { "round": the eye, "radius", "rings": 3 }. Then a path round the lips, closed or from the middle to the middle with mirror, with a second one a face further out, a path from beside the nose round the mouth to the chin, and { "ring" } round the neck
- a body that moves: { "ring" } at each joint, and one on each side of it a face or two away: elbow, knee, wrist, ankle, neck, waist. Three rings let it bend without a kink. At a shoulder and a hip a closed path as an armhole and a leg of trunks have it
- a machine: { "sharp": 40 } keeps its edges, also those of a sculpt that came from a file; paths where two panels meet

Places need only be near the surface: probe says where an eye or a wrist is. Two lines need room for a face between them, or both cannot be followed: fewer lines, or more faces. Of the same on both sides say one, with mirror.

How many faces, in triangles: a thing in the hand of a player 2000 to 10000, a figure of a crowd 3000 to 8000, a hero 15000 to 60000, of which a third to half is its head and hands (dense). One face is two triangles. Begin with fewer than you think; what is finer than a face goes into the bumps on its picture.

Look at the answer: points with three or five edges belong on flat and still places, and not on a joint, an eyelid or a lip. Where one lies badly draw a line through that place, or move a ring a little. Where the sculpt lies too far off, dense there, or a line along the form that it misses.

By hand it goes with the tool mesh: lay puts a quad, a strip, a ring or a patch on the sculpt and joins it to what is there, and with alone it begins a mesh; move, slide and relax with "on": the sculpt have points stay on it. extrude with "what": "edges", an open rim and "on" lets the next row of faces go on from there, which is how one band goes round another with as many faces. Say mirror with a piece of lay, with that extrude and with relax, and the other side is the same to the last bit, with what lies in the middle at 0: lay and pull only one side then. relax may come as often as you like: open rims keep their form, their points only spread along them. A mouth or an eye that is cut out: delete those faces of the light body, and lay others. Say which by where they lie, { "near": [x, y, z], "radius": … } or several of those in any, and not by their numbers: a mesh along lines is made anew with each line and each change of the sculpt, and its numbers are others then. To lay all of it, begin with { "shape": "mesh", "points": [], "faces": [] }. A person does the same in the page, with Draw the edge flow… and Lay faces, and it is the same text: what is there may be theirs, so add to it.

After it: unwrap, and what the sculpt looks like baked onto it.

## Bones

A bone is a group with a tip: { "name": "Upper arm", "bone": [0, -0.3, 0], "position": […], "children": [ the next bone ] }. It turns about its own place, and a clip moves it as any other object. What lies in it goes along as it is; a body with a skin bends with its bones, wherever it lies itself.

The tool rig makes all of this. It finds the joints by the form of the body, which stands upright and looks to +z of its group, arms off the trunk and legs apart; arms 30 to 60 degrees out are best. Give a body that bends enough points at its joints: remesh or subdivide comes before the skin, and the limbs melt into the trunk with a join or blend.

Ready skeletons, whose bones all stand unturned at rest: about x, below 0 brings what hangs down to the front and above 0 to the back (a knee bends by + about x); about y turns to the side; about z, + raises a left arm and - a right one.

- `humanoid` (upright, on two legs, with two arms): Hips, Spine, Chest, Neck, Head, Left shoulder, Left upper arm, Left lower arm, Left hand, Left upper leg, Left lower leg, Left foot, Left toes; Right as Left
- `quadruped` (a dog, a horse, a cat, with a tail where it has one): Hips, Spine, Chest, Neck, Head, Left front upper leg, Left front lower leg, Left front foot, Left back upper leg, Left back lower leg, Left back foot; Right as Left
- `bird` (two legs and two wings, with a tail where it has one): Hips, Spine, Chest, Neck, Head, Left upper wing, Left lower wing, Left wing tip, Left upper leg, Left lower leg, Left foot, Left toes; Right as Left
- with fingers: "Left thumb 1" to 3, index, middle, ring, little. A tail is Tail 1, Tail 2 and on.

The names are those of the humanoids of Unity, Godot and VRM, in words, so that what maps names there finds them as a rule. What another program made works as well: motion knows the names of Mixamo, Unreal and Rigify.

What a bone does by itself, after what a clip says of it:

- `bone` ([x, y, z] in metres): where its tip is, from its own place: that makes a group a bone
- `reach` ({ to, bones, tip, pole, turn, weight }): has it come to a place, by turning the bones above it: a hand on a cup, a foot that stays where it is put. A clip moves how much of that there is: "reach": [[0, 0], [1, 1]]
  - `to` (the name of an object, or [x, y, z] in the scene; needed): where to: the name of an object, whose own place is meant, or a place in the scene. A group with nothing in it does, and a clip can move it
  - `bones` (a whole number, from 1 to 24; when left out 2): how many bones turn for it: 2 for an arm or a leg
  - `tip` (true or false; when left out false): its tip comes there and it turns itself as well, as the last of them; else it is its own place that does: the wrist of a hand
  - `pole` (the name of an object, or [x, y, z] in the scene): what the elbow or the knee points to: an object, or a place in the scene. Left out, it bends as it is bent at rest
  - `turn` (along | keep | take; when left out along): how it is turned itself then: along goes with the bone above it, keep leaves it turned in the scene as it was, as a foot on the ground, take turns it as what it reaches for
  - `weight` (0 to 1; when left out 1): how much of it there is where no clip says it
- `aim` ({ at, front, most, weight }): has it look at something: a head, an eye, a gun
  - `at` (the name of an object, or [x, y, z] in the scene; needed): the name of an object, or a place in the scene
  - `front` (up, down, left, right, front, back, or [x, y, z]; when left out front): which side of it looks there, as it stands in the scene at rest
  - `most` (degrees, from 1 to 180; when left out 180): how far it turns for it at most
  - `weight` (0 to 1; when left out 1): how much of it there is where no clip says it
- `copy` ({ of, part, axis }): follows the turn of another bone by a part of it: a bone that spreads a twist, an eye that goes with the other
  - `of` (the name of an object; needed): the bone that it follows
  - `part` (a number, from -4 to 4; when left out 0.5): how much of its turn; below 0 the other way
  - `axis` (x | y | z | along): only what of that turn is about this axis of the bone; along is about the bone itself, its twist
- `limits` ({ low, high }): how far it may turn from how it stands at rest, whatever a clip or a reach wants
  - `low` ([x, y, z] in degrees; when left out [-180,-180,-180]): the least about x, y and z
  - `high` ([x, y, z] in degrees; when left out [180,180,180]): the most: a knee that only bends has low [0, 0, 0] and high [150, 0, 0]
- `spring` ({ speed, calm, hang }): it and the bones that hang on it lag behind what moves them and swing: a tail, hair, an ear, an antenna
  - `speed` (a number, from 0.1 to 12; when left out 2): how often it swings in a second: 1 is long and heavy, 2 a tail, 4 an ear, 8 a stiff antenna
  - `calm` (0 to 1; when left out 0.3): how soon it comes to rest: 0 swings on for long, 1 does not swing at all
  - `hang` (0 to 1; when left out 0): how much it hangs down from its place at rest

skin, on a body:

- `bones` (a name, or a list; needed): the bones it goes along with: a name stands for that bone and all that hang on it
- `without` (a name, or a list): bones of those that hold nothing of it
- `smooth` (a number, to 6; when left out 1): how far a bend spreads about a joint: 0 is a hinge, 1 flesh, 3 rubber
- `strength` (a list of { bone, by }): bones that take more or less than is theirs by their place
  - `bone` (the name of an object; needed): the bone
  - `by` (a number, from 0.05 to 20; when left out 1): above 1 it reaches further, below 1 less far
- `rigid` (a list of { select, bone }): parts that one bone holds alone, so that they never bend: a helmet, teeth, a buckle
  - `select` (a choice: see guide mesh; needed): which part
  - `bone` (the name of an object; needed): the bone
- `adjust` (a list of { select, bone, how, value }): corrections, one after the other
  - `select` (a choice: see guide mesh; needed): which points; soft lets it fade out
  - `bone` (the name of an object; needed): the bone
  - `how` (add | less | replace; when left out add): add gives the bone more hold there, less takes some away, replace has it be just so much
  - `value` (0 to 1; when left out 1): how much, 1 is all
- `from` (file): the weights are those of its 3D file, and bones are the bones as they come there, one by one

When a part goes along with the wrong bone: look at it with rig { "show": bone }; strength for the whole of a bone, adjust for a place, rigid for a helmet or teeth, without for a bone that is to hold nothing.

## Materials

An object's material is a name of the scene, a ready one, a colour, or a look of its own: { "name", "color", "roughness", … }, also from another: { "base": "oak", "color": "#8a5a33" }. One with none has that of its group. That of a join is on all of it, whatever its parts have.

- `color` (a colour such as #d9a83a; when left out #c9ccd0): its colour
- `metalness` (0 to 1; when left out 0): 1 for bare metal, 0 for all else
- `roughness` (0 to 1; when left out 0.62): 0 mirrors, 1 is chalk
- `emissive` (a colour such as #d9a83a; when left out #000000): the colour it glows in
- `emissiveIntensity` (a number, to 100; when left out 1): how brightly it glows
- `opacity` (0 to 1; when left out 1): 0 is not there, 1 hides what is behind it
- `transmission` (0 to 1; when left out 0): 1 lets light through as glass does
- `ior` (a number, from 1 to 2.6; when left out 1.5): how much glass bends light: water 1.33, glass 1.5, diamond 2.4
- `thickness` (metres; when left out 0): how thick glass is where light goes through it, in metres
- `scattering` (0 to 1; when left out 0): how far light goes into it and comes out again beside, as in skin, wax, jade, milk and leaves: its shadows begin softly and in scatterColor
- `clearcoat` (0 to 1; when left out 0): a coat of clear varnish over it
- `sheen` (0 to 1; when left out 0): the soft light on the rim of cloth
- `map` (a text): a picture on it: a .png, .jpg or .webp file of the project
- `from` (a text): what on the shelf it was made from
- `parameters` ({ a name: { about, sets }, … }): what one turns of it, by names of your own: { "Wear": { "sets": "Paint/opacity" } }
  - `about` (a text): what it does
  - `sets` (a field by its path, or a list; needed): the fields that it turns: "Rust/opacity", "Rust/mask/1/from", "color"; or { "at", "low", "high" } for one that goes from low to high while it goes from 0 to 1; or a list
- `layers` (one { kind, … } or a list of them): a texture that is made of layers, from below up, each { kind, … }: see guide textures
- `scale` (a number, from 0.0001 to 10000; when left out 1): how much larger all patterns of its layers are than they say: 0.1 on a toy
- `tile` (metres; when left out 0): has its layers make one square of so many metres that goes on into itself, for what is large: a ground, a wall. 0 paints each body by itself, with no seam and with masks by its form
- `size` (256 | 512 | 1024 | 2048 | 4096): how many pixels wide the texture of the largest body is that has it; smaller ones get as many to a metre and no more. Left out, the largest body of the model has 1024
- `occlusion` (0 to 1; when left out 0): how dark the hollows of the body are in its texture: for games, whose light does not reckon it
- `normalMap` (a text): a picture of bumps, as games have them: blue, with green up
- `roughnessMap` (a text): a picture of how rough it is, by its green; roughness goes over all of it
- `metalnessMap` (a text): a picture of where it is metal, by its blue; metalness goes over all of it. One file can be this and roughnessMap and occlusionMap
- `occlusionMap` (a text): a picture of where little light comes to, by its red
- `emissiveMap` (a text): a picture of where it glows, and in which colours; emissive goes over all of it
- `heightMap` (a text): a picture of how high it is, light and dark: it becomes bumps, as deep as heightScale says
- `opacityMap` (a text): a picture of how solid it is, light and dark
- `normalScale` (a number, from -10 to 10; when left out 1): how strongly its bumps show
- `heightScale` (metres; when left out 0.01): how far it is from the darkest to the lightest of heightMap, in metres
- `repeat` (a number, or two, from -1000 to 1000; when left out [1,1]): how often its pictures go on it, across and up
- `offset` (a number, or two, from -1000 to 1000; when left out [0,0]): how far they are moved, as a part of the picture
- `turn` (degrees, from -360 to 360; when left out 0): how far they are turned
- `cutout` (0 to 1; when left out 0): what is less solid than this is not there, with a clean edge: leaves, grilles, lace
- `doubleSided` (true or false): whether its back shows as well: leaves, paper, cloth. Left out, it does on a body that is open somewhere, and not on a closed one
- `colours` (true or false; when left out true): whether colours that a body has at its corners show through it, as those of a soft join
- `scatterColor` (a colour such as #d9a83a; when left out #c8452a): the colour of the light that goes through it: red in flesh, green in leaves
- `glint` (0 to 1; when left out 0): a small light in it from beside whoever looks at it, as a photographer gives eyes, whichever way the light of the scene is turned. Pictures of Model have it, and not a .glb
- `clearcoatRoughness` (0 to 1; when left out 0.08): how rough the varnish is
- `sheenColor` (a colour such as #d9a83a): the colour of that light on cloth; left out a lighter one of its own
- `sheenRoughness` (0 to 1; when left out 0.5): how wide it spreads: 0.3 satin, 0.8 velvet
- `specularIntensity` (0 to 1; when left out 1): how much what is no metal mirrors
- `specularColor` (a colour such as #d9a83a; when left out #ffffff): the colour in which it does
- `iridescence` (0 to 1; when left out 0): colours that change with the side it is seen from: soap, beetles, oil
- `iridescenceThickness` (a number, from 50 to 1500; when left out 400): how thick that film is, in millionths of a millimetre: other colours
- `anisotropy` (0 to 1; when left out 0): draws its highlights out into lines, as on brushed metal, records and hair
- `anisotropyRotation` (degrees, from -360 to 360; when left out 0): which way: 0 along its pictures
- `attenuationColor` (a colour such as #d9a83a; when left out #ffffff): the colour that light takes on in glass, the more the further it goes
- `attenuationDistance` (metres; when left out 0): how far it goes in it until it has that colour, in metres; 0 is never
- `dispersion` (a number, to 20; when left out 0): how much glass parts light into its colours: 0.4 diamond

Ready ones:

- Everyday: white plastic, black plastic, red plastic, blue plastic, yellow plastic, green plastic, rubber, clay, ceramic, porcelain, car paint
- Metal: steel, chrome, aluminium, iron, brass, gold, copper, bronze, black metal
- Wood and stone: oak, walnut, pine, bark, stone, marble, concrete, brick
- Soft: cloth, leather, paper, skin
- Eyes: wet eye, iris, pupil, clear eye, wet rim
- Outdoors: leaf, grass, earth, sand, snow, water
- Clear and bright: glass, frosted glass, warm light, cold light, neon, screen
- Textured: worn: worn painted steel, worn steel, worn gunmetal, old aluminium, cast iron, chipped enamel, worn brass, worn plastic, old rubber, worn varnished wood, flaking painted wood, old leather, worn canvas, dusty glass
- Textured: living: human skin, dark skin, old skin, green skin, grey skin, teeth, gums
- Textured: wood: oak wood, walnut wood, pine wood, floor boards, old planks, tree bark, painted game wood
- Textured: stone: rough stone, mossy stone, granite, white marble, dark marble, terrazzo, bare concrete, plaster, brick wall, floor tiles, cobblestones, roof tiles, wet mossy rock
- Textured: metal: brushed steel, scratched metal, worn painted metal, rusty iron, old copper, hammered brass, carbon fibre, verdigris brass, candy paint, sticker case
- Textured: cloth and hide: linen, tweed, knitted wool, denim, grained leather, worn leather, quilted leather, dragon scales
- Textured: ground: grass ground, dry earth, forest floor, desert sand, fresh snow, lava

Bare metal has metalness 1 and shows what is around it. Glass has transmission 1 and a thickness.

## Textures

A material has a texture when it has layers: a list from the lowest up, each { "kind", … } with the fields of its kind and those that every layer takes. The tool texture makes one, best from a ready material with base. Patterns run through the body in its own place, all lengths in metres as of the real thing: no seams, nothing to unwrap. scale on the material makes all of them larger or smaller at once: 0.1 for a toy.

Every layer takes:

- `name` (a text): what it is called: parameters, and masks that somebody paints on it, find it by that
- `hidden` (true or false; when left out false): it is left out for now
- `color` (a colour such as #d9a83a): its colour; of a pattern with two, that of what stands out
- color2 (a colour such as #d9a83a): the other colour of the pattern. Where neither the layer nor its kind has one, what lies beneath shows there
- `opacity` (0 to 1; when left out 1): how much it covers
- `blend` (normal | multiply | screen | overlay | soft | add | darken | lighten | subtract | difference | dodge | burn; when left out normal): how its colour goes with what lies beneath
- `roughness` (0 to 1): how rough it is; left out it is what suits the pattern, or as beneath
- roughness2 (0 to 1): how rough it is where the other colour is
- `metalness` (0 to 1): 1 has it be bare metal, 0 paint, rust or dirt on metal
- `height` (metres, below 0 the other way): how far it stands out in metres, or below 0 goes in; left out it is what suits the pattern, 0 is flat
- `levels` (0 to 1; when left out 0): how far it fills up the bumps beneath: snow, plaster, thick paint
- `glow` (a colour such as #d9a83a): the colour it glows in; the emissiveIntensity of the material says how brightly
- `alpha` (0 to 1): how solid the material is there: 0 makes holes, with cutout on the material
- `turn` (degrees, from -360 to 360; when left out 0): turns the pattern on its side of the body
- `warp` (a number, to 5; when left out 0): how much the pattern is pushed about, so that nothing in it is straight
- `seed` (a whole number, from 0 to 99999; when left out 1): another number gives another one of the same kind
- `only` (color | roughness | metalness | height | glow | alpha, or a list): works on nothing but these, whatever else it says or its kind brings: ["roughness"] has rust make rough and leave the colour
- `mask` (one { by, … } or a list of them): where it is: one { by, … } or a list of them, by one of the masks; everywhere when left out

The kinds of layers:

**fill**: the same everywhere: a coat of paint, dust, a stain, most often with a mask; or only another roughness, metalness or glow

**noise**: by chance: clouds and stains, sharp crests, pebbles, or a net of cracks. With color2 it covers all, without only where it is strong

- `scale` (metres; when left out 0.1): how wide one cloud is
- `style` (soft | ridged | cells | cracks; when left out soft): soft clouds, ridged crests, cells as pebbles lie, cracks between them
- `detail` (a whole number, from 1 to 8; when left out 4): how many times finer ones lie over it
- `contrast` (0 to 1; when left out 0.5): how hard it goes from one to the other: 1 has a sharp border
- `amount` (0 to 1; when left out 0.5): how much of it there is
- `stretch` ([x, y, z] in metres; when left out [1,1,1]): how much longer it is along x, y and z: [1, 6, 1] runs down
- `width` (0 to 1; when left out 0.12): of cracks: how wide they are against a cell

**wood**: cut from a trunk: its rings run through the body, with fibres along it, pores and knots

- `scale` (metres; when left out 0.008): how far apart the rings are
- `along` (long | x | y | z; when left out long): the axis that it grew along; long is the longest side of the body
- `grain` (0 to 1; when left out 0.5): how much of its fibres and pores shows
- `rings` (0 to 1; when left out 0.6): how much of its rings shows
- `knots` (0 to 1; when left out 0): how many knots it has

**planks**: boards side by side, each of its own wood. They lie along x: turn 90 stands them up

- `scale` (metres; when left out 0.14): how wide a board is
- `length` (metres; when left out 1.6): how long it is
- `gap` (metres; when left out 0.003): how wide the gaps are
- `vary` (0 to 1; when left out 0.35): how much one differs from the other
- `grain` (0 to 1; when left out 0.6): how much of the wood shows
- `knots` (0 to 1; when left out 0.2): how many knots they have
- `lay` (sides | around | front | top | places; when left out sides): how it lies on a body: sides from all six sides, around once about its upright axis with no seam, front or top as seen from there, places by those of the unwrap

**marble**: veins that run through it, a few strong ones and many fine

- `scale` (metres; when left out 0.25): how far the strong veins are apart
- `veins` (0 to 1; when left out 0.5): how many there are
- `sharp` (0 to 1; when left out 0.6): how thin they are
- `bent` (0 to 1; when left out 0.5): how much they wind

**brick**: a wall of bricks: color is theirs, color2 that of the mortar

- `scale` (metres; when left out 0.22): how long a brick is
- `tall` (0 to 1; when left out 0.31): how high it is against its length
- `gap` (0 to 1; when left out 0.05): how wide the mortar is against its length
- `shift` (0 to 1; when left out 0.5): how far each row is moved against the one below
- `vary` (0 to 1; when left out 0.35): how much one differs from the other
- `worn` (0 to 1; when left out 0.5): how uneven their edges are
- `lay` (sides | around | front | top | places; when left out sides): how it lies on a body: sides from all six sides, around once about its upright axis with no seam, front or top as seen from there, places by those of the unwrap

**tiles**: square tiles, six-sided ones, or round cobbles: color is theirs, color2 that of the joints

- `scale` (metres; when left out 0.2): how wide a tile is
- `form` (square | hexagon | cobble; when left out square): their form
- `gap` (0 to 1; when left out 0.03): how wide the joints are against a tile
- `vary` (0 to 1; when left out 0.12): how much one differs from the other
- `round` (0 to 1; when left out 0.15): how round their edges are
- `lay` (sides | around | front | top | places; when left out sides): how it lies on a body: sides from all six sides, around once about its upright axis with no seam, front or top as seen from there, places by those of the unwrap

**weave**: threads over and under one another: linen, twill, a basket. color runs one way, color2 the other

- `scale` (metres; when left out 0.002): how far apart the threads are
- `form` (plain | twill | basket; when left out plain): how they cross: one by one, in slanting lines, two by two
- `loose` (0 to 1; when left out 0.25): how much of what is under it shows between the threads, and how uneven they are
- `lay` (sides | around | front | top | places; when left out sides): how it lies on a body: sides from all six sides, around once about its upright axis with no seam, front or top as seen from there, places by those of the unwrap

**knit**: stitches of wool in rows

- `scale` (metres; when left out 0.008): how wide a stitch is
- `loose` (0 to 1; when left out 0.3): how uneven they are
- `lay` (sides | around | front | top | places; when left out sides): how it lies on a body: sides from all six sides, around once about its upright axis with no seam, front or top as seen from there, places by those of the unwrap

**denim**: blue threads over white ones in slanting lines, worn unevenly

- `scale` (metres; when left out 0.0012): how far apart the threads are
- `loose` (0 to 1; when left out 0.5): how much of the white shows
- `lay` (sides | around | front | top | places; when left out sides): how it lies on a body: sides from all six sides, around once about its upright axis with no seam, front or top as seen from there, places by those of the unwrap

**leather**: grained skin: small cushions with creases between them, and longer folds

- `scale` (metres; when left out 0.004): how wide a cushion is
- `folds` (0 to 1; when left out 0.4): how much of the longer folds shows

**scales**: of a fish or a dragon, or shingles: each lies over the next one below it

- `scale` (metres; when left out 0.03): how wide a scale is
- `form` (round | pointed | square; when left out round): the form of their ends
- `vary` (0 to 1; when left out 0.25): how much one differs from the other
- `lay` (sides | around | front | top | places; when left out sides): how it lies on a body: sides from all six sides, around once about its upright axis with no seam, front or top as seen from there, places by those of the unwrap

**brushed**: fine lines side by side, as a brush leaves them on metal. It runs along x: turn 90 stands it up

- `scale` (metres; when left out 0.0015): how far apart the lines are
- `length` (metres; when left out 0.15): how long they are
- `lay` (sides | around | front | top | places; when left out sides): how it lies on a body: sides from all six sides, around once about its upright axis with no seam, front or top as seen from there, places by those of the unwrap

**scratches**: thin lines that something has left, all ways or along one

- `scale` (metres; when left out 0.06): how long the longest are
- `amount` (0 to 1; when left out 0.4): how many there are
- `width` (metres; when left out 0.0005): how wide they are
- `spread` (0 to 1; when left out 1): 1 has them go all ways, 0 along x, or as turn says
- `vary` (0 to 1; when left out 0.64): how much shorter than the longest some are
- `bent` (0 to 1; when left out 0.12): how much they are bent
- `broken` (0 to 1; when left out 0): how much of each is left out, as where something skipped over it
- `patchy` (0 to 1; when left out 0): 1 has them in groups, with whole places between them
- `lay` (sides | around | front | top | places; when left out sides): how it lies on a body: sides from all six sides, around once about its upright axis with no seam, front or top as seen from there, places by those of the unwrap

**dents**: hits here and there: round pits with a raised rim, some with a hole in the middle. It is relief alone; a mask by layer of its name has the paint above come off around them

- `scale` (metres; when left out 0.15): how far apart they are
- `amount` (0 to 1; when left out 0.4): how many there are
- `width` (metres; when left out 0.014): how wide the largest are
- `vary` (0 to 1; when left out 0.6): how much smaller than that some are
- `deep` (0 to 1; when left out 0.4): how many of them have a hole in the middle
- `lay` (sides | around | front | top | places; when left out sides): how it lies on a body: sides from all six sides, around once about its upright axis with no seam, front or top as seen from there, places by those of the unwrap

**rust**: patches that eat into metal, orange at their rims and dark within, over what is beneath

- `scale` (metres; when left out 0.08): how wide a patch is
- `amount` (0 to 1; when left out 0.5): how much of it there is
- `pitted` (0 to 1; when left out 0.5): how much it has eaten into it

**speckle**: grains strewn about: granite, terrazzo, splashes, freckles, sand

- `scale` (metres; when left out 0.01): how far apart they are
- `amount` (0 to 1; when left out 0.6): how many there are
- `width` (0 to 1; when left out 0.5): how large they are against that
- `vary` (0 to 1; when left out 0.4): how much they differ in size and shade
- `angular` (0 to 1; when left out 0): 0 has them round, 1 broken, as chips of stone are

**dots**: round dots in rows: a pattern on cloth, rivets, holes

- `scale` (metres; when left out 0.05): how far apart they are
- `width` (0 to 1; when left out 0.5): how wide a dot is against that
- `form` (grid | shifted; when left out shifted): rows under one another, or each moved by half
- `edge` (0 to 1; when left out 0.05): how soft their edges are; 1 makes domes
- `lay` (sides | around | front | top | places; when left out sides): how it lies on a body: sides from all six sides, around once about its upright axis with no seam, front or top as seen from there, places by those of the unwrap

**stripes**: upright stripes: turn 90 lays them down, which are rings on what is round

- `scale` (metres; when left out 0.05): how far from one to the next
- `width` (0 to 1; when left out 0.5): how wide one is against that
- `edge` (0 to 1; when left out 0.02): how soft its edges are; 1 makes waves
- `lay` (sides | around | front | top | places; when left out sides): how it lies on a body: sides from all six sides, around once about its upright axis with no seam, front or top as seen from there, places by those of the unwrap

**checker**: squares of two colours

- `scale` (metres; when left out 0.1): how wide a square is
- `lay` (sides | around | front | top | places; when left out sides): how it lies on a body: sides from all six sides, around once about its upright axis with no seam, front or top as seen from there, places by those of the unwrap

**gradient**: from color2 at one end of the body to color at the other; without color2 it fades out

- `along` (up, down, left, right, front, back, or [x, y, z]; when left out up): which way it goes
- `from` (0 to 1; when left out 0): where on the way it begins
- `to` (0 to 1; when left out 1): where it ends

**adjust**: changes what lies beneath: levels, a curve, hue, saturation, its light and dark in colours of your own. It is about the colour, or about what only names: { "kind": "adjust", "only": ["roughness"], "darkest": 0.4 }

- `black` (0 to 1; when left out 0): what is as dark as this becomes black
- `white` (0 to 1; when left out 1): what is as light as this becomes white
- `middle` (0 to 1, from 0.01; when left out 0.5): what becomes half light: less makes all lighter, more darker
- `darkest` (0 to 1; when left out 0): how dark it is at the most then
- `lightest` (0 to 1; when left out 1): how light it is at the most then
- `curve` ([[out, up], …]): a line from dark to light by its places, [[0, 0], [0.3, 0.15], [0.7, 0.85], [1, 1]] for more contrast
- `invert` (true or false; when left out false): light becomes dark, rough smooth
- `hue` (degrees, from -360 to 360; when left out 0): turns its colours round the wheel: 120 has red be green
- `saturation` (a number, to 4; when left out 1): 0 is grey, 1 as it is, 2 much more colourful
- `lightness` (metres, below 0 the other way, from -1 to 1; when left out 0): towards white, or below 0 towards black
- `gradient` (ramp): colours for its dark to its light, in place of its own: ["#1b0f0a", "#b3261e", "#ffd45a"]

**formula**: what you write down: 1 is color, 0 is color2, or nothing without one. In it high = …; there = …; shade = …; say how high it is, how much of it there is, and how much lighter; guide textures has what a formula can say

- `formula` (a text; needed): what it comes to at each spot, from 0 to 1, such as "smooth(0.4, 0.6, noise(x*8, y*8, z*8))"
- `scale` (metres; when left out 1): how many metres 1 of x, y and z is
- `a` (a number, from -10000 to 10000; when left out 0.5): a number that the formula may name, so that a parameter can turn it; b, c and d as well
- `b` (a number, from -10000 to 10000; when left out 0.5): another
- `c` (a number, from -10000 to 10000; when left out 0.5): another
- `d` (a number, from -10000 to 10000; when left out 0.5): another

**picture**: a .png, .jpg, .webp or .svg of the project, again and again. Where it is clear, what lies beneath shows. For one in one place there is decal in paint

- `file` (a text; needed): the picture, by its path in the project
- `scale` (metres; when left out 0.5): how wide it is on the body
- `as` (colour | height | both; when left out colour): colour shows it; height takes its light and dark for high and low, and goes from color2 to color by it
- `lay` (sides | around | front | top | places; when left out sides): how it lies on a body: sides from all six sides, around once about its upright axis with no seam, front or top as seen from there, places by those of the unwrap

**blur**: evens out what lies beneath. only names what: { "kind": "blur", "width": 0.02, "only": ["color"] } leaves the bumps sharp

- `width` (metres; when left out 0.01): how far it spreads

**sharpen**: makes what lies beneath crisper: each spot goes away from the mean around it

- `width` (metres; when left out 0.004): how wide what is made crisper is
- `amount` (a number, to 5; when left out 1): how much

**group**: layers that go on as one: opacity, blend and mask are of all of them together. They work on what lies beneath the group as well

- `scale` (a number, from 0.0001 to 10000; when left out 1): how much larger all patterns in it are than they say
- `from` (a text): what on the shelf it was made from
- `parameters` ({ a name: { about, sets }, … }): what one turns of it, by names of your own: { "Wear": { "sets": "Paint/opacity" } }
  - `about` (a text): what it does
  - `sets` (a field by its path, or a list; needed): the fields that it turns: "Rust/opacity", "Rust/mask/1/from", "color"; or { "at", "low", "high" } for one that goes from low to high while it goes from 0 to 1; or a list
- `layers` (one { kind, … } or a list of them, needed): the layers in it, from below up

A mask says where a layer is: { "by", … }, or a list of them that work together. Every one takes:

- `from` (0 to 1): what is less than this is nothing
- `to` (0 to 1): what is more than this is all
- `ragged` (0 to 1): how uneven its border is
- `invert` (true or false; when left out false): all but that
- `how` (times | plus | less; when left out times): with those before it in the list: only where both are, also there, or not there

**edges**: where the body turns outwards: worn paint, bright metal, light on corners

- `width` (metres): how far it reaches from an edge; when left out a fiftieth of the body

**wear**: where paint, varnish or a skin has come off: in flakes with hard, torn borders, along edges in some stretches and not in others, seldom on open faces. With invert it is where the paint still is

- `amount` (0 to 1; when left out 0.4): how much has come off: 0 nothing, 1 nearly all
- `width` (metres): how far it reaches from an edge that sticks out, and a quarter of that from one that lies lower; when left out a thirtieth of the body, and less on what is narrow, as a strap
- `size` (metres; when left out 0.012): how large a flake is
- `patchy` (0 to 1; when left out 0.6): 0 wears all edges alike, 1 some stretches of them badly and others not at all
- `open` (0 to 1; when left out 0.3): how much of it is on open faces, away from the edges
- `seed` (a whole number, from 0 to 99999; when left out 1): another number wears other places

**layer**: where a layer further down is, by its name, or along its border: the lip of chipped paint, rust in a chip, a stain around it, what runs down from it. grow goes beyond its border, band takes only a strip along that, down lets it run

- `name` (a text; needed): the layer, by its name
- `grow` (metres, below 0 the other way; when left out 0): so many metres beyond its border, below 0 within it
- `band` (metres): only a strip of that width along the border, from where grow is outwards
- `fade` (metres; when left out 0): over how many metres it fades out
- `torn` (metres; when left out 0): how far its border is moved about by chance
- `down` (metres): only what runs down from it, so far at the most
- `thin` (metres; when left out 0.004): of what runs down: how wide one run is
- `amount` (0 to 1; when left out 0.5): of what runs down: how many runs there are
- `seed` (a whole number, from 0 to 99999; when left out 1): another number gives other runs and another torn border

**hollows**: where little light comes to, and where it turns inwards: dirt, moss, rust, dust

- `width` (metres): how far away the walls of a hollow may be; when left out a third of the body

**height**: from 0 at the foot of the body to 1 at its top, or along another axis: splashes from the ground, a fade

- `along` (x | y | z; when left out y): the axis

**facing**: what looks a way: snow and dust on top, moss to the north

- `way` (up, down, left, right, front, back, or [x, y, z]; when left out up): the way
- `within` (degrees, from 1 to 180; when left out 70): how far past it faces may look until nothing is left

**noise**: by chance, in patches: from and to near one another have a sharp border

- `scale` (metres; when left out 0.1): how wide a patch is
- `style` (soft | ridged | cells | cracks; when left out soft): as the layer noise has them
- `detail` (a whole number, from 1 to 8; when left out 4): how many times finer ones lie over it
- `stretch` ([x, y, z] in metres; when left out [1,1,1]): how much longer it is along x, y and z
- `seed` (a whole number, from 0 to 99999; when left out 1): another number gives other patches

**relief**: how high what lies beneath stands: 1 on top of it, 0 in its joints and cracks. invert has moss in the joints of a wall

**mark**: as strongly as a mark of the body says (guide mesh: mark)

- `name` (a text; needed): its name

**tag**: on faces that were given a name (guide mesh: tag)

- `name` (a text; needed): the name

**pattern**: by any of the patterns that a layer can have: bricks, dots, wood, or what is light in a picture

- `pattern` (one { kind, … }, needed): { "kind": "dots", "scale": 0.02 }: a kind of layer with its own fields; where its first colour would be, there is the layer

**formula**: where a formula of yours says: 1 is there, 0 is not (guide textures)

- `formula` (a text; needed): what it comes to at each spot, from 0 to 1, such as "smooth(0.4, 0.6, noise(x*8, y*8, z*8))"
- `scale` (metres; when left out 1): how many metres 1 of x, y and z is
- `a` (a number, from -10000 to 10000; when left out 0.5): a number that the formula may name, so that a parameter can turn it; b, c and d as well
- `b` (a number, from -10000 to 10000; when left out 0.5): another
- `c` (a number, from -10000 to 10000; when left out 0.5): another
- `d` (a number, from -10000 to 10000; when left out 0.5): another
- `seed` (a whole number, from 0 to 99999; when left out 1): another number gives another one of the same kind

**group**: several masks that go on as one, such as one from the shelf: invert and how are of all of it

- `name` (a text): what it is called
- `from` (a text): what on the shelf it was made from
- `parameters` ({ a name: { about, sets }, … }): what one turns of it, by names of your own: { "Wear": { "sets": "Paint/opacity" } }
  - `about` (a text): what it does
  - `sets` (a field by its path, or a list; needed): the fields that it turns: "Rust/opacity", "Rust/mask/1/from", "color"; or { "at", "low", "high" } for one that goes from low to high while it goes from 0 to 1; or a list
- `masks` (one { by, … } or a list of them, needed): the masks in it, one after the other, as in a list of them

What a formula can say, as a layer or as a mask { "by": "formula", "formula": "smooth(0.5, 0.7, noise(x*6, y*2, z*6)) * (1 - hollow)" }:

- x, y, z: the place in units of scale; bx, by, bz: from 0 to 1 within the body; nx, ny, nz: which way it looks; u, v: on the flat texture
- across, up: the place on whichever side of the body a spot looks to, in units of scale: for what lies flat, such as tiles, stitches, letters and stickers. Where one side ends and the next begins it breaks off; x, y, z run through
- `edge`: 1 on an edge; hollow: 1 deep in a hollow; light: how much comes to it; relief: how high what lies beneath stands; rough, metal, bright: what lies beneath, all from 0 to 1
- a, b, c, d: numbers of the layer or the mask itself, for sliders; seed; pi, tau
- + - * / % ^, < <= > >= == !=, && || !, and test ? this : that
- noise(x, y, z, 4), ridges(x, y, z, 4): soft clouds and sharp crests from 0 to 1, the last a plain number for how many finer ones lie over it; cell, dots, cracks(x, y, z): of cells as pebbles lie a number of its own, how far its middle is, how far its border; random(n, m, k) for whole numbers. The same place and seed give the same, also in another layer: add a number for another one, as noise(x + 9, y, z)
- sin, cos, tan, asin, acos, atan, sqrt, exp, log, pow, abs, sign, floor, ceil, round, fract, mod, min, max, clamp, mix, step, smooth, wave, tri, length. smooth(from, to, n) goes softly from 0 to 1, step(from, n) at once, wave(n) and tri(n) go up and down once in 1
- names of your own, each before it is used, with ; or a new line after it: r = length(x, z); wave(r * 20). One that has a meaning, such as d or v, means yours from then on

Layers that belong together are a group: { "kind": "group", "name": "Rust", "layers": […] }, with one mask, opacity and blend for all of them. Give layers names: a parameter, a mask that is painted for one body and the tools find them by these.

parameters say what somebody turns of a material, of a group or of a mask from the shelf: { "Wear": { "about": "how far the paint is gone", "sets": { "at": "Paint/mask/1/from", "low": 0.9, "high": 0.2 } } }. at is a field of the material ("roughness"), or the name of a layer and its field ("Rust/opacity"), or the number of one of its masks and its field; of a mask on the shelf "mask/1/from". low and high are what 0 and 1 stand for; without them it takes what the field takes. A list turns several at once. guide smart says how a good one is made.

Worn paint, for one: bare metal on the material (color, metalness 1), over it a fill in the colour of the paint with metalness 0 and { "by": "edges", "invert": true, "ragged": 0.7 }, then rust with { "by": "relief", "invert": true }, dirt with { "by": "hollows" }.

Paint is on one body, over its material: "paint": { "layers": […], "size" } on the object, which the tool paint adds to. It takes all of these layers, also with "select" (a choice of faces: guide mesh), and besides, with places in the body's own place:

**strokes**: many strokes of one look, painted by hand one over the other: { "strokes": [{ "points", "radius", "erase" }, …] }

- `strokes` (a list of { points, radius, soft, strength, erase, mirror, tip }, needed): the strokes in the order in which they were painted
  - `points` ([[x, y, z], …]; needed): places on the body that it goes through: between them it stays on the surface
  - `radius` (metres; when left out 0.03): how wide the brush is, from its middle
  - `soft` (0 to 1; when left out 0.4): how much of that it fades out over
  - `strength` (0 to 1; when left out 1): how much it covers: several weak ones over one another cover more
  - `erase` (true or false; when left out false): rubs out what the strokes before it left
  - `mirror` (x | y | z, or a list): x, y or z, or a list of them: the same on the other side of the body’s own middle
  - `tip` ({ form, file, invert, spacing, scatter, turn, follow, vary, seed, from }): what the brush leaves where it touches, when that is not round: { form, spacing, scatter, … } or the name of a form
  - `form` (round | square | flat | bristle | chalk | sponge | spatter; when left out round): round; square; flat, a broad pen held at one angle; bristle, a stiff brush with streaks; chalk, rough with the grain of the body; sponge; spatter, drops all around
  - `file` (a text): a picture of the project in place of a form: what is light in it paints, or what is solid in one with clear parts
  - `invert` (true or false; when left out false): of a picture: what is dark paints
  - `spacing` (a number, from 0.02 to 20): how far one print is from the next, as a part of the radius; when left out as suits the form
  - `scatter` (a number, to 20; when left out 0): how far beside the line prints land, as a part of the radius
  - `turn` (degrees, from -360 to 360; when left out 0): turns each print
  - `follow` (true or false): whether prints turn with the way of the stroke; when left out as suits the form
  - `vary` (0 to 1; when left out 0): how much the prints differ in size, turn and strength
  - `seed` (a whole number, from 0 to 99999; when left out 1): another number throws them another way
  - `from` (a text): what on the shelf it is
- `stencil` (one { kind, … }): a pattern that the paint goes through, fixed on the body: { "kind": "picture", "file": …, "scale": 0.3 }, where what is light lets it through, or any other: { "kind": "dots" }

**clone**: paints with what is somewhere else on the same body: what is at from comes to where its first stroke begins, and all around it goes along

- `strokes` (a list of { points, radius, soft, strength, erase, mirror, tip }, needed): the strokes in the order in which they were painted
  - `points` ([[x, y, z], …]; needed): places on the body that it goes through: between them it stays on the surface
  - `radius` (metres; when left out 0.03): how wide the brush is, from its middle
  - `soft` (0 to 1; when left out 0.4): how much of that it fades out over
  - `strength` (0 to 1; when left out 1): how much it covers: several weak ones over one another cover more
  - `erase` (true or false; when left out false): rubs out what the strokes before it left
  - `mirror` (x | y | z, or a list): x, y or z, or a list of them: the same on the other side of the body’s own middle
  - `tip` ({ form, file, invert, spacing, scatter, turn, follow, vary, seed, from }): what the brush leaves where it touches, when that is not round: { form, spacing, scatter, … } or the name of a form
  - `form` (round | square | flat | bristle | chalk | sponge | spatter; when left out round): round; square; flat, a broad pen held at one angle; bristle, a stiff brush with streaks; chalk, rough with the grain of the body; sponge; spatter, drops all around
  - `file` (a text): a picture of the project in place of a form: what is light in it paints, or what is solid in one with clear parts
  - `invert` (true or false; when left out false): of a picture: what is dark paints
  - `spacing` (a number, from 0.02 to 20): how far one print is from the next, as a part of the radius; when left out as suits the form
  - `scatter` (a number, to 20; when left out 0): how far beside the line prints land, as a part of the radius
  - `turn` (degrees, from -360 to 360; when left out 0): turns each print
  - `follow` (true or false): whether prints turn with the way of the stroke; when left out as suits the form
  - `vary` (0 to 1; when left out 0): how much the prints differ in size, turn and strength
  - `seed` (a whole number, from 0 to 99999; when left out 1): another number throws them another way
  - `from` (a text): what on the shelf it is
- `from` ([x, y, z] in metres; needed): the place on the body whose look is taken
- `turn` (degrees, from -360 to 360; when left out 0): how far that is turned

**smudge**: draws what lies beneath along the way of the stroke, as a finger does in wet paint

- `strokes` (a list of { points, radius, soft, strength, erase, mirror, tip }, needed): the strokes in the order in which they were painted
  - `points` ([[x, y, z], …]; needed): places on the body that it goes through: between them it stays on the surface
  - `radius` (metres; when left out 0.03): how wide the brush is, from its middle
  - `soft` (0 to 1; when left out 0.4): how much of that it fades out over
  - `strength` (0 to 1; when left out 1): how much it covers: several weak ones over one another cover more
  - `erase` (true or false; when left out false): rubs out what the strokes before it left
  - `mirror` (x | y | z, or a list): x, y or z, or a list of them: the same on the other side of the body’s own middle
  - `tip` ({ form, file, invert, spacing, scatter, turn, follow, vary, seed, from }): what the brush leaves where it touches, when that is not round: { form, spacing, scatter, … } or the name of a form
  - `form` (round | square | flat | bristle | chalk | sponge | spatter; when left out round): round; square; flat, a broad pen held at one angle; bristle, a stiff brush with streaks; chalk, rough with the grain of the body; sponge; spatter, drops all around
  - `file` (a text): a picture of the project in place of a form: what is light in it paints, or what is solid in one with clear parts
  - `invert` (true or false; when left out false): of a picture: what is dark paints
  - `spacing` (a number, from 0.02 to 20): how far one print is from the next, as a part of the radius; when left out as suits the form
  - `scatter` (a number, to 20; when left out 0): how far beside the line prints land, as a part of the radius
  - `turn` (degrees, from -360 to 360; when left out 0): turns each print
  - `follow` (true or false): whether prints turn with the way of the stroke; when left out as suits the form
  - `vary` (0 to 1; when left out 0): how much the prints differ in size, turn and strength
  - `seed` (a whole number, from 0 to 99999; when left out 1): another number throws them another way
  - `from` (a text): what on the shelf it is
- `length` (metres): how far it is drawn along; when left out three times the radius

**blur**: evens out what lies beneath. only names what: { "kind": "blur", "width": 0.02, "only": ["color"] } leaves the bumps sharp

- `strokes` (a list of { points, radius, soft, strength, erase, mirror, tip }): where it blurs: strokes as a brush paints them. Left out it does so everywhere, or where its mask says
  - `points` ([[x, y, z], …]; needed): places on the body that it goes through: between them it stays on the surface
  - `radius` (metres; when left out 0.03): how wide the brush is, from its middle
  - `soft` (0 to 1; when left out 0.4): how much of that it fades out over
  - `strength` (0 to 1; when left out 1): how much it covers: several weak ones over one another cover more
  - `erase` (true or false; when left out false): rubs out what the strokes before it left
  - `mirror` (x | y | z, or a list): x, y or z, or a list of them: the same on the other side of the body’s own middle
  - `tip` ({ form, file, invert, spacing, scatter, turn, follow, vary, seed, from }): what the brush leaves where it touches, when that is not round: { form, spacing, scatter, … } or the name of a form
  - `form` (round | square | flat | bristle | chalk | sponge | spatter; when left out round): round; square; flat, a broad pen held at one angle; bristle, a stiff brush with streaks; chalk, rough with the grain of the body; sponge; spatter, drops all around
  - `file` (a text): a picture of the project in place of a form: what is light in it paints, or what is solid in one with clear parts
  - `invert` (true or false; when left out false): of a picture: what is dark paints
  - `spacing` (a number, from 0.02 to 20): how far one print is from the next, as a part of the radius; when left out as suits the form
  - `scatter` (a number, to 20; when left out 0): how far beside the line prints land, as a part of the radius
  - `turn` (degrees, from -360 to 360; when left out 0): turns each print
  - `follow` (true or false): whether prints turn with the way of the stroke; when left out as suits the form
  - `vary` (0 to 1; when left out 0): how much the prints differ in size, turn and strength
  - `seed` (a whole number, from 0 to 99999; when left out 1): another number throws them another way
  - `from` (a text): what on the shelf it is
- `width` (metres; when left out 0.01): how far it spreads

**sharpen**: makes what lies beneath crisper: each spot goes away from the mean around it

- `strokes` (a list of { points, radius, soft, strength, erase, mirror, tip }): where it sharpens: strokes as a brush paints them. Left out it does so everywhere, or where its mask says
  - `points` ([[x, y, z], …]; needed): places on the body that it goes through: between them it stays on the surface
  - `radius` (metres; when left out 0.03): how wide the brush is, from its middle
  - `soft` (0 to 1; when left out 0.4): how much of that it fades out over
  - `strength` (0 to 1; when left out 1): how much it covers: several weak ones over one another cover more
  - `erase` (true or false; when left out false): rubs out what the strokes before it left
  - `mirror` (x | y | z, or a list): x, y or z, or a list of them: the same on the other side of the body’s own middle
  - `tip` ({ form, file, invert, spacing, scatter, turn, follow, vary, seed, from }): what the brush leaves where it touches, when that is not round: { form, spacing, scatter, … } or the name of a form
  - `form` (round | square | flat | bristle | chalk | sponge | spatter; when left out round): round; square; flat, a broad pen held at one angle; bristle, a stiff brush with streaks; chalk, rough with the grain of the body; sponge; spatter, drops all around
  - `file` (a text): a picture of the project in place of a form: what is light in it paints, or what is solid in one with clear parts
  - `invert` (true or false; when left out false): of a picture: what is dark paints
  - `spacing` (a number, from 0.02 to 20): how far one print is from the next, as a part of the radius; when left out as suits the form
  - `scatter` (a number, to 20; when left out 0): how far beside the line prints land, as a part of the radius
  - `turn` (degrees, from -360 to 360; when left out 0): turns each print
  - `follow` (true or false): whether prints turn with the way of the stroke; when left out as suits the form
  - `vary` (0 to 1; when left out 0): how much the prints differ in size, turn and strength
  - `seed` (a whole number, from 0 to 99999; when left out 1): another number throws them another way
  - `from` (a text): what on the shelf it is
- `width` (metres; when left out 0.004): how wide what is made crisper is
- `amount` (a number, to 5; when left out 1): how much

**stroke**: a line of paint over the body, as a brush goes. Every other kind can go along a line as well, with a mask by stroke

- `points` ([[x, y, z], …]; needed): places on the body that it goes through
- `radius` (metres; when left out 0.03): how wide the brush is, from its middle
- `soft` (0 to 1; when left out 0.4): how much of that it fades out over
- `dash` (metres): a seam: stitches as long as this, with gaps half as long between them
- `mirror` (x | y | z, or a list): x, y or z, or a list of them: the same on the other side of the body’s own middle

Words, numbers, labels, signs and pictures in one place are kinds of it too: text, label and decal. guide marks has them.

A tip of a stroke is the name of a form, or:

- `form` (round | square | flat | bristle | chalk | sponge | spatter; when left out round): round; square; flat, a broad pen held at one angle; bristle, a stiff brush with streaks; chalk, rough with the grain of the body; sponge; spatter, drops all around
- `file` (a text): a picture of the project in place of a form: what is light in it paints, or what is solid in one with clear parts
- `invert` (true or false; when left out false): of a picture: what is dark paints
- `spacing` (a number, from 0.02 to 20): how far one print is from the next, as a part of the radius; when left out as suits the form
- `scatter` (a number, to 20; when left out 0): how far beside the line prints land, as a part of the radius
- `turn` (degrees, from -360 to 360; when left out 0): turns each print
- `follow` (true or false): whether prints turn with the way of the stroke; when left out as suits the form
- `vary` (0 to 1; when left out 0): how much the prints differ in size, turn and strength
- `seed` (a whole number, from 0 to 99999; when left out 1): another number throws them another way
- `from` (a text): what on the shelf it is

and masks by:

**strokes**: painted by hand: strokes that show the layer and strokes that rub it out, in their order. After other masks it goes over what those leave

- `strokes` (a list of { points, radius, soft, strength, erase, mirror, tip }, needed): the strokes in the order in which they were painted
  - `points` ([[x, y, z], …]; needed): places on the body that it goes through: between them it stays on the surface
  - `radius` (metres; when left out 0.03): how wide the brush is, from its middle
  - `soft` (0 to 1; when left out 0.4): how much of that it fades out over
  - `strength` (0 to 1; when left out 1): how much it covers: several weak ones over one another cover more
  - `erase` (true or false; when left out false): rubs out what the strokes before it left
  - `mirror` (x | y | z, or a list): x, y or z, or a list of them: the same on the other side of the body’s own middle
  - `tip` ({ form, file, invert, spacing, scatter, turn, follow, vary, seed, from }): what the brush leaves where it touches, when that is not round: { form, spacing, scatter, … } or the name of a form
  - `form` (round | square | flat | bristle | chalk | sponge | spatter; when left out round): round; square; flat, a broad pen held at one angle; bristle, a stiff brush with streaks; chalk, rough with the grain of the body; sponge; spatter, drops all around
  - `file` (a text): a picture of the project in place of a form: what is light in it paints, or what is solid in one with clear parts
  - `invert` (true or false; when left out false): of a picture: what is dark paints
  - `spacing` (a number, from 0.02 to 20): how far one print is from the next, as a part of the radius; when left out as suits the form
  - `scatter` (a number, to 20; when left out 0): how far beside the line prints land, as a part of the radius
  - `turn` (degrees, from -360 to 360; when left out 0): turns each print
  - `follow` (true or false): whether prints turn with the way of the stroke; when left out as suits the form
  - `vary` (0 to 1; when left out 0): how much the prints differ in size, turn and strength
  - `seed` (a whole number, from 0 to 99999; when left out 1): another number throws them another way
  - `from` (a text): what on the shelf it is
- `full` (true or false; when left out false): begins with all of it, for strokes that rub out, in place of nothing
- `how` (over | times | plus | less; when left out over): with those before it in the list: over goes on from what they leave

**select**: on the faces that a choice means (guide mesh); with soft or a mark in it, as strongly as it says

- `select` (a choice: see guide mesh; needed): the choice

**near**: in a ball about a place, or all round a line through several: a horn, a leg, a finger, on all its sides

- `at` ([x, y, z] in metres): the place
- `points` ([[x, y, z], …]): or the places of the line, best within the body
- `radius` (metres; when left out 0.1): how far it reaches
- `soft` (0 to 1; when left out 0.5): how much of that it fades out over
- `mirror` (x | y | z, or a list): x, y or z, or a list of them: the same on the other side of the body’s own middle

**stroke**: along a line over the body, as a brush goes: between its places it stays on the surface

- `points` ([[x, y, z], …]; needed): places on the body that it goes through
- `radius` (metres; when left out 0.03): how wide the brush is, from its middle
- `soft` (0 to 1; when left out 0.4): how much of that it fades out over
- `dash` (metres): a seam: stitches as long as this, with gaps half as long between them
- `mirror` (x | y | z, or a list): x, y or z, or a list of them: the same on the other side of the body’s own middle

A material is on many bodies. What is painted on one of its layers for one body alone stands with that body, as "masks" beside its "layers":

- `masks` (a list of { layer, strokes, full, how }): masks painted by hand on layers of its material, on this body alone: they go over the masks that those have
  - `layer` (a text; needed): the layer of the material, by its name
  - `strokes` (a list of { points, radius, soft, strength, erase, mirror, tip }, needed): the strokes in the order in which they were painted
  - `points` ([[x, y, z], …]; needed): places on the body that it goes through: between them it stays on the surface
  - `radius` (metres; when left out 0.03): how wide the brush is, from its middle
  - `soft` (0 to 1; when left out 0.4): how much of that it fades out over
  - `strength` (0 to 1; when left out 1): how much it covers: several weak ones over one another cover more
  - `erase` (true or false; when left out false): rubs out what the strokes before it left
  - `mirror` (x | y | z, or a list): x, y or z, or a list of them: the same on the other side of the body’s own middle
  - `tip` ({ form, file, invert, spacing, scatter, turn, follow, vary, seed, from }): what the brush leaves where it touches, when that is not round: { form, spacing, scatter, … } or the name of a form
  - `form` (round | square | flat | bristle | chalk | sponge | spatter; when left out round): round; square; flat, a broad pen held at one angle; bristle, a stiff brush with streaks; chalk, rough with the grain of the body; sponge; spatter, drops all around
  - `file` (a text): a picture of the project in place of a form: what is light in it paints, or what is solid in one with clear parts
  - `invert` (true or false; when left out false): of a picture: what is dark paints
  - `spacing` (a number, from 0.02 to 20): how far one print is from the next, as a part of the radius; when left out as suits the form
  - `scatter` (a number, to 20; when left out 0): how far beside the line prints land, as a part of the radius
  - `turn` (degrees, from -360 to 360; when left out 0): turns each print
  - `follow` (true or false): whether prints turn with the way of the stroke; when left out as suits the form
  - `vary` (0 to 1; when left out 0): how much the prints differ in size, turn and strength
  - `seed` (a whole number, from 0 to 99999; when left out 1): another number throws them another way
  - `from` (a text): what on the shelf it is
  - `full` (true or false): of a layer without any mask: whether they begin with all of it or with nothing. Left out it goes by the first stroke: with all where that rubs out
  - `how` (over | times | plus | less; when left out over): with those before it in the list: over goes on from what they leave

The texture of the largest body that has a material is as many pixels wide as its size says, 1024 when left out, and smaller bodies get as many to a metre: what is finer than one of them does not show. Small things alone never get more than twice as many to a metre as the main body would: paint with a size of its own gives one of them more. Say 2048 on the material of the main body when it is to be seen from near, and let the others be: each material at 2048 is painted for minutes. For a ground or a wall say tile: one square of so many metres that goes on into itself; masks by the form of the body do not work with it.

Pictures of the project go on a body by its own places for them: map, normalMap, roughnessMap, metalnessMap, occlusionMap, emissiveMap, heightMap, opacityMap of the material, with repeat, offset and turn. Shapes have such places; the change unwrap gives any body good ones. A layer of the kind picture needs none.

Export writes every texture into the .glb. With for, export and bake write them as pictures for Unity, Unreal, Godot, glTF or the web; bake without it as pictures of the project, which a plain material of the model uses then.

## World

The light all around, the ground and what is behind.

- `light` (studio | dark | soft | day | sunset | night | none; when left out studio): the light all around: dark is a dark studio with large soft lamps on a floor of concrete, for a picture to show; none leaves only the lights of the scene
- `turn` (degrees, from -360 to 360; when left out 0): turns that light about the scene
- `strength` (a number, to 10; when left out 1): how strong it is
- `exposure` (a number, from 0.05 to 10; when left out 1): how bright the picture is
- `ground` (shadow | floor | concrete | none; when left out shadow): what is under the scene: only shadows, a floor, one of concrete that things are reflected in a little, or nothing
- `background` (a word or a colour; when left out plain): what is behind the scene: plain, sky (the sky of its light, in a dark studio its wall), clear (see-through in pictures), or a colour

A lamp of the scene shows its pool of light with ground "floor", and strength about 0.4.

light "dark" alone is enough for a picture to show: it brings the concrete and its wall along, and what is round, worn or of metal looks best in it. A light says how others see the model in the app and in pictures; a .glb goes without it.

## Lights

A light is an object: { "light": "point" | "spot" | "sun" }. A spot and a sun shine down (along -y) until they are turned, or look at something.

**point**: shines all ways, like a bulb

**spot**: a cone of light that shines down, or where it is turned

**sun**: even light from one side that shines down, or where it is turned

- `color` (a colour such as #d9a83a; when left out #ffffff): its colour
- `intensity` (a number, to 100000; when left out 1): how bright it is: a desk lamp is about 1, a ceiling light 20, a sun 3
- `distance` (metres; when left out 0): how far it reaches, in metres; 0 is as far as light goes
- `angle` (degrees, from 1 to 170; when left out 60): how wide the cone of a spot is
- `soft` (0 to 1; when left out 0.4): how soft the rim of its cone is
- `shadow` (true or false; when left out true): throws shadows

A light inside a body lights nothing beyond it, unless that glows or is clear: give a bulb a material with emissive.

## Cameras

{ "camera": true, "position", "look": the name of what it looks at }. It looks along its -z. look and export take its name as a view. A close view with blur 0.3 to 0.5 looks as a camera takes it: what is off its focus is soft.

- `fov` (degrees, from 5 to 120; when left out 35): how much it sees, from below to above; 20 is a long lens, 60 a wide one
- `blur` (a number, to 1; when left out 0): how soft all becomes that is nearer or further away than its focus, as with an open lens: 0.2 is a little, 1 much. Pictures and the view at rest show it
- `focus` (metres; when left out 0): how far away all is clear, in metres; 0 is what it looks at, and without that the middle of the model

## Movement

A clip is { length, play, tracks: { object: { position | rotation | scale | "form smile" | reach | aim: [[time, value, ease], …] } } }: the value at a time in seconds, in the object's group, as its own field has it. play is loop, once or swing (there and back).

Between keys it runs smoothly. An ease says how it goes from its key to the next:

- `smooth`: one soft movement through all keys
- `linear`: the same speed all the way
- `hold`: stays, then jumps
- `ease-in`: begins slowly
- `ease-out`: ends slowly
- `ease-in-out`: begins and ends slowly
- `overshoot`: goes a little too far and comes back
- `bounce`: falls and bounces
- `elastic`: swings about where it arrives
- `sine`: as a pendulum goes
- or the four numbers of a curve, as CSS has them: [0.3, 0, 0.2, 1]

What turns has to be a group that stands at the joint, or a shape whose origin is there. A loop ends as it began. A full turn goes to 360, linear.

Ready movements, for the tool motion:

- `nod`: leans forward and back, as a head says yes; amount in degrees, 20 when left out; about x, 2 in the length
- `shake`: turns left and right, as a head says no; amount in degrees, 18 when left out; about y, 2 in the length
- `sway`: leans from side to side, slowly, as a tree in the wind; amount in degrees, 5 when left out; about z, 1 in the length
- `spin`: turns round and round; amount in degrees, 360 when left out; about y, 1 in the length
- `bob`: floats up and down; amount in metres, 0.05 of its size when left out; along y, 1 in the length
- `bounce`: falls, bounces and goes up again; amount in metres, 0.4 of its size when left out; along y, 1 in the length
- `pulse`: grows and shrinks, as a heart beats; amount a part of its size, 0.12 when left out, 1 in the length
- `slide`: goes to one side and back; amount in metres, 0.5 of its size when left out; along x, 1 in the length
- `orbit`: goes in a ring about the middle of its group; amount in degrees, 360 when left out; about y, 1 in the length
- `arrive`: grows out of nothing and springs into its size; amount a part of its size, 1 when left out, 1 in the length

Of a skeleton, about as large as it is; amount 1 is as usual:

- `walk`: walks on its two legs, or on four; takes speed, arms, travel
- `run`: runs on two legs; an animal trots; takes speed, arms, travel
- `trot`: an animal on four legs, two and two; takes speed, travel
- `idle`: stands, breathes and shifts its weight; takes arms
- `jump`: crouches, jumps and lands on the spot; takes arms
- `wave`: raises an arm and waves; takes side, arms
- `sit`: sits down on something behind it, as high as its knees or as height says; takes height, arms
- look around: looks to one side and to the other
- `attack`: draws an arm back and strikes over the shoulder; takes side, arms
- `flap`: a bird beats its wings
- `slither`: a snake goes along in its bends; takes speed, travel
- `nod`: says yes
- `shake`: says no
- `blink`: closes its eyes now and then, by a form such as "blink"
- `talk`: moves its mouth as if it spoke, by a form such as "mouth open", or a bone called Jaw

One goes over another with the same clip and bones: walk, then wave with bones ["right arm"], or talk. bones takes names and these words:

- upper body, lower body, head, trunk, arms, legs, left arm, right arm, left leg, right leg, tail

Whoever walks stays in its place, as games want it, and the answer says how fast the ground goes by. travel has it go ahead.

Poses, for the tool animate: poses [[0, { "Left upper arm": { "by": [0, 0, 80] }, "Left lower arm": { "by": [-40, 0, 0] } }], [0.5, …]]. by is a turn from how the bone stands at rest, against the bone it hangs on. A bone that a pose does not say goes on to the next pose that says it; null is how it stands at rest. To close a loop, copy [{ "from": 0, "to": its length }].
