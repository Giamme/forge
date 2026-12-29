// check.js: what will not be said well, told before anybody hears it. The voices read numbers, dates, short forms and
// addresses as a person would; what is left is what a writer for the ear mends.
import { people } from './cast.js'
import { voiceOfName } from './script.js'

const WORDS = 32 // words of a sentence that one still follows by ear
const LETTERS = 700 // characters of a line, which is most of a minute
const CODE = /[{}<>\\|]|\(\)|=>|(^|\s)[~.]{0,2}\/[\w.-]+\/|(^|\s)--?[a-z]/i
const ADDRESS = /https?:\/\/\S*[^\s.,;:!?)]/
const DIRECTION = /[([](?:(?:she|he|they) )?(?:applause|beat|chuckl|excited|gasp|giggl|laugh|loud|music|paus|quiet|sfx|sigh|slow|smil|soft|sound|whisper)[^)\]]*[)\]]/i

export const sentences = (text) => text.replace(/\s+/g, ' ').match(/[^.!?…]+(?:[.!?…](?!\s|$)[^.!?…]*)*[.!?…]*/g)?.map((one) => one.trim()).filter(Boolean) ?? []

const start = (text, most = 40) => (text.length > most ? `${text.slice(0, text.lastIndexOf(' ', most) > 12 ? text.lastIndexOf(' ', most) : most)}…` : text)

// check answers what to mend in a script, or in some of its items: [{n, say}], n the item's number, null for the whole.
export function check(script, ids = null) {
  const out = []
  script.items.forEach((item, i) => {
    if (item.kind !== 'line' || (ids && !ids.includes(item.id))) return
    const add = (say) => out.push({ n: i + 1, say })
    const { text } = item
    if (!/[\p{L}\p{N}]/u.test(text)) return void (text.trim() && add('nothing of it can be heard'))
    for (const one of sentences(text)) {
      const many = one.split(/\s+/).length
      if (many > WORDS) add(`“${start(one)}” is one sentence of ${many} words: make two or three of it`)
    }
    if (text.length > LETTERS) add(`it goes on for ${Math.round(text.length / 14)} seconds without a stop: make several lines of it`)
    const [direction] = text.match(DIRECTION) ?? []
    if (direction) add(`${direction} is read out as it stands: no voice can do it. Take it out, or make it a note: <!-- … -->`)
    const [address] = text.match(ADDRESS) ?? []
    if (address) add(`the address ${start(address)} is read out sign by sign: say what is there instead`)
    else if (CODE.test(text)) add('it has code in it, which nobody follows by ear: say what it does')
  })
  if (ids) return out
  const voices = new Map()
  for (const who of people(script)) {
    const { name } = voiceOfName(script, who)
    if (voices.has(name)) out.push({ n: null, say: `${voices.get(name)} and ${who} both have ${name}’s voice: one cannot tell who speaks` })
    else voices.set(name, who)
  }
  return out
}
