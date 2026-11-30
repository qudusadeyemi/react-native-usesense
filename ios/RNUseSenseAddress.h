#import <Foundation/Foundation.h>
#import <UserNotifications/UserNotifications.h>

NS_ASSUME_NONNULL_BEGIN

/// The native lines a React Native app adds for Human at Address (spec 8.11,
/// SDK-41). In `application:didFinishLaunchingWithOptions:`, on the main
/// thread, before it returns:
///
///     #import "RNUseSenseAddress.h"
///     [RNUseSenseAddress configureWithLaunchOptions:launchOptions deepLinkScheme:@"yourscheme"];
///
/// It must run in native code at launch, not from JS: iOS relaunches the app
/// in the background for the module's location events and background tasks,
/// and the handlers must be registered before launch finishes. It forwards to
/// the native `UseSenseAddress.configure(launchOptions:...)`, and does nothing
/// when this build has no address module.
@interface RNUseSenseAddress : NSObject

/// `deepLinkScheme`: your organisation's scheme for address reminder links
/// (registered as a URL type in Info.plist), or nil without reminder links.
+ (void)configureWithLaunchOptions:(nullable NSDictionary *)launchOptions
                    deepLinkScheme:(nullable NSString *)deepLinkScheme;

/// The same, with the API the module talks to (default
/// https://api.usesense.ai) and whether the app holds the Access Wi-Fi
/// Information entitlement.
+ (void)configureWithLaunchOptions:(nullable NSDictionary *)launchOptions
                    deepLinkScheme:(nullable NSString *)deepLinkScheme
                        apiBaseURL:(nullable NSString *)apiBaseURL
             accessWiFiInformation:(BOOL)accessWiFiInformation;

/// Call from `userNotificationCenter:didReceiveNotificationResponse:withCompletionHandler:`.
/// For a tap on one of the module's notifications it opens the progress screen
/// and returns YES; for anyone else's it returns NO.
+ (BOOL)handleNotificationResponse:(UNNotificationResponse *)response;

/// YES when this build includes the native address module.
+ (BOOL)isAvailable;

@end

NS_ASSUME_NONNULL_END
