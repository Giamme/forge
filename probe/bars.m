// bars.m: a web view of the system with boxes that scroll without a bar, in several ways. Stays until it is stopped.
#import <AppKit/AppKit.h>
#import <WebKit/WebKit.h>
int main(int argc, char **argv) {
  @autoreleasepool {
    [NSApplication sharedApplication];
    [NSApp setActivationPolicy:NSApplicationActivationPolicyRegular];
    NSWindow *window = [[NSWindow alloc] initWithContentRect:NSMakeRect(60, 200, 760, 420) styleMask:NSWindowStyleMaskTitled backing:NSBackingStoreBuffered defer:NO];
    WKWebView *view = [[WKWebView alloc] initWithFrame:window.contentView.bounds];
    window.contentView = view;
    [view loadHTMLString:[NSString stringWithContentsOfFile:@(argv[1]) encoding:NSUTF8StringEncoding error:nil] baseURL:nil];
    [window makeKeyAndOrderFront:nil];
    [NSApp activateIgnoringOtherApps:YES];
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 4 * NSEC_PER_SEC), dispatch_get_main_queue(), ^{
      [view evaluateJavaScript:@"document.getElementById('said').textContent" completionHandler:^(id said, NSError *error) { printf("page: %s\n", [[said description] UTF8String]); fflush(stdout); }];
    });
    [NSApp run];
  }
}
