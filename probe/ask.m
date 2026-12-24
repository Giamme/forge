// ask.m: what the person lets the bundle notify that this program is in. "ask" as its argument asks first.
#import <Foundation/Foundation.h>
#import <UserNotifications/UserNotifications.h>
int main(int argc, char **argv) {
  @autoreleasepool {
    UNUserNotificationCenter *centre = [UNUserNotificationCenter currentNotificationCenter];
    dispatch_semaphore_t said = dispatch_semaphore_create(0);
    if (argc > 1) {
      [centre requestAuthorizationWithOptions:7 completionHandler:^(BOOL may, NSError *wrong) {
        printf("asked: %d %s\n", may, wrong ? wrong.description.UTF8String : "");
        dispatch_semaphore_signal(said);
      }];
      dispatch_semaphore_wait(said, dispatch_time(DISPATCH_TIME_NOW, 25 * NSEC_PER_SEC));
    }
    [centre getNotificationSettingsWithCompletionHandler:^(UNNotificationSettings *now) {
      printf("status %ld (0 not asked, 1 no, 2 yes)\n", (long)now.authorizationStatus);
      dispatch_semaphore_signal(said);
    }];
    dispatch_semaphore_wait(said, dispatch_time(DISPATCH_TIME_NOW, 10 * NSEC_PER_SEC));
  }
  return 0;
}
