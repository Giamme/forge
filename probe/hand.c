// hand.c: a real pointer on a Mac, in points of the screen.
//   hand press X Y | hand double X Y | hand move X Y | hand drag X1 Y1 X2 Y2 [MS]   (MS: how long it rests before it lets go)
#include <ApplicationServices/ApplicationServices.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

static void post(CGEventType type, double x, double y, int clicks) {
  CGEventRef event = CGEventCreateMouseEvent(NULL, type, CGPointMake(x, y), kCGMouseButtonLeft);
  CGEventSetIntegerValueField(event, kCGMouseEventClickState, clicks);
  CGEventPost(kCGHIDEventTap, event);
  CFRelease(event);
}

int main(int argc, char **argv) {
  if (argc < 4) return 2;
  double x = atof(argv[2]), y = atof(argv[3]);
  post(kCGEventMouseMoved, x, y, 0);
  usleep(150000);
  if (!strcmp(argv[1], "move")) return 0;
  int times = !strcmp(argv[1], "double") ? 2 : 1;
  for (int i = 1; i <= times; i++) {
    post(kCGEventLeftMouseDown, x, y, i);
    usleep(60000);
    if (!strcmp(argv[1], "drag") && argc >= 6) {
      double tx = atof(argv[4]), ty = atof(argv[5]);
      int rest = argc > 6 ? atoi(argv[6]) : 0;
      usleep(250000);
      for (int step = 1; step <= 30; step++) {
        post(kCGEventLeftMouseDragged, x + (tx - x) * step / 30, y + (ty - y) * step / 30, i);
        usleep(30000);
      }
      for (int t = 0; t < rest; t += 100) {
        post(kCGEventLeftMouseDragged, tx + (t / 100) % 2, ty, i);
        usleep(100000);
      }
      x = tx; y = ty;
    }
    post(kCGEventLeftMouseUp, x, y, i);
    usleep(80000);
  }
  return 0;
}
