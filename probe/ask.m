// ask.m: what the person lets the bundle notify that this program is in. "ask" as its argument asks first. It is an app with an icon in the Dock, as ours is.
#import <AppKit/AppKit.h>
#import <UserNotifications/UserNotifications.h>
static void turn(double seconds, BOOL (^enough)(void)) {
  NSDate *end = [NSDate dateWithTimeIntervalSinceNow:seconds];
  while (!enough() && end.timeIntervalSinceNow > 0) {
    NSEvent *event = [NSApp nextEventMatchingMask:NSEventMaskAny untilDate:[NSDate dateWithTimeIntervalSinceNow:0.1] inMode:NSDefaultRunLoopMode dequeue:YES];
    if (event) [NSApp sendEvent:event];
  }
}
int main(int argc, char **argv) {
  @autoreleasepool {
    [NSApplication sharedApplication];
    [NSApp setActivationPolicy:NSApplicationActivationPolicyRegular];
    [NSApp finishLaunching];
    [NSApp activateIgnoringOtherApps:YES];
    turn(1, ^{ return NO; });
    UNUserNotificationCenter *centre = [UNUserNotificationCenter currentNotificationCenter];
    __block BOOL said = NO;
    if (argc > 1) {
      [centre requestAuthorizationWithOptions:7 completionHandler:^(BOOL may, NSError *wrong) {
        printf("asked: %d %s\n", may, wrong ? wrong.localizedDescription.UTF8String : "");
        dispatch_async(dispatch_get_main_queue(), ^{ said = YES; });
      }];
      turn(14, ^{ return said; });
      if (!said) printf("asked: no answer yet\n");
    }
    said = NO;
    [centre getNotificationSettingsWithCompletionHandler:^(UNNotificationSettings *now) {
      printf("status %ld (0 not asked, 1 no, 2 yes)\n", (long)now.authorizationStatus);
      dispatch_async(dispatch_get_main_queue(), ^{ said = YES; });
    }];
    turn(8, ^{ return said; });
  }
  return 0;
}
