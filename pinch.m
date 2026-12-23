// pinch.m: what a page in a WKWebView hears of a Mac's trackpad and mouse. It opens a window with a page, hands it events
// as the devices make them, and writes down what the page heard. The made-up events follow WebKit's own test tool.
#import <Cocoa/Cocoa.h>
#import <WebKit/WebKit.h>

@interface NSEvent (Hidden)
- (instancetype)_initWithCGEvent:(CGEventRef)event eventRef:(void *)eventRef;
@end
@interface NSApplication (Hidden)
- (void)_setCurrentEvent:(NSEvent *)event;
@end

// Pinch is one step of two fingers that go apart.
@interface Pinch : NSEvent {
  NSPoint place;
  CGFloat wider;
  NSEventPhase step;
  NSTimeInterval at;
  NSWindow *over;
}
- (instancetype)initAt:(NSPoint)point wider:(CGFloat)by step:(NSEventPhase)phase window:(NSWindow *)window;
@end

@implementation Pinch
- (instancetype)initAt:(NSPoint)point wider:(CGFloat)by step:(NSEventPhase)phase window:(NSWindow *)window {
  CGEventRef made = CGEventCreate(NULL);
  CGEventSetType(made, (CGEventType)29); // a gesture
  CGEventSetIntegerValueField(made, (CGEventField)110, 8); // of two fingers that go apart
  CGEventSetIntegerValueField(made, (CGEventField)132, phase == NSEventPhaseBegan ? 1 : phase == NSEventPhaseChanged ? 2 : 4);
  CGEventSetDoubleValueField(made, (CGEventField)113, by);
  self = [super _initWithCGEvent:made eventRef:NULL];
  if (self) {
    place = point;
    wider = by;
    step = phase;
    at = [[NSProcessInfo processInfo] systemUptime];
    over = window;
  }
  return self;
}
- (NSEventType)type { return NSEventTypeMagnify; }
- (NSEventSubtype)subtype { return (NSEventSubtype)0; }
- (NSPoint)locationInWindow { return place; }
- (CGFloat)magnification { return wider; }
- (NSEventPhase)phase { return step; }
- (NSEventPhase)momentumPhase { return NSEventPhaseNone; }
- (NSTimeInterval)timestamp { return at; }
- (NSInteger)eventNumber { return 1; }
- (NSWindow *)window { return over; }
- (NSEventModifierFlags)modifierFlags { return 0; }
- (BOOL)_isTouchesEnded { return NO; }
@end

// Ear prints what the page tells.
@interface Ear : NSObject <WKScriptMessageHandler>
@end
@implementation Ear
- (void)userContentController:(WKUserContentController *)controller didReceiveScriptMessage:(WKScriptMessage *)message {
  printf("    %s\n", [[NSString stringWithFormat:@"%@", message.body] UTF8String]);
  fflush(stdout);
}
@end

static NSWindow *window;
static WKWebView *view;

static void rest(double seconds) {
  NSDate *until = [NSDate dateWithTimeIntervalSinceNow:seconds];
  while ([until timeIntervalSinceNow] > 0) {
    NSEvent *event = [NSApp nextEventMatchingMask:NSEventMaskAny untilDate:[NSDate dateWithTimeIntervalSinceNow:0.01] inMode:NSDefaultRunLoopMode dequeue:YES];
    if (event) [NSApp sendEvent:event];
  }
}

static void say(const char *text) {
  printf("%s\n", text);
  fflush(stdout);
}

// mode says which events the page keeps for itself.
static void mode(NSString *name) {
  [view evaluateJavaScript:[NSString stringWithFormat:@"frames[0].postMessage('%@', '*')", name] completionHandler:nil];
  rest(0.3);
}

static void pinch(void) {
  NSPoint point = NSMakePoint(300, 200);
  double steps[] = {0, 0.05, 0.05, 0.1, -0.05, 0};
  for (int i = 0; i < 6; i++) {
    NSEventPhase phase = i == 0 ? NSEventPhaseBegan : i == 5 ? NSEventPhaseEnded : NSEventPhaseChanged;
    Pinch *event = [[Pinch alloc] initAt:point wider:steps[i] step:phase window:window];
    [NSApp _setCurrentEvent:event];
    [view magnifyWithEvent:event];
    [NSApp _setCurrentEvent:nil];
    rest(0.05);
  }
  rest(0.4);
  printf("    the view's own magnification: %.3f\n", view.magnification);
  [view setMagnification:1 centeredAtPoint:NSMakePoint(0, 0)];
}

