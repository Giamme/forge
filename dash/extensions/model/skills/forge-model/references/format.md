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
- `origin` (center | bottom | top | left | right | front | back, two of them such as "bottom left", or three numbers from -1 to 1): the point of its box that its position is about, and that it turns about
- `mirror` ("x" | "y" | "z", or a list of them): it is there a second time, mirrored across the middle of its group. Both are one object: a change is of both.
- `repeat` ({ count, offset, turn, grow } for a row, { count, around, angle } for a ring, or a list of them): live copies.
  - `count` (a whole number, from 2 to 200; when left out 3): how many there are, the first one with them
  - `offset` ([x, y, z] in metres; when left out [0,0,0]): how far each is from the one before
  - `turn` ([x, y, z] in degrees; when left out [0,0,0]): how far each is turned against the one before
  - `grow` (a number, from 0.01 to 100; when left out 1): how large each is against the one before
  - `around` (x | y | z): the axis of the group they stand around, in a ring
  - `angle` (degrees, from -3600 to 3600; when left out 360): how far round the ring goes
- `look` (the name of an object, or [x, y, z]): a camera looks at it, a light shines on it, all else turns its front to it
- `modifiers` ([{ kind, … }], one after the other): what is done to a shape. guide modifiers lists them.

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
- `bevel` (metres; when left out 0): how far its edges are rounded
- `bevelSteps` (a whole number, from 1 to 12; when left out 4): how finely a rounded edge is drawn; 1 cuts it straight
- `twist` (degrees, from -3600 to 3600; when left out 0): how far its front is turned against its back
- `taper` (a number, to 100; when left out 1): how large its front is against its back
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

**mesh**: any form, from points and faces; the subdivide modifier makes a smooth one of a rough cage

- `points` ([[x, y, z], …]; when left out [[-0.5,0,0.5],[0.5,0,0.5],[0.5,0,-0.5],[-0.5,0,-0.5],[0,0.8,0]]): its points, each [x, y, z]
- `faces` ([[0, 1, 2], …]; when left out [[3,2,1,0],[0,1,4],[1,2,4],[2,3,4],[3,0,4]]): its faces, each the numbers of three or more points, counter-clockwise seen from outside; the first point is 0
- `smooth` (true or false; when left out false): shades it as one smooth surface
- `flat` (true or false; when left out false): draws every face flat, for a low-poly look

**file**: a .glb, .gltf or .obj of the project as it is, in one piece. bring with apart, or ungroup later, makes a group of its parts, which are objects like all others then. Their materials come along as those of the scene, but for one with pictures, or with more to it than a material here can say: that stays in the file, and a part shows it for as long as it has none of the scene.

- `file` (a text): a .glb, .gltf or .obj file, by its path in the project
- `part` (a text): only this part of it, by the name the file gives it, with the parts that lie in it
- `alone` (true or false; when left out false): without the parts that lie in it, which are objects of their own then
- `size` (metres; when left out 0): how long its longest side is, in metres; 0 leaves it as it is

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

**displace**: pushes its surface in and out by a pattern: hills, stone, bricks, scales, bark, waves

- `pattern` (soft | rough | ridged | cells | cracks | pores | warts | waves | bark | scales | bricks | weave; when left out soft): soft, soft hills, as of clay or cloth; rough, rough on every scale, as broken stone; ridged, sharp ridges with valleys between, as mountains and wrinkles; cells, pebbles that lie side by side; cracks, thin cracks between flat pieces, as dry earth; pores, small round dents, as in skin or an orange; warts, small round bumps, as on a toad; waves, even waves that run along y; bark, long furrows up and down, as bark; scales, scales that lie over one another, as of a fish or a dragon; bricks, bricks with their joints between, twice as wide as high; weave, threads over and under one another, as cloth
- `height` (metres, below 0 the other way; when left out 0.02): how far it goes out or in at most, in metres; below 0 what stood out goes in
- `size` (metres; when left out 0.2): how wide one bump, brick or scale is, in metres
- `turn` ([x, y, z] in degrees; when left out [0,0,0]): how the pattern is turned
- `seed` (a whole number, from 0 to 99999; when left out 1): another number gives another one of the kind
- `way` (up, down, left, right, front, back, or [x, y, z]): pushes this way; when left out the way the surface looks
- `select` (a choice: see guide mesh): only these of its points, and those that soft has go along; when left out all
- `detail` (metres): how short its edges are made first, in metres; when left out a sixth of the size, and 0 leaves them

