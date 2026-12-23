// windows.swift: where the window of a program stands: x y width height, in points of the screen.
import CoreGraphics
import Foundation
let pid = Int(CommandLine.arguments[1])!
let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as! [[String: Any]]
for window in list where window[kCGWindowOwnerPID as String] as? Int == pid && window[kCGWindowLayer as String] as? Int == 0 {
  let b = window[kCGWindowBounds as String] as! [String: Any]
  print("\(b["X"]!) \(b["Y"]!) \(b["Width"]!) \(b["Height"]!)")
}
