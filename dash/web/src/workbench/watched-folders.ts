// What a frame asked to hear of with files.watch. The app's server looks at a watched folder only while a page listens to
// the folder's own topic (internal/extensions/files.go), so that it rests once nobody has the extension open. A frame
// listens to the folders of the project it shows; those it asked for in another project wait until it shows that one
// again. What changed comes on the topic of all folders (useFileEvents in frame-bridge.ts).
//
// A look at a large project takes long, and the server rests after it. Who comes back to the app, from an editor or a
// terminal where a file was written, does not wait for that: whoever listens anew has the server look soon.
import { onComeBack } from '@/lib/fresh'
import type { FrameEnv } from './extension-methods'

export class WatchedFolders {
  private readonly env: Pick<FrameEnv, 'project' | 'onProject' | 'socket'>
  private readonly folders = new Map<string, { root: string; leave?: () => void }>() // by topic
  private readonly stops: (() => void)[]
  private left = false

  constructor(env: Pick<FrameEnv, 'project' | 'onProject' | 'socket'>) {
    this.env = env
    this.stops = [env.onProject(() => this.listen()), onComeBack(() => this.lookAgain())]
  }

  // add takes what files.watch answered in the project with that root, and answers what the frame is told of it.
  add(root: string, result: unknown) {
    const { topic, ...told } = (result ?? {}) as { topic?: unknown }
    if (typeof topic === 'string' && !this.left && !this.folders.has(topic)) {
      this.folders.set(topic, { root })
      this.listen()
    }
    return told
  }

  leave() {
    this.left = true
    for (const stop of this.stops) stop()
    for (const folder of this.folders.values()) folder.leave?.()
    this.folders.clear()
  }

  private lookAgain() {
    for (const [topic, folder] of this.folders) if (folder.leave) this.env.socket?.resubscribe(topic)
  }

  private listen() {
    const shown = this.env.project()?.root
    for (const [topic, folder] of this.folders) {
      if (folder.root === shown) {
        // A function of its own each time: the socket counts them, and other frames listen to the same folder.
        folder.leave ??= this.env.socket?.subscribe(topic, () => {})
      } else {
        folder.leave?.()
        folder.leave = undefined
      }
    }
  }
}
