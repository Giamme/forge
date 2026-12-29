// shelf.js: a project's boards as pictures show them: each is read when it is first asked for, and again once
// something of it changed. Until then the one from before stays in its place.
export class Shelf {
  // read(name) opens a board; came is called when one is there.
  constructor(read, came) {
    this.read = read
    this.came = came
    this.kept = new Map() // name -> {modified, board}
  }

  // get is a board of the project's list, null until it came.
  get({ name, modified, broken }) {
    const had = this.kept.get(name)
    if (had?.modified === modified || broken) return had?.board ?? null
    const next = { modified, board: had?.board ?? null }
    this.kept.set(name, next)
    this.read(name).then(
      (board) => {
        next.board = board
        this.came()
      },
      () => {}, // it is gone, or does not read: the list says so when it is read again
    )
    return next.board
  }
}