**smooth**: takes small bumps out of all of a body, and leaves its form and what it holds as they are. relax evens out chosen points between those beside them; the brush smooth of sculpt does it where it goes

- `size` (metres): what is smaller than that goes, in metres; when left out twice as long as its edges are
- `part` (0 to 1; when left out 1): how much of it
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

Another mesh of the same form:

**remesh**: gives it an even mesh, nearly all of faces with four corners, by what it fills: parts that overlap become one skin, holes are closed. What brushes work on best. Materials, tags, masks and colours stay where they were, a uv does not

- `edge` (metres): how long its edges are, in metres: a quarter of the narrowest brush, and less than half of its thinnest part
- `faces` (a whole number, from 50 to 250000): or about how many faces it has; when neither is said as many as it had, and 5000 at least
- `sharp` (true or false; when left out true): keeps its sharp edges; false rounds them off by the width of a face
- `wall` (metres; when left out 0): of a body that is not closed: makes a wall of this thickness of it. 0 closes its holes

**fewer**: takes faces away where that shows least, for a game or a web page. Open rims, sharp edges, borders of materials and tags and the seams of its uv stay

- `part` (0 to 1, from 0.001; when left out 0.5): how many stay, as a part of its triangles
- `to` (a whole number, from 4 to 250000): or how many triangles stay

**finer**: cuts faces in smaller ones, evenly, and leaves its form as it is: so that a part of it can bend, or be sculpted

- `edge` (metres; needed): how long an edge may be at most, in metres
- `select` (a choice: see guide mesh): which faces; when left out all

**quads**: puts pairs of triangles together to faces with four corners, which are cut in loops and smoothed better

- `angle` (degrees, from 0 to 90; when left out 30): by how much two of them may turn at most

A place for pictures and paint:

## Mesh

What works on parts of a body stands in its modifiers with all else, and the tool mesh adds to them. Places are told in the body's own place, before its origin, position, rotation and scale; the tools mesh, sculpt and probe also take and tell them in the scene.

What works on its faces, edges and points:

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
- `within` (degrees; when left out 45): with facing: how far they may look past it
- `box` ([[x, y, z], [x, y, z]]): what lies in a box, by its least and its greatest corner
- `near` ([x, y, z]): the one nearest to a place; with radius, all that lie in a ball about it
- `radius` (metres): with near: how large that ball is
- `loop` ([x, y, z]): the loop of edges that goes through the edge nearest to a place
- `ring` ([x, y, z]): the band of faces across the edge nearest to a place, or the edges that it crosses
- `part` ([x, y, z]): all that hangs together with the face nearest to a place
- `sharp` (degrees): edges whose faces turn by at least that much
- `rim` (true): open edges, with a face on one side only
- `tag` (a name, or a list): faces that were given that name; "new" are those that the change before made
- `mark` (a name): points as strongly as a mark says
- `material` (a name, or a list): faces of that material
- `faces` ([0, 4, …]): faces by their numbers
- `points` ([0, 4, …]): points by their numbers
- `grow` (a whole number): that many rows more round it, or fewer when it is below 0
- `soft` (metres): points beyond it go along, less and less up to that far
- `any` ([choice, …]): what one of several choices says
- `not` (choice): without what that choice says

forms are what a body can turn into: { "smile": { "value": 0, "modifiers": […] } }, where modifiers only move its points. A clip moves how much there is of one: "form smile": [[0, 0], [1, 1]].

