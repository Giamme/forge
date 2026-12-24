// source.m: source screens            says how large the Mac's screens are, and what of them is free
//           source X Y WHAT…          a small window at X, Y, from which files (paths) or links (addresses) can be dragged
#import <AppKit/AppKit.h>
@interface Source : NSView <NSDraggingSource>
@property(strong) NSArray<NSURL *> *what;
@property BOOL going;
@end
@implementation Source
- (BOOL)acceptsFirstMouse:(NSEvent *)event { return YES; }
- (void)drawRect:(NSRect)dirty { [[NSColor systemYellowColor] setFill]; NSRectFill(self.bounds); }
- (void)mouseDown:(NSEvent *)event {}
- (void)mouseDragged:(NSEvent *)event {
  if (self.going) return;
  self.going = YES;
  NSMutableArray *items = [NSMutableArray array];
  NSPoint at = [self convertPoint:event.locationInWindow fromView:nil];
  for (NSURL *url in self.what) {
    NSDraggingItem *item = [[NSDraggingItem alloc] initWithPasteboardWriter:url];
    [item setDraggingFrame:NSMakeRect(at.x - 16, at.y - 16, 32, 32) contents:[NSImage imageNamed:NSImageNameMultipleDocuments]];
    [items addObject:item];
  }
  [self beginDraggingSessionWithItems:items event:event source:self];
}
- (NSDragOperation)draggingSession:(NSDraggingSession *)session sourceOperationMaskForDraggingContext:(NSDraggingContext)context {
  return NSDragOperationCopy | NSDragOperationLink | NSDragOperationGeneric;
}
- (void)draggingSession:(NSDraggingSession *)session endedAtPoint:(NSPoint)point operation:(NSDragOperation)operation {
  self.going = NO;
  printf("the drag ended, operation %lu\n", (unsigned long)operation);
  fflush(stdout);
}
@end

int main(int argc, char **argv) {
  @autoreleasepool {
    if (argc == 2) {
      for (NSScreen *one in NSScreen.screens) printf("screen %s free %s scale %g\n", NSStringFromRect(one.frame).UTF8String, NSStringFromRect(one.visibleFrame).UTF8String, one.backingScaleFactor);
      return 0;
    }
    NSApplication *app = NSApplication.sharedApplication;
    app.activationPolicy = NSApplicationActivationPolicyRegular;
    CGFloat high = NSScreen.screens[0].frame.size.height;
    NSWindow *window = [[NSWindow alloc] initWithContentRect:NSMakeRect(atof(argv[1]), high - atof(argv[2]) - 80, 120, 80) styleMask:NSWindowStyleMaskBorderless backing:NSBackingStoreBuffered defer:NO];
    window.level = NSFloatingWindowLevel;
    Source *view = [[Source alloc] initWithFrame:NSMakeRect(0, 0, 120, 80)];
    NSMutableArray *what = [NSMutableArray array];
    for (int i = 3; i < argc; i++) {
      NSString *word = [NSString stringWithUTF8String:argv[i]];
      [what addObject:[word containsString:@"://"] ? [NSURL URLWithString:word] : [NSURL fileURLWithPath:word]];
    }
    view.what = what;
    window.contentView = view;
    [window orderFrontRegardless];
    [app run];
  }
  return 0;
}
