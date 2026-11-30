#import "RNUseSenseAddress.h"

// The Swift half (UseSenseAddressBridge) through this pod's generated header:
// framework builds (use_frameworks!) and static library builds name it differently.
#if __has_include(<react_native_usesense/react_native_usesense-Swift.h>)
#import <react_native_usesense/react_native_usesense-Swift.h>
#else
#import "react_native_usesense-Swift.h"
#endif

@implementation RNUseSenseAddress

+ (void)configureWithLaunchOptions:(NSDictionary *)launchOptions
                    deepLinkScheme:(NSString *)deepLinkScheme
{
  [self configureWithLaunchOptions:launchOptions
                    deepLinkScheme:deepLinkScheme
                        apiBaseURL:nil
             accessWiFiInformation:NO];
}

+ (void)configureWithLaunchOptions:(NSDictionary *)launchOptions
                    deepLinkScheme:(NSString *)deepLinkScheme
                        apiBaseURL:(NSString *)apiBaseURL
             accessWiFiInformation:(BOOL)accessWiFiInformation
{
  [UseSenseAddressBridge configureWithLaunchOptions:launchOptions
                                     deepLinkScheme:deepLinkScheme
                                         apiBaseURL:apiBaseURL
                              accessWiFiInformation:accessWiFiInformation];
}

+ (BOOL)handleNotificationResponse:(UNNotificationResponse *)response
{
  return [UseSenseAddressBridge handleNotificationResponse:response];
}

+ (BOOL)isAvailable
{
  return UseSenseAddressBridge.isAvailable;
}

@end