- `value` (a number, from -2 to 2; when left out 0): how much of it there is at rest: 0 none, 1 all

## Sculpt

Strokes push and pull the surface of a body as fingers do clay. The tool sculpt takes them, and looks at what came of them. The shortest one is { "brush": "draw", "at": [0, 0.2, 0.1], "radius": 0.05 }: its height goes by its radius. One that goes along has a "path" of places.

The brushes:

- `draw`: raises the surface, or lowers it with a strength below 0
- `clay`: puts on a flat layer of clay that fills what is lower first; below 0 it takes one off
- `inflate`: blows up: each point goes out the way it looks itself
- `layer`: raises all under it by the same height, with a steep rim: a plate, a badge, a lip; below 0 a recess
- `crease`: cuts a sharp fold and draws its sides together; below 0 a sharp ridge
- `pinch`: draws the surface together toward the stroke, so that an edge gets sharper; below 0 it spreads it
- `smooth`: smooths out what is small against its radius, only where it goes: the modifier smooth does all of a body
- `flatten`: makes it flat: what stands out goes down, what lies deep comes up
- `scrape`: takes off what stands out, down to a plane
- `fill`: fills what lies deep, up to a plane
- `pattern`: puts a pattern in it: pores, scales, bark, cracks
- `grab`: takes hold of what is under it and moves it `by` so much, on both sides of a thin part
- `snake`: pulls a horn, a tentacle or a branch out along its path; radius says how thick it is at each place
- `twist`: turns what is under it by an `angle` about the way it looks there, or about `way`
- `grow`: makes what is under it larger about its place, or smaller with a strength below 0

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

How to go about it: begin with a body that has about the form, a ball or a soft join of a few. Have remesh give it an even mesh, with edges a quarter as long as the narrowest brush, or say detail with a stroke, which makes the mesh finer under it alone. First the large forms with wide strokes (grab, draw, clay), then smaller ones, creases and patterns last, each some three times as narrow as before. Look after every few strokes. Take the last ones back rather than mend them with more. smooth between the steps, with the width of what it is to even out. mirror does both sides at once.

Places are told in the body's own place, as its modifiers have them; the tool sculpt takes them as they are in the scene, unless it is told places "body". They need not be on the surface, only nearer to it than the radius. mirror goes by the body's own axes.

Brushes:

**sculpt**: works on it with brushes, one stroke after the other

- `strokes` (a list of { brush, at, path, curve, radius, strength, height, by, angle, falloff, way, mirror, mask, detail, through, pattern, size, turn, seed }, needed): the strokes in their order. The shortest is a brush, a place and a radius
  - `brush` (draw | clay | inflate | layer | crease | pinch | smooth | flatten | scrape | fill | pattern | grab | snake | twist | grow; needed): what it does there
  - `at` ([x, y, z] in metres): the place on the surface where it works; it goes to the nearest place of it
  - `path` ([[x, y, z], …]): or places that it goes through, one after the other. Between them it stays on the surface; only snake goes through the air
  - `curve` (true or false; when left out true): a path of three places or more is a curve through them; false goes straight from one to the next
  - `radius` (metres, or a list; needed): how far it reaches from its place, in metres, or one for each place of the path: a brow of 5 cm has about 0.02
  - `strength` (a number, from -4 to 4; when left out 1): how strongly; 1 is as much as usual, below 0 it goes the other way. At 1 draw goes 0.3, clay goes 0.16, inflate goes 0.3, layer goes 0.14, crease goes 0.25, pattern goes 0.08 of its radius
  - `height` (metres, below 0 the other way): how far it goes in its middle, in metres, in the place of strength, for draw, clay, inflate, layer, crease, pattern; for flatten, scrape, fill how much further out the plane lies, or in below 0
  - `by` ([x, y, z] in metres): for grab: how far and which way, such as [0, 0.1, 0]
  - `angle` (degrees, from -720 to 720; when left out 45): for twist: how far it turns
  - `falloff` (soft | round | sharp | cone | flat): how it fades out toward its rim: flat works evenly nearly to there, sharp only in its middle. When left out soft for draw, inflate, pinch, smooth, grab, twist, grow; sharp for crease; flat for clay, layer, flatten, scrape, fill, pattern, snake
  - `way` (up, down, left, right, front, back, or [x, y, z]): goes this way, and not the way that the surface looks; for twist the axis
  - `mirror` (x | y | z): does the same on the other side: "x" for left and right, across the middle of the body's own place, or several of x, y and z
  - `mask` (a choice: see guide mesh): only there: the name of a mark, or of a tag, or a choice; { "not": … } for all but that
  - `detail` (metres): makes the mesh under it as fine as this, in metres, or as coarse. When left out the mesh stays as it is, but for pattern, snake, which make what they need; 0 keeps it there too
  - `through` (true or false; when left out false): takes all within its radius, also what looks away or hangs together elsewhere: a thin wall is dented on both its sides
  - `pattern` (soft | rough | ridged | cells | cracks | pores | warts | waves | bark | scales | bricks | weave; when left out pores): for pattern: which one
  - `size` (metres): for pattern: how wide one bump, scale or brick is, in metres; when left out a quarter of the radius
  - `turn` ([x, y, z] in degrees; when left out [0,0,0]): for pattern: how it is turned
  - `seed` (a whole number, from 0 to 99999; when left out 1): for pattern: another number gives another one of the kind

