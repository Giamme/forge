// look.m: opens an address in a WKWebView, which is what the app's own window is on a Mac, does some steps in its frames,
// and prints what they answer and pictures of the window, as text.  look ADDRESS STEPS.json FOLDER
#import <Cocoa/Cocoa.h>
#import <WebKit/WebKit.h>

// Wide is a window that may be larger than the screen.
@interface Wide : NSWindow
@end
@implementation Wide
- (NSRect)constrainFrameRect:(NSRect)rect toScreen:(NSScreen *)screen { return rect; }
@end

static NSWindow *window;
static WKWebView *view;
static NSString *folder;
static NSMutableDictionary *frames; // the path of a page -> the frame that shows it

// Ear hears which pages there are, and what goes wrong in them.
@interface Ear : NSObject <WKScriptMessageHandler>
@end
@implementation Ear
- (void)userContentController:(WKUserContentController *)controller didReceiveScriptMessage:(WKScriptMessage *)message {
  NSString *said = [NSString stringWithFormat:@"%@", message.body];
  if ([said hasPrefix:@"here "]) {
    NSString *path = [said substringFromIndex:5];
    [frames setObject:message.frameInfo forKey:path];
    return;
  }
  printf("    a page says: %s\n", [[said substringToIndex:MIN((NSUInteger)400, said.length)] UTF8String]);
  fflush(stdout);
}
@end

static void rest(double seconds) {
  NSDate *until = [NSDate dateWithTimeIntervalSinceNow:seconds];
  while ([until timeIntervalSinceNow] > 0) {
    @autoreleasepool {
      NSEvent *event = [NSApp nextEventMatchingMask:NSEventMaskAny untilDate:[NSDate dateWithTimeIntervalSinceNow:0.01] inMode:NSDefaultRunLoopMode dequeue:YES];
      if (event) [NSApp sendEvent:event];
    }
  }
}

// frameOf waits for a page whose path has some words in it. nil is the app itself.
static WKFrameInfo *frameOf(NSString *words) {
  for (int i = 0; i < 300; i++) {
    for (NSString *path in [frames allKeys]) {
      if ([path containsString:words] && [path hasSuffix:@"index.html"]) return [frames objectForKey:path];
    }
    rest(0.1);
  }
  return nil;
}

static NSString *answer(NSString *work, WKFrameInfo *frame, double most) {
  __block BOOL done = NO;
  __block NSString *got = @"it took too long";
  [view callAsyncJavaScript:work arguments:@{} inFrame:frame inContentWorld:[WKContentWorld pageWorld] completionHandler:^(id result, NSError *error) {
    if (error) got = [NSString stringWithFormat:@"WRONG: %@ %@", [error localizedDescription], [[error userInfo] objectForKey:@"WKJavaScriptExceptionMessage"]];
    else got = [NSString stringWithFormat:@"%@", result];
    done = YES;
  }];
  NSDate *until = [NSDate dateWithTimeIntervalSinceNow:most];
  while (!done && [until timeIntervalSinceNow] > 0) rest(0.02);
  return got;
}

// told prints a picture as text: name.png in the folder, or name.tiff.
static void told(NSString *name, NSString *from) {
  NSString *jpg = [NSString stringWithFormat:@"%@/%@.jpg", folder, name];
  system([[NSString stringWithFormat:@"/usr/bin/sips -s format jpeg -s formatOptions 60 -Z 1200 '%@' --out '%@' >/dev/null 2>&1", from, jpg] UTF8String]);
  NSString *text = [[NSData dataWithContentsOfFile:jpg] base64EncodedStringWithOptions:0];
  printf("    a picture, %s: %lu\n", [name UTF8String], (unsigned long)[text length]);
  for (NSUInteger i = 0; i < [text length]; i += 4000) printf("IMG %s %s\n", [name UTF8String], [[text substringWithRange:NSMakeRange(i, MIN((NSUInteger)4000, [text length] - i))] UTF8String]);
  fflush(stdout);
}

