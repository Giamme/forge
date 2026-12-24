// A window with nothing but a web view, to compare with.
import Cocoa
import WebKit
let app = NSApplication.shared
app.setActivationPolicy(.regular)
let window = NSWindow(contentRect: NSRect(x: 60, y: 300, width: 640, height: 240), styleMask: [.titled, .closable], backing: .buffered, defer: false)
window.title = "A plain web view"
let view = WKWebView(frame: NSRect(x: 0, y: 0, width: 640, height: 240))
view.load(URLRequest(url: URL(string: CommandLine.arguments[1])!))
window.contentView = view
window.makeKeyAndOrderFront(nil)
app.activate(ignoringOtherApps: true)
app.run()