## Bones

A bone is a group with a tip: { "name": "Upper arm", "bone": [0, -0.3, 0], "position": […], "children": [ the next bone ] }. It turns about its own place, and a clip moves it as any other object. A body with a skin bends with bones.

- `bone` ([x, y, z] in metres): where its tip is, from its own place: that makes a group a bone

skin, on a body:

- `bones` (a name, or a list): the bones it goes along with: a name stands for that bone and all that hang on it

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
- `clearcoat` (0 to 1; when left out 0): a coat of clear varnish over it
- `sheen` (0 to 1; when left out 0): the soft light on the rim of cloth
- `map` (a text): a picture on it: a .png, .jpg or .webp file of the project

Ready ones:

- Everyday: white plastic, black plastic, red plastic, blue plastic, yellow plastic, green plastic, rubber, clay, ceramic, porcelain, car paint
- Metal: steel, chrome, aluminium, iron, brass, gold, copper, bronze, black metal
- Wood and stone: oak, walnut, pine, bark, stone, marble, concrete, brick
- Soft: cloth, leather, paper, skin
- Outdoors: leaf, grass, earth, sand, snow, water
- Clear and bright: glass, frosted glass, warm light, cold light, neon, screen

Bare metal has metalness 1 and shows what is around it. Glass has transmission 1 and a thickness.

## World

The light all around, the ground and what is behind.

- `light` (studio | soft | day | sunset | night | none; when left out studio): the light all around: none leaves only the lights of the scene
- `turn` (degrees, from -360 to 360; when left out 0): turns that light about the scene
- `strength` (a number, to 10; when left out 1): how strong it is
- `exposure` (a number, from 0.05 to 10; when left out 1): how bright the picture is
- `ground` (shadow | floor | none; when left out shadow): what is under the scene: only shadows, a floor, or nothing
- `background` (a word or a colour; when left out plain): what is behind the scene: plain, sky (the sky of its light), clear (see-through in pictures), or a colour

A lamp shows its pool of light with ground "floor", and strength about 0.4.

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

{ "camera": true, "position", "look": the name of what it looks at }. It looks along its -z. look takes its name as a view.

- `fov` (degrees, from 5 to 120; when left out 35): how much it sees, from below to above; 20 is a long lens, 60 a wide one

## Movement

A clip is { length, play, tracks: { object: { position | rotation | scale: [[time, value, ease], …] } } }: the value at a time in seconds, in the object's group, as its own field has it. play is loop, once or swing (there and back).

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
