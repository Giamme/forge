---
name: pictures
description: Writing the words that a small picture model draws well, keeping a series in one look, and putting pictures into a project in the right shape and weight. Use before drawing a picture for a page, an article or an app, or when a project's pictures are to load faster.
---

# Pictures from words

The model draws what your words say, and fills in the rest by itself. It is small and quick, so the way to a good
picture is to draw, look, change a few words, and draw again.

## Before the first word

- Read the page or the file that the picture goes into. What does it say there, how wide does it stand, which colours
  are around it, and does text lie over it?
- Decide what the picture is for: it shows a thing, it sets a mood, or it is only a ground. One of them.
- Is a drawn picture right at all? A logo, an icon, a diagram or a chart is a drawing in lines: SVG Studio makes those.
  A screenshot is taken. A real product, place or person needs a photograph of it: never pass a drawn one off as that.

## The words

One to three plain sentences, in this order: **what is there, how it is seen, the light, the colours.** How it is drawn
comes from the look.

> A baker takes bread out of a stone oven, seen from the side. Warm light from the fire, a plain cream wall behind.

- Say one thing that the picture is about, and what it does. Three things in it are many.
- Say what is there, not what is not: "an empty street at dawn", not "no cars".
- Say where things stand: "small, at the lower right". The model takes that seriously.
- Room for a headline is said as part of the picture: "a large plain pale sky fills the upper left". It comes out so.
- Name real things: "a red enamel kettle on a wooden table by a window" beats "a cozy kitchen feeling".
- Leave out lists of praise ("masterpiece, 8k, ultra detailed"). They make nothing better, and push the subject away.
- English is safest. Imagine's own model reads other languages as well, many of those in ComfyUI do not.

## What goes wrong

Look at every picture as large as the user will, and look for these:

- **Letters.** They come out nearly right, which is wrong. Ask for none, and set the words in the page itself. A shop
  sign or a book cover grows letters by itself: turn it away, or leave it out.
- **Numbers of things.** Asked for three red apples and two green pears, it drew two and one. Ask for one, or for some.
- **Hands and people at work.** Fingers go wrong, and the one who does something can be missing: a florist arranges
  flowers, and there are only flowers. Show people from farther away, begin the sentence with them, or show the thing
  without them.
- **Things with parts.** A kettle gets two spouts, an open box a flap too many. Draw four and take the one that is right.

What is wrong after three rounds stays wrong: choose another subject, or crop it away.

## Seeds, looks and series

- The seed keeps the composition. With the same seed and one word changed, a red kettle becomes a blue one on the same
  table. Change the light or the place, and more moves. So: find a good composition first, then change words.
- A series is one look, one shape and one kind of ground. Save the look with `save_look`, with `project`, before the
  first picture, and say the ground in every one: "plain cream background". Say how a thing is drawn in the look only:
  words that contradict it make both weaker.
- Look at the series together: `see` with `sheet`. The one that falls out is drawn again.

## Shapes

| Shape | For |
|---|---|
| `square` | a product, a card, a profile |
| `landscape`, `wide` | an article, a slide, a video's still |
| `banner` | the top of a page |
| `link` | what chats and search show of a page (`og:image`) |
| `portrait`, `tall` | a phone, a poster, a story |

Draw it in the shape that it is needed in. Cutting it later loses what stands at the edges.

## Into the project

- `keep` writes the file. Name it by what is on it (`harbor-dawn.webp`, not `image1.webp`). Keep it at the width it is
  shown in, twice that for sharp screens at most.
- `webp` for pages. `jpg` for `og:image` and mails, since not every program reads WebP. `png` only where every pixel counts.
- Quality 80 for most, 60 behind text. From 300 KB on a picture is heavy: less width first, then less quality.
- There is no transparency. Where a picture should float, draw it on the colour that the page has there.

```html
<img src="/images/harbor-dawn.webp" width="1344" height="752" alt="Fishing boats in a small harbor at dawn">
```

- `width` and `height` always, so that nothing jumps while it loads. `loading="lazy"` for all but the picture at the top.
- `alt` says what is on it for whoever cannot see it. A picture that is only a ground has `alt=""`.
- Text over a picture needs a calm part of it behind, and enough contrast there: look at the page with both.
- Every file says of itself that a model made it. Leave that in.

## A project's pictures that load slowly

1. `pictures` with `heavy` lists them.
2. `fit` with `check` says what each would weigh, and writes nothing.
3. `fit` with `replace` puts the lighter ones in their place, as one step. When the ending changes, the answer names
   every file that has another name now: change what refers to it, in pages, styles, scripts and tests, and look for the
   old name once more at the end. Where you may change no such file, say where the old names are.
4. `compare` one of them with what it was, where quality matters.

Leave pictures of tests and what other programs write as they are.
