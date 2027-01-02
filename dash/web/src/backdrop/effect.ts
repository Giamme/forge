// What an effect behind Home has to know, and what it can do. Places are in pixels of the window, from the top left of what
// the effect lies under.
export interface Box {
  left: number
  top: number
  right: number
  bottom: number
}

// Quiet is a place with words on the bare ground: the effect draws back there, over soft pixels, to this much of itself.
export interface Quiet extends Box {
  soft: number
  least: number
}

export type Rgb = readonly [number, number, number] // each 0 to 1

export interface Look {
  width: number
  height: number
  desk: Rgb
  ink: Rgb
  hot: Rgb // the theme's mark
  dark: boolean
  quiet: readonly Quiet[]
  shelves: readonly Box[] // what stands on Home with an edge: the composer and the widgets
}

export interface Hand {
  x: number
  y: number
  wasX: number // where it was at the picture before
  wasY: number
  vx: number // pixels a second, evened out
  vy: number
  there: number // 0 away, 1 here: it comes and goes over a moment
}

export interface Place {
  x: number
  y: number
}

export interface Effect {
  readonly idle: number // ms from one picture to the next while nobody moves, at least
  readonly moving: number // and while somebody does
  ready(): boolean // once it has what it draws with
  lay(look: Look): void // another size, colours, or other things on the page
  // draw makes the next picture, dt seconds after the last. Where one is made beside the page, the promise says that it is there,
  // and for how many ms it was made.
  draw(dt: number, hand: Hand, strikes: readonly Place[]): Promise<number> | void
  ease(): boolean // pictures come too late: it asks for less. False when there is no less.
  rest(): void // nobody will look for a while: it gives back what it holds
  end(): void
}
