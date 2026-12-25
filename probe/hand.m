// hand.m: a real pointer on a Mac. Reads one order a line, does it, and answers "ok" (after what it found):
//   move X Y | down BUTTON [cmd] | up BUTTON [cmd] | key CODE | windows | cursor
#import <AppKit/AppKit.h>
#include <unistd.h>
static CGPoint at;
static int held;
static void post(CGEventType type, int button, BOOL cmd) {
  CGEventRef e = CGEventCreateMouseEvent(NULL, type, at, button == 1 ? kCGMouseButtonLeft : button == 3 ? kCGMouseButtonRight : kCGMouseButtonCenter);
  CGEventSetIntegerValueField(e, kCGMouseEventClickState, type == kCGEventMouseMoved ? 0 : 1);
  CGEventSetFlags(e, cmd ? kCGEventFlagMaskCommand : 0);
  CGEventPost(kCGHIDEventTap, e);
  CFRelease(e);
}
int main(void) {
  @autoreleasepool {
    NSApplicationLoad();
    char line[300], word[20], more[20];
    while (fgets(line, sizeof line, stdin)) {
      double x, y;
      int n;
      more[0] = 0;
      if (sscanf(line, "move %lf %lf", &x, &y) == 2) {
        at = CGPointMake(x, y);
        post(held == 1 ? kCGEventLeftMouseDragged : held == 3 ? kCGEventRightMouseDragged : held ? kCGEventOtherMouseDragged : kCGEventMouseMoved, held ? held : 1, NO);
        usleep(20000);
      } else if (sscanf(line, "down %d %19s", &n, more) >= 1) {
        held = n;
        post(n == 1 ? kCGEventLeftMouseDown : n == 3 ? kCGEventRightMouseDown : kCGEventOtherMouseDown, n, more[0] == 'c');
      } else if (sscanf(line, "up %d %19s", &n, more) >= 1) {
        held = 0;
        post(n == 1 ? kCGEventLeftMouseUp : n == 3 ? kCGEventRightMouseUp : kCGEventOtherMouseUp, n, more[0] == 'c');
      } else if (sscanf(line, "key %d", &n) == 1) {
        for (int down = 1; down >= 0; down--) {
          CGEventRef e = CGEventCreateKeyboardEvent(NULL, (CGKeyCode)n, down);
          CGEventPost(kCGHIDEventTap, e);
          CFRelease(e);
          usleep(30000);
        }
      } else if (!strncmp(line, "windows", 7)) {
        NSArray *all = CFBridgingRelease(CGWindowListCopyWindowInfo(kCGWindowListOptionOnScreenOnly, kCGNullWindowID));
        for (NSDictionary *one in all) {
          CGRect r;
          CGRectMakeWithDictionaryRepresentation((CFDictionaryRef)one[(id)kCGWindowBounds], &r);
          printf("%s %d %d %d %d %d\n", [one[(id)kCGWindowOwnerName] UTF8String], [one[(id)kCGWindowLayer] intValue], (int)r.origin.x, (int)r.origin.y, (int)r.size.width, (int)r.size.height);
        }
      } else if (!strncmp(line, "cursor", 6)) {
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wdeprecated-declarations"
        NSCursor *now = NSCursor.currentSystemCursor;
#pragma clang diagnostic pop
        NSDictionary *known = @{@"arrow" : NSCursor.arrowCursor, @"text" : NSCursor.IBeamCursor, @"hand" : NSCursor.pointingHandCursor};
        NSString *is = now ? [NSString stringWithFormat:@"other %@ %@", NSStringFromSize(now.image.size), NSStringFromPoint(now.hotSpot)] : @"unknown";
        for (NSString *name in known) {
          NSCursor *one = known[name];
          if (now && NSEqualSizes(one.image.size, now.image.size) && NSEqualPoints(one.hotSpot, now.hotSpot)) is = name;
        }
        printf("%s\n", is.UTF8String);
      }
      printf("ok\n");
      fflush(stdout);
      (void)word;
    }
  }
  return 0;
}
