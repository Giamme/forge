// The settings of a test, and what was saved of them.
import { PrefsStore } from '@/lib/prefs'

// NAME is the app's rule for a setting's name (internal/prefs): one by another name would never be saved.
const NAME = /^[a-z][a-z0-9._-]{0,63}$/

// testPrefs is a store whose app keeps what it is given in saved. The store saves the changes of one setting one
// after another; saved has each at once, as the app has it when every save is through.
export function testPrefs(): { prefs: PrefsStore; saved: Map<string, unknown> } {
  const saved = new Map<string, unknown>()
  const prefs = new PrefsStore(async () => {})
  const set = prefs.set.bind(prefs)
  prefs.set = (key, value) => {
    if (!NAME.test(key)) throw new Error(`The app keeps no setting by the name ${key}`)
    if (value === undefined) saved.delete(key)
    else saved.set(key, value)
    return set(key, value)
  }
  return { prefs, saved }
}
