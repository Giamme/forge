// elsewhere.js: ways on to other extensions of the app, where they are there and on: from the picture of a material to
// Imagine, which makes one from words, and to whatever opens the one it has.
const MAKER = { extension: 'imagine', panel: 'imagine' }

// elsewhere gives lines for a menu: look is what the material is called, map the path of its picture, null without one.
export async function elsewhere(studio, look, map = null) {
  const { ui } = studio.bridge
  const asked = (who) => ui.openers(who).then(({ openers }) => openers, () => []) // where the app cannot say, nobody is there
  const [makers, openers] = await Promise.all([asked(MAKER), map ? asked({ file: map }) : []])
  const words = `A texture of ${look.toLowerCase()}, seen straight on, in even light`
  const line = (title, icon, to) => ({ title, icon, run: () => studio.attempt(() => ui.open(to)) })
  const lines = [...makers.map(({ title, icon }) => line(`Make one in ${title}`, icon, { ...MAKER, context: { words } })), ...openers.map(({ id, title, icon }) => line(`Open in ${title}`, icon, { file: map, with: id }))]
  return lines.length ? [null, ...lines] : []
}
