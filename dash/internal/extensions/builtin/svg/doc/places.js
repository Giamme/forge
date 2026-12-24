// places.js: where people meet the icon of an app, and how it stands there. view/places.js shows that on the page, and
// ai/look.js to an AI.
import { LOOKS } from './tile.js'

const PHONE = 0.225 // how round an iPhone cuts them, as a share of a side
const CUTS = [
  { title: 'Round', scheme: 'light', cut: 0.5 },
  { title: 'Soft', scheme: 'dark', cut: 0.3 },
  { title: 'Square', scheme: 'light', cut: 0.18 },
]
const NIGHT = '#1c1c1e' // what an iPhone lays under one for the dark
const THEMED = { under: '#d5e3ff', tint: '#0f305f' } // as a phone may colour a shape
const WASH = '#ffb35c' // and what is grey

// placesOf are the places that targets have icons for: {id, title, screens}. A screen is {title, scheme, look (of
// Source)}, and may say
//   under   the colour that the place lays under what has no ground
//   cut     how round it cuts the square
//   shows   how much of the square one sees there
//   safe    across what circle nothing is ever cut: all three as a share of a side
//   tint    the colour that it gives to a shape
//   wash    the colour that it gives to what is grey
export function placesOf(source, plan, targets) {
  const on = new Set(targets)
  const look = (name) => source.look(name, plan)
  const places = []
  if (on.has('web')) {
    const drawing = source.tab(plan)
    const screen = (scheme) => ({ title: `On ${scheme}`, scheme, look: { drawing, scheme, share: 1, ground: null, round: 0, margin: 0 } })
    places.push({ id: 'tab', title: 'In a browser’s tab', screens: [screen('light'), screen('dark')] })
  }
  if (on.has('iphone')) {
    places.push({
      id: 'iphone',
      title: 'On an iPhone',
      screens: [
        { title: 'On light', scheme: 'light', look: look('square'), cut: PHONE },
        { title: 'On dark', scheme: 'dark', look: look('dark'), cut: PHONE, under: NIGHT },
        { title: 'Tinted', scheme: 'dark', look: look('gray'), cut: PHONE, wash: WASH },
      ],
    })
  } else if (on.has('web')) places.push({ id: 'iphone', title: 'On an iPhone', screens: [{ title: 'A page on the home screen', scheme: 'light', look: look('square'), cut: PHONE }] })
  if (on.has('install')) places.push({ id: 'desktop', title: 'Installed, on a desktop', screens: ['light', 'dark'].map((scheme) => ({ title: `On ${scheme}`, scheme, look: look('tile') })) })
  if (on.has('install') || on.has('android')) {
    const name = on.has('android') ? 'layer' : 'mask'
    const { shows, safe } = LOOKS[name]
    const screens = CUTS.map((one) => ({ ...one, look: look(name), under: plan.ground, shows, safe }))
    if (name === 'layer' && source.flat) screens.push({ title: 'In its colours', scheme: 'light', look: look('shape'), cut: 0.5, shows, safe, ...THEMED })
    places.push({ id: 'android', title: 'On Android', screens })
  }
  return places
}