// shot takes the window. With all it takes the whole screen too, and the page as WebKit itself draws it.
static void shot(NSString *name, BOOL all) {
  NSString *png = [NSString stringWithFormat:@"%@/%@.png", folder, name];
  system([[NSString stringWithFormat:@"/usr/sbin/screencapture -x -o -l %ld '%@' || echo 'the window cannot be taken'", (long)[window windowNumber], png] UTF8String]);
  told(name, png);
  if (!all) return;
  NSString *screen = [NSString stringWithFormat:@"%@/%@-screen.png", folder, name];
  system([[NSString stringWithFormat:@"/usr/sbin/screencapture -x '%@'", screen] UTF8String]);
  told([name stringByAppendingString:@"-screen"], screen);
  NSString *tiff = [NSString stringWithFormat:@"%@/%@-page.tiff", folder, name];
  __block BOOL done = NO;
  [view takeSnapshotWithConfiguration:nil completionHandler:^(NSImage *image, NSError *error) {
    if (image) [[image TIFFRepresentation] writeToFile:tiff atomically:YES];
    else printf("    WebKit takes none: %s\n", [[error localizedDescription] UTF8String]);
    done = YES;
  }];
  for (int i = 0; !done && i < 500; i++) rest(0.02);
  told([name stringByAppendingString:@"-page"], tiff);
}

int main(int argc, const char **argv) {
  @autoreleasepool {
    folder = [NSString stringWithUTF8String:argv[3]];
    frames = [NSMutableDictionary dictionary];
    NSArray *steps = [NSJSONSerialization JSONObjectWithData:[NSData dataWithContentsOfFile:[NSString stringWithUTF8String:argv[2]]] options:0 error:NULL];
    [NSApplication sharedApplication];
    [NSApp setActivationPolicy:NSApplicationActivationPolicyRegular];
    [NSApp finishLaunching];

    WKWebViewConfiguration *how = [[WKWebViewConfiguration alloc] init];
    WKUserContentController *control = [how userContentController];
    [control addScriptMessageHandler:[[Ear alloc] init] name:@"tell"];
    NSString *early = @"{ const tell = (words) => webkit.messageHandlers.tell.postMessage(words);"
                       "tell('here ' + location.pathname);"
                       "addEventListener('error', (e) => tell('ERROR ' + (e.message || (e.target && e.target.src) || e.type)), true);"
                       "addEventListener('unhandledrejection', (e) => tell('REJECTED ' + (e.reason && e.reason.message || e.reason)));"
                       "const was = console.error; console.error = (...all) => { tell('console.error ' + all.map(String).join(' ')); was.apply(console, all) } }";
    [control addUserScript:[[WKUserScript alloc] initWithSource:early injectionTime:WKUserScriptInjectionTimeAtDocumentStart forMainFrameOnly:NO]];
    window = [[Wide alloc] initWithContentRect:NSMakeRect(0, 0, 1440, 900) styleMask:NSWindowStyleMaskTitled backing:NSBackingStoreBuffered defer:NO];
    view = [[WKWebView alloc] initWithFrame:NSMakeRect(0, 0, 1440, 900) configuration:how];
    [window setContentView:view];
    [window makeKeyAndOrderFront:nil];
    [NSApp activateIgnoringOtherApps:YES];
    [view loadRequest:[NSURLRequest requestWithURL:[NSURL URLWithString:[NSString stringWithUTF8String:argv[1]]]]];
    rest(1);
    for (NSDictionary *step in steps) {
      if ([step objectForKey:@"dark"]) [window setAppearance:[NSAppearance appearanceNamed:NSAppearanceNameDarkAqua]];
      NSString *in = [step objectForKey:@"in"];
      WKFrameInfo *frame = in ? frameOf(in) : nil;
      NSDate *began = [NSDate date];
      NSString *got = in && !frame ? @"NO SUCH PAGE" : answer([step objectForKey:@"js"], frame, 90);
      printf("  %s: %s  (%.1f s)\n", [[step objectForKey:@"name"] UTF8String], [got UTF8String], -[began timeIntervalSinceNow]);
      fflush(stdout);
      if ([step objectForKey:@"rest"]) rest([[step objectForKey:@"rest"] doubleValue]);
      if ([step objectForKey:@"shot"]) shot([step objectForKey:@"shot"], [step objectForKey:@"kinds"] != nil);
    }
    printf("  that was all\n");
  }
  return 0;
}
