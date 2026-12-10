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
        window?.rootViewController = MainViewController()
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

/// The app's root screen: Capacitor's web view, with the launch screen's
/// logo laid over it for its first frames.
///
/// iOS hands over from the launch screen to the app with a short crossfade.
/// Capacitor's splash (the same logo, built from the same LaunchScreen
/// storyboard) only goes up on the main queue after that first frame, so the
/// crossfade ran from the logo to the bare black web view and the logo dipped
/// out and back for about 0.15s on every cold start. With the launch screen
/// laid over the web view from the start, the crossfade goes from the logo to
/// the same logo. The cover comes off once the splash is up on top of it.
final class MainViewController: CAPBridgeViewController {
    private var launchCover: UIView?

    override func viewDidLoad() {
        super.viewDidLoad()
        guard let cover = UIStoryboard(name: "LaunchScreen", bundle: nil).instantiateInitialViewController()?.view else {
            return
        }
        cover.frame = view.bounds
        cover.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        cover.isUserInteractionEnabled = false
        view.addSubview(cover)
        launchCover = cover
        // The splash plugin queued its view while the bridge loaded (before
        // this ran), so by the time this runs the splash is on top and the
        // cover can go without anything showing. A short extra beat makes
        // sure the splash has been drawn first.
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { [weak self] in
            self?.launchCover?.removeFromSuperview()
            self?.launchCover = nil
        }
    }
}
