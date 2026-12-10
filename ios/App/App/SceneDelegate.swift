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
import WebKit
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

/// The app's root screen: Capacitor's web view, with the CMPD logo drawing
/// its yellow line while the app loads.
///
/// The launch screen shows the CMPD letters with no line (iOS draws it from a
/// static snapshot, so it can't move). From the app's first frame, this
/// screen lays the same picture over the web view and draws the yellow line
/// under the letters as the app loads, on the same curve as the web app's
/// loader. Capacitor's splash (the same LaunchScreen picture, put up a moment
/// later) gets the same line, in step, and this cover comes off. When the web
/// app is ready it hides the splash and its own loader carries the line on
/// from the same point, so it reads as one line drawing from the tap until
/// Home appears.
///
/// It also fixes a dip: iOS crossfades from the launch screen to the app's
/// first frame, which used to be the bare black web view because the splash
/// only goes up after it.
final class MainViewController: CAPBridgeViewController {
    private var launchCover: UIView?
    private var splashWatch: CADisplayLink?
    private let openedAt = Date()
    private let openedAtMedia = CACurrentMediaTime()

    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        // The web loader (src/components/loaderOverlay.ts) reads this to carry
        // the line on from where the native one is.
        let ms = Int64(openedAt.timeIntervalSince1970 * 1000)
        webView?.configuration.userContentController.addUserScript(
            WKUserScript(source: "window.__cmpdLaunchAt=\(ms);", injectionTime: .atDocumentStart, forMainFrameOnly: true)
        )
    }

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
        if let logo = cover.viewWithTag(LaunchLine.logoTag) {
            LaunchLine.draw(on: logo, since: openedAtMedia)
        }
        // Capacitor's splash goes up on the next turn of the main queue. Once
        // it is there, give it the same line and take this cover off.
        let watch = CADisplayLink(target: self, selector: #selector(handOverToSplash))
        watch.add(to: .main, forMode: .common)
        splashWatch = watch
    }

    @objc private func handOverToSplash() {
        guard let cover = launchCover else {
            stopWatching()
            return
        }
        for sub in view.subviews where sub !== cover {
            if let logo = sub.viewWithTag(LaunchLine.logoTag) {
                LaunchLine.draw(on: logo, since: openedAtMedia)
                dropCover()
                return
            }
        }
        // The splash never came up: don't hide the app behind the cover.
        if CACurrentMediaTime() - openedAtMedia > 3 {
            dropCover()
        }
    }

    private func dropCover() {
        launchCover?.removeFromSuperview()
        launchCover = nil
        stopWatching()
    }

    private func stopWatching() {
        splashWatch?.invalidate()
        splashWatch = nil
    }
}

/// The CMPD logo's yellow line, growing from the left on a time curve while
/// the app loads: 90% x (1 - e^(-t / 0.8s)), the same curve the web loader
/// uses, so the two meet at the same point.
final class LaunchLine: UIView {
    /// The logo image view's tag in LaunchScreen.storyboard.
    static let logoTag = 4242

    // Where the line sits, as fractions of the LaunchLogo image's size. Set to
    // land exactly on the web loader's line (the CSS in globals.css), which
    // sits a touch higher and thicker than the line in the old splash art:
    // measured from simulator video at the hand-over.
    private static let x: CGFloat = 0.0204
    private static let y: CGFloat = 0.8598
    private static let width: CGFloat = 0.4752
    private static let height: CGFloat = 0.0932

    private let fill = CALayer()

    static func draw(on logo: UIView, since start: CFTimeInterval) {
        guard !logo.subviews.contains(where: { $0 is LaunchLine }) else { return }
        let line = LaunchLine()
        line.translatesAutoresizingMaskIntoConstraints = false
        line.isUserInteractionEnabled = false
        logo.addSubview(line)
        // Fractions of the logo's own size (left = logo width x fraction, etc).
        NSLayoutConstraint.activate([
            NSLayoutConstraint(item: line, attribute: .left, relatedBy: .equal, toItem: logo, attribute: .right, multiplier: x, constant: 0),
            NSLayoutConstraint(item: line, attribute: .top, relatedBy: .equal, toItem: logo, attribute: .bottom, multiplier: y, constant: 0),
            NSLayoutConstraint(item: line, attribute: .width, relatedBy: .equal, toItem: logo, attribute: .width, multiplier: width, constant: 0),
            NSLayoutConstraint(item: line, attribute: .height, relatedBy: .equal, toItem: logo, attribute: .height, multiplier: height, constant: 0),
        ])
        line.grow(since: start)
    }

    override init(frame: CGRect) {
        super.init(frame: frame)
        backgroundColor = .clear
        // #facc15, the web loader's yellow.
        fill.backgroundColor = UIColor(red: 250 / 255, green: 204 / 255, blue: 21 / 255, alpha: 1).cgColor
        fill.anchorPoint = CGPoint(x: 0, y: 0.5)
        layer.addSublayer(fill)
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) is not used")
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        fill.bounds = bounds
        fill.position = CGPoint(x: 0, y: bounds.midY)
        CATransaction.commit()
    }

    private func grow(since start: CFTimeInterval) {
        let span: Double = 30
        let step: Double = 0.05
        let steps = Int(span / step)
        var values: [NSNumber] = []
        var times: [NSNumber] = []
        for i in 0...steps {
            let t = Double(i) * step
            values.append(NSNumber(value: 0.9 * (1 - exp(-t / 0.8))))
            times.append(NSNumber(value: t / span))
        }
        let animation = CAKeyframeAnimation(keyPath: "transform.scale.x")
        animation.values = values
        animation.keyTimes = times
        animation.duration = span
        // Started at app launch, wherever this line is added, so every copy
        // of it is at the same point.
        animation.beginTime = fill.convertTime(start, from: nil)
        animation.fillMode = .both
        animation.isRemovedOnCompletion = false
        fill.transform = CATransform3DMakeScale(0.9, 1, 1)
        fill.add(animation, forKey: "grow")
    }
}
