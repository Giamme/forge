// gl PAGE SECONDS [clear] [inpage]: a window with nothing in it but Apple's own web view, which shows the page of the file.
#import <AppKit/AppKit.h>
#import <WebKit/WebKit.h>
#import <objc/message.h>

int main(int argc, char **argv) {
  @autoreleasepool {
    BOOL clear = NO, inpage = NO;
    for (int i = 3; i < argc; i++) { clear |= !strcmp(argv[i], "clear"); inpage |= !strcmp(argv[i], "inpage"); }
    NSApplication *app = NSApplication.sharedApplication;
    [app setActivationPolicy:NSApplicationActivationPolicyRegular];
    NSWindow *win = [[NSWindow alloc] initWithContentRect:NSMakeRect(40, 160, 900, 420) styleMask:NSWindowStyleMaskTitled | NSWindowStyleMaskClosable | NSWindowStyleMaskResizable backing:NSBackingStoreBuffered defer:NO];
    WKWebViewConfiguration *how = [WKWebViewConfiguration new];
    SEL features = NSSelectorFromString(@"_features"), set = NSSelectorFromString(@"_setEnabled:forFeature:");
    if (inpage && [WKPreferences respondsToSelector:features]) {
      for (id feature in ((id (*)(id, SEL))objc_msgSend)([WKPreferences class], features)) {
        NSString *key = [feature valueForKey:@"key"];
        if ([key isEqualToString:@"UseGPUProcessForWebGLEnabled"]) {
          ((void (*)(id, SEL, BOOL, id))objc_msgSend)(how.preferences, set, NO, feature);
          printf("gl: WebGL in the page's own process\n");
        }
      }
    }
    WKWebView *view = [[WKWebView alloc] initWithFrame:win.contentView.bounds configuration:how];
    view.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
    if (clear) [view setValue:@NO forKey:@"drawsBackground"];
    [win.contentView addSubview:view];
    win.title = @"Apple's own";
    [win makeKeyAndOrderFront:nil];
    [app activateIgnoringOtherApps:YES];
    [view loadHTMLString:[NSString stringWithContentsOfFile:@(argv[1]) encoding:NSUTF8StringEncoding error:nil] baseURL:nil];
    double seconds = atof(argv[2]);
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)((seconds - 1) * NSEC_PER_SEC)), dispatch_get_main_queue(), ^{
      [view evaluateJavaScript:@"window.seen ? window.seen() : document.title" completionHandler:^(id answer, NSError *error) {
        printf("gl: the page says %s\n", [[NSString stringWithFormat:@"%@", answer ?: error] UTF8String]);
        fflush(stdout);
      }];
    });
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(seconds * NSEC_PER_SEC)), dispatch_get_main_queue(), ^{ exit(0); });
    [app run];
  }
}
