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

**twist**: turns its end against its beginning

- `angle` (degrees, from -3600 to 3600; when left out 90): how far its end is turned
- `along` (x | y | z; when left out y): the axis of the shape it goes along

**taper**: makes it thinner or wider towards its end

- `to` (a number, from 0 to 100; when left out 0.5): how wide its end is against its beginning
- `along` (x | y | z; when left out y): the axis of the shape it goes along

**subdivide**: cuts each face in smaller ones and rounds it off: a rough cage becomes a soft form

- `times` (a whole number, from 1 to 4; when left out 2): how often

**noise**: pushes its surface in and out by chance: rock, ground, bark, clouds

- `amount` (metres; when left out 0.05): how far at most, in metres
- `size` (metres; when left out 0.3): how wide a bump is, in metres
- `seed` (a whole number, from 0 to 99999; when left out 1): another number gives other bumps

Another mesh of the same form:

A place for pictures and paint:

## Mesh

What works on parts of a body stands in its modifiers with all else, and the tool mesh adds to them. Places are told in the body's own place, before its origin, position, rotation and scale; the tools mesh, sculpt and probe also take and tell them in the scene.

Each op works on what the one before left. Numbers of faces and points change with every cut, so choose by where things look and lie, by { "tag": "new" }, or by a name that tag gave. A limb: inset a face, circle and extrude { "tag": "new" } with a smaller size, bend or through. A panel: inset with each and a depth below 0, then bevel { "tag": "new", "outline": true }. A mug's handle: loopcut the wall into rows, then bridge two of its faces with bow 1. A soft form: a rough cage of four-cornered faces, hold or two loopcuts near what stays crisp, then subdivide. A symmetrical one: work on one half, then mirror.

What works on its faces, edges and points:

**extrude**: pulls faces out of the body, or pushes them into it, with walls behind them: a limb, a horn, a chimney, a recess. Its end is "new", its walls are "around". Open edges are pulled into new faces

- `select` (a choice: see guide mesh; needed): which faces; or which open edges, such as { "rim": true }
- `by` (metres, below 0 the other way): how far, in metres: above 0 outwards, below 0 into the body
- `along` (up, down, left, right, front, back, or [x, y, z]): which way; when left out each part goes where its faces look, and an edge where its surface goes on
- `each` (true or false; when left out false): pulls every face by itself, in place of all that hang together as one
- `swell` (true or false; when left out false): has each point go along its own normal, so that a curved part or a band round a body grows evenly
- `steps` (a whole number, from 1 to 128): rows of walls; when left out 1, and more where it bends
- `size` (a number, from 0 to 100; when left out 1): how large its end is against its beginning; 0 makes a tip
- `twist` (degrees, from -3600 to 3600; when left out 0): how far its end is turned about the way it goes
- `bend` (degrees, from -720 to 720; when left out 0): how far it bends on its way, as a horn or a finger does
- `to` (up, down, left, right, front, back, or [x, y, z]): which way it bends; when left out up, or to the front where it goes up or down
- `through` ([[x, y, z], …]): places that it goes through one after the other, in place of by: an arm, a tail, a handle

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
- `about` ([x, y, z] in metres): the place that it is turned and sized about; when left out the middle of what is chosen
- `each` (true or false; when left out false): turns and sizes each patch that hangs together about its own middle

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

**relax**: evens points out between those beside them: takes dents and crowding away after moving things about. What is not chosen stays, and holds the rest

- `select` (a choice: see guide mesh; needed): which faces, edges or points; all of a body draws it together a little
- `times` (a whole number, from 1 to 200; when left out 5): how often: the more, the smoother
- `part` (0 to 1; when left out 0.5): how far each goes at a time
- `keep` (true or false; when left out false): has them slide over the surface only, so that the form stays and just the faces get even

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
- `ring` ([x, y, z]): the band of faces across the edge nearest to a place, or the edges that it crosses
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

forms are what a body can turn into: { "smile": { "value": 0, "modifiers": […] } }, where modifiers only move its points. A clip moves how much there is of one: "form smile": [[0, 0], [1, 1]].

- `value` (a number, from -2 to 2; when left out 0): how much of it there is at rest: 0 none, 1 all

## Sculpt

Brushes work on the points of a body, so it needs enough of them where a brush goes: remesh gives it an even mesh first. A stroke goes through places on the body, told in its own place; the tool sculpt also takes them as they are in the scene.

Brushes:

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
