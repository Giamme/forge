// page-tabs.mjs: the row of tabs over a page of the app, which a page of an extension gets once one of its documents has a
// tab of its own. For the parts of the pass that open several (design-tabs.mjs, model.mjs, svg.mjs).
import { until } from './asks.mjs'
import { pressOn } from './hands.mjs'

export function pageTabs(page) {
  const row = page.locator('[data-slot=page-tabs]')
  const tab = (name) => row.getByRole('tab', { name, exact: true })
  const wrong = [] // what is not as it should be
  const check = (what, is, wanted) => is === wanted || wrong.push(`${what}: ${is}, not ${wanted}`)
  // names are the tabs in their order. The one in front has a star.
  const names = () => row.getByRole('tab').evaluateAll((all) => all.map((one) => one.textContent.trim() + (one.getAttribute('aria-selected') === 'true' ? '*' : '')).join())
  return {
    row,
    tab,
    wrong,
    check,
    // inHand: a page has the keyboard. The pages of one extension share a process, and for as long as that is at work Chrome
    // gives a key to the one that had the keyboard before: pressed right after a tab, two keys went to the page behind it,
    // which was drawing its 300 drawings anew (CI on Linux and macOS). A person looks first, and types then.
    inHand: async (what, frame) => check(`who has the keyboard ${what}`, !!(await until(() => frame.evaluate(() => document.hasFocus()))), true),
    shows: async (what, wanted) => (await until(async () => (await names()) === wanted, 15)) || check(what, await names(), wanted),
    close: (name) => pressOn(page, tab(name), 1, null, 'middle'),
    // gone says that there is no row any more: the page stands alone again.
    gone: async () => (await until(async () => !(await row.count()))) || check('all closed', await names(), ''),
  }
}
