// A throwaway probe: a program with an icon in the Dock that does with its list of late documents what its input says, a line at
// a time. The words of one line are done in one turn of the main thread: "clear", "note /a/folder"; "wait 200" is by itself.
#import <AppKit/AppKit.h>
static void act(NSString *word) {
  NSDocumentController *documents = NSDocumentController.sharedDocumentController;
  if ([word isEqual:@"clear"]) [documents clearRecentDocuments:nil];
  else if ([word hasPrefix:@"note "]) [documents noteNewRecentDocumentURL:[NSURL fileURLWithPath:[word substringFromIndex:5] isDirectory:YES]];
}
@interface Probe : NSObject <NSApplicationDelegate> @end
@implementation Probe
- (void)applicationDidFinishLaunching:(NSNotification *)note {
  dispatch_async(dispatch_get_global_queue(0, 0), ^{
    char line[8192];
    while (fgets(line, sizeof line, stdin)) {
      NSString *said = [@(line) stringByTrimmingCharactersInSet:NSCharacterSet.newlineCharacterSet];
      if ([said hasPrefix:@"wait "]) usleep([said substringFromIndex:5].intValue * 1000);
      else dispatch_sync(dispatch_get_main_queue(), ^{ for (NSString *word in [said componentsSeparatedByString:@"; "]) act(word); });
      __block NSString *has;
      dispatch_sync(dispatch_get_main_queue(), ^{
        NSMutableArray *names = NSMutableArray.new;
        for (NSURL *url in NSDocumentController.sharedDocumentController.recentDocumentURLs) [names addObject:url.lastPathComponent];
        has = [names componentsJoinedByString:@" "];
      });
      printf("%s\n", has.UTF8String); fflush(stdout);
    }
    dispatch_async(dispatch_get_main_queue(), ^{ [NSApp terminate:nil]; });
  });
}
@end
int main(void) {
  @autoreleasepool {
    NSApplication *app = NSApplication.sharedApplication;
    Probe *probe = Probe.new; app.delegate = probe;
    [app setActivationPolicy:NSApplicationActivationPolicyRegular];
    [app run];
  }
}
