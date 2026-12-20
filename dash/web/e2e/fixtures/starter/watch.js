// The starter's background page: hidden, with no panel. It counts forge's runs and keeps the count in
// its store, where its panels could read it.
import { forge } from './~kit/forge-kit.js'

const hello = await forge.hello
const { runs } = await forge.runs.list()
await forge.store.set({ key: 'watched', value: { runs: runs.length } })
window.backgroundReady = { panel: hello.panel, runs: runs.length }
