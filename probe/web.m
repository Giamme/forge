// web.m URL OUT SECONDS: a plain window with a web view and nothing else. What WebKit itself draws of the page goes to OUT.
#import <Cocoa/Cocoa.h>
#import <WebKit/WebKit.h>
int main(int argc, char **argv) {
  @autoreleasepool {
    NSApplication *app = NSApplication.sharedApplication;
    app.activationPolicy = NSApplicationActivationPolicyRegular;
    NSWindow *window = [[NSWindow alloc] initWithContentRect:NSMakeRect(60, 60, 800, 560)
      styleMask:NSWindowStyleMaskTitled | NSWindowStyleMaskClosable | NSWindowStyleMaskResizable
      backing:NSBackingStoreBuffered defer:NO];
    window.title = @(argv[0]).lastPathComponent;
    WKWebView *web = [[WKWebView alloc] initWithFrame:window.contentView.bounds configuration:[WKWebViewConfiguration new]];
    web.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
    [window.contentView addSubview:web];
    [web loadRequest:[NSURLRequest requestWithURL:[NSURL URLWithString:@(argv[1])]]];
    [window makeKeyAndOrderFront:nil];
    [app activateIgnoringOtherApps:YES];
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 5 * NSEC_PER_SEC), dispatch_get_main_queue(), ^{
      [web takeSnapshotWithConfiguration:nil completionHandler:^(NSImage *picture, NSError *wrong) {
        if (picture) {
          NSBitmapImageRep *dots = [NSBitmapImageRep imageRepWithData:picture.TIFFRepresentation];
          [[dots representationUsingType:NSBitmapImageFileTypePNG properties:@{}] writeToFile:@(argv[2]) atomically:YES];
        }
        printf("snapshot: %s\n", wrong ? wrong.description.UTF8String : "taken");
        fflush(stdout);
      }];
    });
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, atoi(argv[3]) * NSEC_PER_SEC), dispatch_get_main_queue(), ^{ [app terminate:nil]; });
    [app run];
  }
  return 0;
}
