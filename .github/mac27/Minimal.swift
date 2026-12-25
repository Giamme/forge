// A window with nothing but WebKit in it: Minimal ADDRESS SECONDS SNAPSHOT.png [clear] [clearwindow] [inset]
import Cocoa
import WebKit

final class App: NSObject, NSApplicationDelegate {
  var window: NSWindow!
  var web: WKWebView!
  func applicationDidFinishLaunching(_ note: Notification) {
    let given = CommandLine.arguments
    let inset = given.contains("inset")
    var style: NSWindow.StyleMask = [.titled, .closable, .resizable, .miniaturizable]
    if inset { style.insert(.fullSizeContentView) }
    window = NSWindow(contentRect: NSRect(x: 60, y: 140, width: 900, height: 560), styleMask: style, backing: .buffered, defer: false)
    if inset {
      window.titlebarAppearsTransparent = true
      window.titleVisibility = .hidden
      window.toolbar = NSToolbar(identifier: "bar")
      window.toolbarStyle = .unifiedCompact
    }
    if given.contains("clearwindow") { window.isOpaque = false }
    window.backgroundColor = NSColor(red: 0.92, green: 0.93, blue: 0.92, alpha: 1)
    web = WKWebView(frame: window.contentView!.bounds, configuration: WKWebViewConfiguration())
    web.autoresizingMask = [.width, .height]
    if given.contains("clear") { web.setValue(false, forKey: "drawsBackground") }
    window.contentView!.addSubview(web)
    window.makeKeyAndOrderFront(nil)
    NSApp.activate(ignoringOtherApps: true)
    web.load(URLRequest(url: URL(string: given[1])!))
    let seconds = Double(given[2])!
    DispatchQueue.main.asyncAfter(deadline: .now() + seconds) {
      self.web.takeSnapshot(with: nil) { image, error in
        if let tiff = image?.tiffRepresentation, let one = NSBitmapImageRep(data: tiff), let png = one.representation(using: .png, properties: [:]) {
          try? png.write(to: URL(fileURLWithPath: given[3]))
        } else { print("no snapshot: \(String(describing: error))") }
      }
      self.web.evaluateJavaScript("document.visibilityState + ', letters: ' + document.body.innerText.length + ', ' + innerWidth + 'x' + innerHeight + ' @' + devicePixelRatio + ', ' + navigator.userAgent") { value, error in
        print("page: \(value ?? "nothing") \(error.map { "\($0)" } ?? "")")
      }
    }
    DispatchQueue.main.asyncAfter(deadline: .now() + seconds + 4) { exit(0) }
  }
}
let app = NSApplication.shared
let mine = App()
app.delegate = mine
app.setActivationPolicy(.regular)
app.run()
