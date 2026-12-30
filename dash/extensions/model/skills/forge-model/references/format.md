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
- `from` (a text): of a body out of a 3D file, which form of the file it is

## Sculpt

Brushes work on the points of a body, so it needs enough of them where a brush goes: remesh gives it an even mesh first. A stroke goes through places on the body, told in its own place; the tool sculpt also takes them as they are in the scene.

Brushes:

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
