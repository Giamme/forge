// press.c: a real pointer on a Mac. press X Y | double X Y | drag X1 Y1 X2 Y2 | move X Y, in points of the screen.
#include <ApplicationServices/ApplicationServices.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

static void post(CGEventType type, double x, double y, int clicks) {
  CGEventRef event = CGEventCreateMouseEvent(NULL, type, CGPointMake(x, y), kCGMouseButtonLeft);
  CGEventSetIntegerValueField(event, kCGMouseEventClickState, clicks);
  CGEventPost(kCGHIDEventTap, event);
  CFRelease(event);
  usleep(60000);
}

int main(int argc, char **argv) {
  if (argc < 4) return 2;
  double x = atof(argv[2]), y = atof(argv[3]);
  post(kCGEventMouseMoved, x, y, 0);
  if (!strcmp(argv[1], "move")) return 0;
  int times = !strcmp(argv[1], "double") ? 2 : 1;
  for (int i = 1; i <= times; i++) {
    post(kCGEventLeftMouseDown, x, y, i);
    if (!strcmp(argv[1], "drag")) {
      double tx = atof(argv[4]), ty = atof(argv[5]);
      for (int step = 1; step <= 12; step++) post(kCGEventLeftMouseDragged, x + (tx - x) * step / 12, y + (ty - y) * step / 12, i);
      x = tx; y = ty;
    }
    post(kCGEventLeftMouseUp, x, y, i);
  }
  return 0;
}
