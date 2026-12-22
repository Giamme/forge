// engines.js: what can draw: the tracer, which is always there, the small model on this computer, and the person's AI.
export class Engines {
  constructor(studio) {
    this.studio = studio
    this.model = null // what the app says of the small model: {state, …}
  }

  // list says of each how it stands: {id, title, icon, state, lamp, busy (0 to 1, while it is fetched)}.
  list() {
    return [
      { id: 'tracer', title: 'Tracer', icon: 'spline', state: 'Ready', lamp: 'green' },
      { id: 'ai', title: 'Your AI', icon: 'sparkles', state: 'In the chat', lamp: 'green' },
    ]
  }
}
