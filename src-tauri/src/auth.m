#import <LocalAuthentication/LocalAuthentication.h>
#import <dispatch/dispatch.h>

// Called on a blocking worker only. LocalAuthentication owns the entire prompt.
int atlas_verify(const char *message) {
    @autoreleasepool {
        LAContext *context = [LAContext new];
        LAPolicy policy = LAPolicyDeviceOwnerAuthentication;
        if (![context canEvaluatePolicy:policy error:nil]) return 2;
        dispatch_semaphore_t done = dispatch_semaphore_create(0);
        __block BOOL accepted = NO;
        [context evaluatePolicy:policy localizedReason:[NSString stringWithUTF8String:message]
                          reply:^(BOOL success, NSError *error) {
            accepted = success;
            dispatch_semaphore_signal(done);
        }];
        if (dispatch_semaphore_wait(done, dispatch_time(DISPATCH_TIME_NOW, 90 * NSEC_PER_SEC))) {
            [context invalidate];
            return 1;
        }
        return accepted ? 0 : 1;
    }
}
