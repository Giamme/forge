// The window's title: the notices not read yet, the page and the app, as in "(3) Add CSV export · Runs · Forge". A
// browser's tab, the task bar and the window switcher show it, and a screen reader says it when the page changes.
const said = { page: '', unread: 0 }

function say(change: Partial<typeof said>) {
  Object.assign(said, change)
  const title = said.page ? `${said.page} · Forge` : 'Forge'
  document.title = said.unread > 0 ? `(${said.unread > 99 ? '99+' : said.unread}) ${title}` : title
}

// titlePage names the page by the end of its trail, what is shown before where it is.
export function titlePage(trail: string[]) {
  say({ page: trail.slice(-2).reverse().join(' · ') })
}

export function titleUnread(unread: number) {
  say({ unread })
}
