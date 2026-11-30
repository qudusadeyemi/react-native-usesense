#import "AppDelegate.h"

#import <React/RCTBundleURLProvider.h>
#import "RNUseSenseAddress.h"

@implementation AppDelegate

- (BOOL)application:(UIApplication *)application didFinishLaunchingWithOptions:(NSDictionary *)launchOptions
{
  self.moduleName = @"UseSenseExample";
  // You can add your custom initial props in the dictionary below.
  // They will be passed down to the ViewController used by React Native.
  self.initialProps = @{};

  // Human at Address: registers the background handlers and resumes an address
  // check after a relaunch. Must run before this method returns. Does nothing
  // on a build without USESENSE_ADDRESS=1.
  [RNUseSenseAddress configureWithLaunchOptions:launchOptions deepLinkScheme:nil];

  return [super application:application didFinishLaunchingWithOptions:launchOptions];
}

- (NSURL *)sourceURLForBridge:(RCTBridge *)bridge
{
  return [self bundleURL];
}

- (NSURL *)bundleURL
{
#if DEBUG
  return [[RCTBundleURLProvider sharedSettings] jsBundleURLForBundleRoot:@"index"];
#else
  return [[NSBundle mainBundle] URLForResource:@"main" withExtension:@"jsbundle"];
#endif
}

@end