// scroll is one step of a wheel, in lines, or of two fingers, in pixels.
static void scroll(double x, double y, BOOL fingers, int phase, CGEventFlags flags) {
  CGEventRef made = CGEventCreateScrollWheelEvent(NULL, fingers ? kCGScrollEventUnitPixel : kCGScrollEventUnitLine, 2, (int32_t)y, (int32_t)x);
  if (fingers) {
    CGEventSetIntegerValueField(made, kCGScrollWheelEventIsContinuous, 1);
    CGEventSetIntegerValueField(made, (CGEventField)99, phase);
  } else {
    CGEventSetDoubleValueField(made, kCGScrollWheelEventFixedPtDeltaAxis1, y);
    CGEventSetDoubleValueField(made, kCGScrollWheelEventFixedPtDeltaAxis2, x);
  }
  CGEventSetFlags(made, flags);
  NSRect there = [window convertRectToScreen:NSMakeRect(300, 200, 1, 1)];
  CGEventSetLocation(made, CGPointMake(there.origin.x, [[[NSScreen screens] objectAtIndex:0] frame].size.height - there.origin.y));
  NSEvent *event = [NSEvent eventWithCGEvent:made];
  [NSApp _setCurrentEvent:event];
  [view scrollWheel:event];
  [NSApp _setCurrentEvent:nil];
  rest(0.05);
}

static void mouse(NSEventType type, double x, double y, NSEventModifierFlags flags) {
  static NSInteger number = 0;
  NSEvent *event = [NSEvent mouseEventWithType:type location:NSMakePoint(x, y) modifierFlags:flags timestamp:[[NSProcessInfo processInfo] systemUptime] windowNumber:window.windowNumber context:nil eventNumber:++number clickCount:1 pressure:0];
  [NSApp _setCurrentEvent:event];
  if (type == NSEventTypeRightMouseDown) [view rightMouseDown:event];
  if (type == NSEventTypeRightMouseDragged) [view rightMouseDragged:event];
  if (type == NSEventTypeRightMouseUp) [view rightMouseUp:event];
  if (type == NSEventTypeLeftMouseDown) [view mouseDown:event];
  if (type == NSEventTypeLeftMouseUp) [view mouseUp:event];
  [NSApp _setCurrentEvent:nil];
  rest(0.08);
}

int main(int argc, const char **argv) {
  @autoreleasepool {
    [NSApplication sharedApplication];
    [NSApp setActivationPolicy:NSApplicationActivationPolicyRegular];
    [NSApp finishLaunching];
    printf("macOS %s, page %s\n", [[[NSProcessInfo processInfo] operatingSystemVersionString] UTF8String], argv[1]);

    WKWebViewConfiguration *how = [[WKWebViewConfiguration alloc] init];
    [how.userContentController addScriptMessageHandler:[[Ear alloc] init] name:@"tell"];
    window = [[NSWindow alloc] initWithContentRect:NSMakeRect(100, 100, 600, 400) styleMask:NSWindowStyleMaskTitled backing:NSBackingStoreBuffered defer:NO];
    view = [[WKWebView alloc] initWithFrame:NSMakeRect(0, 0, 600, 400) configuration:how];
    [window setContentView:view];
    [window makeKeyAndOrderFront:nil];
    [NSApp activateIgnoringOtherApps:YES];
    NSString *page = [NSString stringWithContentsOfFile:[NSString stringWithUTF8String:argv[1]] encoding:NSUTF8StringEncoding error:NULL];
    [view loadHTMLString:page baseURL:nil];
    rest(4);

    for (int own = 0; own < 2; own++) {
      view.allowsMagnification = own == 1;
      say(own ? "== the view may be made larger, as Safari's" : "== the view may not be made larger, as the app's own window");
      for (NSString *name in @[@"nothing", @"wheel", @"gesture", @"both"]) {
        printf("  -- a pinch, the page prevents: %s\n", [name UTF8String]);
        mode(name);
        pinch();
      }
    }
    view.allowsMagnification = NO;

    mode(@"both");
    say("== a mouse's wheel, in lines: 0.1, 0.1, 0.5, 1, 3, -0.1");
    double lines[] = {0.1, 0.1, 0.5, 1, 3, -0.1};
    for (int i = 0; i < 6; i++) scroll(0, lines[i], NO, 0, 0);
    say("  -- and with Shift");
    scroll(0, 0.1, NO, 0, kCGEventFlagMaskShift);
    scroll(0, 1, NO, 0, kCGEventFlagMaskShift);
    rest(0.5);
    say("== two fingers, in pixels: 1, 3, 18, 64, 5 across, then up");
    int down[] = {1, 3, 18, 64, 20, 4};
    for (int i = 0; i < 6; i++) scroll(i == 4 ? 5 : 0, down[i], YES, i == 0 ? 1 : 2, 0);
    scroll(0, 0, YES, 4, 0);
    rest(0.5);

    say("== a drag with the right button");
    mouse(NSEventTypeRightMouseDown, 300, 200, 0);
    mouse(NSEventTypeRightMouseDragged, 310, 190, 0);
    mouse(NSEventTypeRightMouseDragged, 330, 180, 0);
    mouse(NSEventTypeRightMouseUp, 330, 180, 0);
    rest(0.3);
    say("== a click with Ctrl");
    mouse(NSEventTypeLeftMouseDown, 300, 200, NSEventModifierFlagControl);
    mouse(NSEventTypeLeftMouseUp, 300, 200, NSEventModifierFlagControl);
    rest(0.3);
    say("== a click with Cmd");
    mouse(NSEventTypeLeftMouseDown, 300, 200, NSEventModifierFlagCommand);
    mouse(NSEventTypeLeftMouseUp, 300, 200, NSEventModifierFlagCommand);
    rest(0.3);
    say("== done");
  }
  return 0;
}
