// what a web view of an app on this Mac can do: the version of its engine, and whether it has JSPI
import AppKit
import WebKit
let app = NSApplication.shared
class Told: NSObject, WKNavigationDelegate {
  func webView(_ view: WKWebView, didFinish navigation: WKNavigation!) {
    view.callAsyncJavaScript("const a = await navigator.gpu?.requestAdapter(); return navigator.userAgent + ' | JSPI ' + ('Suspending' in WebAssembly) + ' | card ' + !!a + ' | half ' + !!a?.features.has('shader-f16') + ' | streams ' + !!ReadableStream.prototype[Symbol.asyncIterator] + ' | Float16Array ' + (typeof Float16Array)", in: nil, in: .page) { answer in
      print("in an app's own window:", answer); exit(0) }
  }
}
let told = Told()
let view = WKWebView(frame: NSRect(x: 0, y: 0, width: 400, height: 300))
view.navigationDelegate = told
let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 400, height: 300), styleMask: [.titled], backing: .buffered, defer: false)
window.contentView = view
window.makeKeyAndOrderFront(nil)
view.loadHTMLString("<!doctype html><title>x</title>", baseURL: URL(string: "https://example.invalid/"))
print("WebKit", Bundle(for: WKWebView.self).infoDictionary?["CFBundleVersion"] ?? "?", Bundle(for: WKWebView.self).bundlePath)
DispatchQueue.main.asyncAfter(deadline: .now() + 40) { print("no answer"); exit(1) }
app.run()
