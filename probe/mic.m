// mic.m: a program without a bundle that wants the microphone, as claude's voice mode does
#import <AVFoundation/AVFoundation.h>
int main(void) {
  @autoreleasepool {
    dispatch_semaphore_t said = dispatch_semaphore_create(0);
    __block BOOL may = NO;
    [AVCaptureDevice requestAccessForMediaType:AVMediaTypeAudio completionHandler:^(BOOL granted) { may = granted; dispatch_semaphore_signal(said); }];
    long late = dispatch_semaphore_wait(said, dispatch_time(DISPATCH_TIME_NOW, 25 * NSEC_PER_SEC));
    printf("%s\n", late ? "no answer" : may ? "granted" : "refused");
  }
  return 0;
}
