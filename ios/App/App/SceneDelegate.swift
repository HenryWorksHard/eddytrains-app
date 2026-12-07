// Scene lifecycle entry point.
//
// WHY THIS FILE EXISTS. iOS 27 refuses to launch an app built with the iOS 27
// SDK that has not adopted the UIScene lifecycle: UIKit traps in
// _UIApplicationEvaluateRuntimeIssueForNoSceneLifecycleAdoption with
// EXC_BREAKPOINT before a single line of ours runs. On iOS 26 the same binary
// only logs a warning, which is why it passed on an iOS 26.4 simulator and
// was rejected by App Review (Guideline 2.1, "crashed on launch") on iOS 27.
//
// The body is Capacitor 8's own iOS template, unchanged. URL opens and
// universal links now arrive here rather than on AppDelegate, so they are
// forwarded through SceneDelegateProxy to keep the App plugin's events intact.

import UIKit
import Capacitor

class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }

        window = UIWindow(windowScene: windowScene)
        window?.rootViewController = CAPBridgeViewController()
        window?.makeKeyAndVisible()

        SceneDelegateProxy.shared.scene(scene, willConnectTo: session, options: connectionOptions)
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        SceneDelegateProxy.shared.scene(scene, openURLContexts: URLContexts)
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        SceneDelegateProxy.shared.scene(scene, continue: userActivity)
    }
}
