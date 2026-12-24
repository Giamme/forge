// dots.js: how many dots of the screen a px of this page is. A canvas is sharp with that many for each of its px.
//
// The interface size makes the page smaller or larger. Chrome says so in devicePixelRatio. WebKit, which draws the app's own
// window on a Mac and on Linux, does not: there the app draws the page smaller itself, and says by how much with its theme.
let scale = 1

// drawnAt keeps what the app says of that: hello.theme, and what comes with theme.changed.
export function drawnAt(theme) {
  scale = theme?.scale > 0 ? theme.scale : 1
}

export const dots = () => (window.devicePixelRatio || 1) * scale
