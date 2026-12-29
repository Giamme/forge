// spell.js: the model's tokens as text. A token stands for some bytes, and a letter may be spread over two of them.
const shows = (b) => (b >= 33 && b <= 126) || (b >= 161 && b <= 172) || b >= 174
// Its vocabulary writes a byte as a letter one can see: the byte's own where it has one, else the next from 256 on.
const BYTES = new Map()
for (let b = 0, next = 256; b < 256; b++) BYTES.set(String.fromCharCode(shows(b) ? b : next++), b)

export class Spelling {
  // It takes what is in the model's tokenizer.json.
  constructor({ model, added_tokens: added = [] }) {
    this.words = []
    for (const [word, id] of Object.entries(model.vocab)) this.words[id] = word
    this.added = new Map(added.map(({ id, content, special }) => [id, special ? '' : content]))
  }

  // reader takes one token after the other, and answers what each adds to the text.
  reader() {
    const decoder = new TextDecoder()
    return (id) => this.added.get(id) ?? decoder.decode(Uint8Array.from(this.words[id] ?? '', (letter) => BYTES.get(letter)), { stream: true })
  }
}
