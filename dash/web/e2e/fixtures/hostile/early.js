// The page begins with a tag that hides this script from whoever reads it less strictly than a browser does. The app's own
// scripts come first all the same: they take away what leads out of the page, and hear of a press before the page can.
window.early = document.scripts[0] === document.currentScript ? 'LEAK: it ran before the app’s own' : 'blocked'
window.ownFocus = HTMLElement.prototype.focus // the kit's stands in its place later, and gives a page no keys by itself
