// shown.js: a text of GitHub's as its page shows it, for whoever gets it in place of the person who read it there: a run
// of forge, a chat, an AI. What the page leaves out can be a stranger's orders to an AI, and the person would never know
// that they went along.
import { markdown } from '../~kit/markdown.js'

// What may not show, with the words that say whether it does: in a block of code all of this shows. A remark at the
// beginning of a line goes on until it ends, and one among words to the end of its paragraph at most.
const REMARK = /^ {0,3}<!--[^]*?(?:-->[ \t]*\n?|(?![^]))|<!--(?:(?!\n[ \t]*\n)[^])*?(?:-->|(?=\n[ \t]*\n)|(?![^]))/gm
const SILENT = /<(audio|canvas|embed|form|head|iframe|math|noscript|object|script|select|style|svg|template|textarea|title|video)\b[^<>]*>((?:(?!\n[ \t]*\n)[^])*?)(?:<\/\1\s*>|(?=\n[ \t]*\n)|(?![^]))/gi
const DEFINED = /^ {0,3}\[(?!\^)([^\]\n]{1,200})\]:[ \t]*(<?[^\s>]+>?)(?:[ \t]+(?:"[^"\n]*"|'[^'\n]*'|\([^)\n]*\)))?[ \t]*$/gm
// Words that show only under the pointer, or in place of a picture. A few of them say what it is.
const HOVER = /(!\[)([^\]\n]{101,})(?=\]\()|(\]\([^()\s]{1,2000}[ \t]+["'])([^"'\n]{101,})(?=["']\))|(<[a-z][^<>]{0,2000}?\s[\w-]+=["'])([^"'<>:/]{101,})(?=["'])/gi
const FEW = 100

const squeezed = (text) => text.replace(/\s+/g, ' ').trim()

// drawn is all the words that the page shows of a text, without those that stand in for a picture. It loads nothing: an
// address that is not whole leads nowhere.
function drawn(text) {
  const box = document.createElement('div')
  box.append(...markdown(text, { comment: true, link: () => 'https://nowhere.invalid/' }))
  for (const picture of box.querySelectorAll('.fd-picture')) picture.remove()
  return squeezed(box.textContent)
}

// asShown answers the text without what does not show. instead says what stands in the place of such words.
export function asShown(text, instead = () => '') {
  if (!/<|\]:|\]\(/.test(text)) return text
  let page = null
  const shows = (words) => (page ??= drawn(text)).includes(squeezed(words))
  const isUsed = (name) => text.toLowerCase().split(`[${name.toLowerCase()}]`).length > 2
  return text
    .replace(REMARK, (all) => (shows(all) ? all : instead(all)))
    .replace(SILENT, (all, _tag, words) => (shows(words) ? all : instead(all)))
    .replace(DEFINED, (all, name, address) => (shows(all) ? all : isUsed(name) ? `[${name}]: ${address}` : instead(all)))
    .replace(HOVER, (all, ...parts) => {
      const [before, words] = parts.slice(0, 6).filter((part) => part !== undefined)
      return shows(words) ? all : `${before}${words.slice(0, FEW)}…`
    })
}
