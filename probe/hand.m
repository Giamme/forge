// hand.m: a real pointer on a Mac. Reads one order a line, does it, and answers "ok" (after what it found):
//   move X Y | down BUTTON [cmd] | up BUTTON [cmd] | key CODE [^][c] | windows | cursor
#import <AppKit/AppKit.h>
#include <dlfcn.h>
#include <math.h>
#include <sys/time.h>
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
static long long now(void) {
  struct timeval t;
  gettimeofday(&t, NULL);
  return t.tv_sec * 1000LL + t.tv_usec / 1000;
}
// film FOLDER SECONDS WIDTH HEIGHT: the screen again and again, each picture that is another than the last into a file of its
// own, named by its time. It answers how many it took.
static int film(const char *folder, double seconds, int w, int h) {
  CGImageRef (*grab)(CGDirectDisplayID) = dlsym(RTLD_DEFAULT, "CGDisplayCreateImage");
  if (!grab) { printf("no CGDisplayCreateImage\n"); return 1; }
  CGColorSpaceRef rgb = CGColorSpaceCreateDeviceRGB();
  size_t size = (size_t)w * h * 4;
  unsigned char *last = calloc(size, 1), *px = calloc(size, 1);
  long long begun = now();
  int took = 0, kept = 0;
  while (now() - begun < seconds * 1000) @autoreleasepool {
    long long at = now();
    CGImageRef image = grab(CGMainDisplayID());
    if (!image) { usleep(5000); continue; }
    CGContextRef c = CGBitmapContextCreate(px, w, h, 8, w * 4, rgb, kCGImageAlphaNoneSkipLast);
    CGContextSetInterpolationQuality(c, kCGInterpolationLow);
    CGContextDrawImage(c, CGRectMake(0, 0, w, h), image);
    CGContextRelease(c);
    CGImageRelease(image);
    took++;
    if (memcmp(px, last, size)) {
      char name[600];
      snprintf(name, sizeof name, "%s/%lld-%lld.raw", folder, at, now());
      FILE *f = fopen(name, "wb");
      if (f) { fwrite(px, 1, size, f); fclose(f); kept++; }
      memcpy(last, px, size);
    }
  }
  printf("%d taken, %d of them another than the one before\n", took, kept);
  return 0;
}
int main(int argc, char **argv) {
  if (argc == 6 && !strcmp(argv[1], "film")) @autoreleasepool { return film(argv[2], atof(argv[3]), atoi(argv[4]), atoi(argv[5])); }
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
      } else if (sscanf(line, "key %d %19s", &n, more) >= 1) {
        for (int down = 1; down >= 0; down--) {
          CGEventRef e = CGEventCreateKeyboardEvent(NULL, (CGKeyCode)n, down);
          CGEventSetFlags(e, (strchr(more, '^') ? kCGEventFlagMaskControl : 0) | (strchr(more, 'c') ? kCGEventFlagMaskCommand : 0));
          CGEventPost(kCGHIDEventTap, e);
          CFRelease(e);
          usleep(30000);
        }
      } else if (sscanf(line, "pinch %lf %d", &x, &n) == 2) {
        // Two fingers on a trackpad, as Mac Mouse Fix makes them: https://github.com/noah-nuebling/mac-mouse-fix, TouchSimulator.m
        for (int i = 0; i <= n + 1; i++) {
          CGEventRef e = CGEventCreate(NULL);
          CGEventSetType(e, 29);                                        // NSEventTypeGesture
          CGEventSetIntegerValueField(e, 110, 8);                       // kIOHIDEventTypeZoom
          CGEventSetIntegerValueField(e, 132, i == 0 ? 1 : i > n ? 4 : 2); // began, changed, ended
          CGEventSetDoubleValueField(e, 113, i == 0 || i > n ? 0 : pow(x, 1.0 / n) - 1);
          CGEventSetLocation(e, at);
          CGEventPost(kCGHIDEventTap, e);
          CFRelease(e);
          usleep(25000);
        }
      } else if (!strncmp(line, "windows", 7)) {
        NSArray *all = CFBridgingRelease(CGWindowListCopyWindowInfo(kCGWindowListOptionOnScreenOnly, kCGNullWindowID));
        for (NSDictionary *one in all) {
          CGRect r;
          CGRectMakeWithDictionaryRepresentation((CFDictionaryRef)one[(id)kCGWindowBounds], &r);
          printf("%s %d %d %d %d %d\n", [one[(id)kCGWindowOwnerName] UTF8String], [one[(id)kCGWindowLayer] intValue], (int)r.origin.x, (int)r.origin.y, (int)r.size.width, (int)r.size.height);
        }
      } else if (!strncmp(line, "opens ", 6)) {
        NSString *path = [@(line + 6) stringByTrimmingCharactersInSet:NSCharacterSet.newlineCharacterSet];
        NSURL *url = [NSURL fileURLWithPath:path];
        printf("by itself in %s\n", [NSWorkspace.sharedWorkspace URLForApplicationToOpenURL:url].path.UTF8String);
        for (NSURL *one in [NSWorkspace.sharedWorkspace URLsForApplicationsToOpenURL:url]) printf("with %s\n", one.path.UTF8String);
      } else if (sscanf(line, "answers %d", &n) == 1) {
        int (*responsible)(int) = dlsym(RTLD_DEFAULT, "responsibility_get_pid_responsible_for_pid");
        printf("%d\n", responsible ? responsible(n) : -1);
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
