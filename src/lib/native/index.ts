// The one place that knows whether we are inside the native shell.
//
// WHY THIS FILE EXISTS. The iOS app is a Capacitor shell pointed at
// app.cmpdcollective.com, so the same React code runs in Safari and inside
// the app. Every native capability therefore has to be optional: the plugin
// has to be absent-safe on the web, and the web fallback has to stay the
// path that actually runs for most users.
//
// Two rules hold this together:
//
//   1. Plugins are imported DYNAMICALLY, never at module scope. A static
//      `import { Camera } from '@capacitor/camera'` pulls the plugin's web
//      shim into the browser bundle for every visitor who will never use it,
//      and some shims touch `navigator` on load. Dynamic import keeps them
//      out of the first paint and out of SSR.
//
//   2. Every helper returns a value the caller can act on without knowing
//      the platform. `pickImage()` returns a Blob whether it came from the
//      native camera or an `<input type="file">`, so call sites keep one
//      code path instead of branching on platform themselves.
//
// Anything that needs Apple-side configuration (push certificates, APNs
// keys) is deliberately NOT here. Local notifications need no server and no
// certificate, so reminders work the day the app is installed.

/** True only inside the Capacitor shell, never in a browser. */
export function isNative(): boolean {
  if (typeof window === 'undefined') return false;
  const cap = (window as Window & {
    Capacitor?: { isNativePlatform?: () => boolean };
  }).Capacitor;
  if (!cap) return false;
  return cap.isNativePlatform?.() ?? true;
}

/** 'ios' | 'android' | 'web'. Useful where the two native platforms differ. */
export function nativePlatform(): 'ios' | 'android' | 'web' {
  if (typeof window === 'undefined') return 'web';
  const cap = (window as Window & {
    Capacitor?: { getPlatform?: () => string };
  }).Capacitor;
  const p = cap?.getPlatform?.();
  return p === 'ios' || p === 'android' ? p : 'web';
}

/**
 * Swallows a plugin failure so a missing or broken plugin can never take a
 * page down. Native extras are garnish: if haptics fail the set still logs.
 */
async function quietly(label: string, fn: () => Promise<unknown>): Promise<void> {
  try {
    await fn();
  } catch (e) {
    // Debug, not error: on the web every one of these is expected to fail.
    if (isNative()) console.debug(`[native] ${label} failed`, e);
  }
}

// ---------------------------------------------------------------------------
// Haptics
// ---------------------------------------------------------------------------

export type HapticWeight = 'light' | 'medium' | 'heavy';

/** A tap, for confirming a set was logged or a target was hit. */
export function hapticImpact(weight: HapticWeight = 'light'): void {
  if (!isNative()) return;
  void quietly('haptic impact', async () => {
    const { Haptics, ImpactStyle } = await import('@capacitor/haptics');
    const style =
      weight === 'heavy' ? ImpactStyle.Heavy
      : weight === 'medium' ? ImpactStyle.Medium
      : ImpactStyle.Light;
    await Haptics.impact({ style });
  });
}

/** The three-state buzz iOS uses for success / warning / error. */
export function hapticNotify(kind: 'success' | 'warning' | 'error'): void {
  if (!isNative()) return;
  void quietly('haptic notification', async () => {
    const { Haptics, NotificationType } = await import('@capacitor/haptics');
    const type =
      kind === 'success' ? NotificationType.Success
      : kind === 'warning' ? NotificationType.Warning
      : NotificationType.Error;
    await Haptics.notification({ type });
  });
}

// ---------------------------------------------------------------------------
// Camera and photo library
// ---------------------------------------------------------------------------

export type ImageSourceChoice = 'camera' | 'photos' | 'ask';

/** Why no photo came back, when it wasn't the person backing out. The message is written to be shown as it is. */
export class PhotoPickError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PhotoPickError';
  }
}

const PHOTO_PROBLEMS = {
  denied:
    "CMPD Fitness isn't allowed to use your camera or photos. Tap again to pick a photo another way, or allow it in iPhone Settings, Apps, CMPD Fitness.",
  failed: "That photo couldn't be opened. Tap again to pick it another way, or try a different photo.",
  unreadable:
    "This browser can't open that photo. iPhone photos (HEIC) often don't open on a computer. Use a JPG or PNG, or add it from your phone.",
};

/** What to tell someone after pickImage() throws. */
export function photoProblem(e: unknown): string {
  return e instanceof PhotoPickError ? e.message : PHOTO_PROBLEMS.failed;
}

// Set once the native picker fails for real. The next tap then uses the web
// view's own file picker, which needs no photo permission. It can't be opened
// straight away: iOS only opens it from a tap.
let nativePickerFailed = false;
// When the native picker was opened, 0 when it isn't open. Its sheets cover
// the page, so a tap that still lands long after means nothing ever opened.
let nativePickerOpenedAt = 0;

/**
 * Converts the plugin's base64 payload into a Blob.
 *
 * Why base64 and not `webPath`: a `capacitor://` webPath has to be fetched
 * back through the local bridge, which is the exact path the 8.x advisory
 * was about, and it fails outright when the page is served from a remote
 * `server.url` like ours. base64 crosses the bridge as plain JSON and needs
 * no second request.
 */
function base64ToBlob(base64: string, mime: string): Blob {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

/**
 * Call when a screen with a photo button opens. If photo access is off, the
 * plugin refuses "Choose from library" outright, so go straight to the web
 * view's picker, which needs no access. Asked ahead of the tap because iOS
 * only opens that picker directly from one. Never prompts.
 */
export async function preparePhotoPicker(): Promise<void> {
  if (!isNative() || nativePickerFailed) return;
  await quietly('photo access check', async () => {
    const { Camera } = await import('@capacitor/camera');
    const { photos } = await Camera.checkPermissions();
    if (photos === 'denied') nativePickerFailed = true;
  });
}

/**
 * Picks one image and hands back a Blob, or null if the user backed out.
 * Throws PhotoPickError when it didn't work, so the screen can say why.
 *
 * Native: the real iOS camera / photo sheet, with the permission prompts the
 * Info.plist strings describe. Web: a hidden `<input type="file">`, created
 * and discarded per call so no markup has to change at the call site.
 */
export async function pickImage(
  source: ImageSourceChoice = 'ask',
): Promise<Blob | null> {
  if (nativePickerOpenedAt) {
    if (Date.now() - nativePickerOpenedAt < 2000) return null; // a double tap
    nativePickerFailed = true;
  }
  if (isNative() && !nativePickerFailed) {
    nativePickerOpenedAt = Date.now();
    try {
      const { Camera, CameraResultType, CameraSource } = await import(
        '@capacitor/camera'
      );
      const photo = await Camera.getPhoto({
        quality: 90,
        allowEditing: false,
        resultType: CameraResultType.Base64,
        source:
          source === 'camera' ? CameraSource.Camera
          : source === 'photos' ? CameraSource.Photos
          : CameraSource.Prompt,
        promptLabelHeader: 'Add a photo',
        promptLabelPhoto: 'Choose from library',
        promptLabelPicture: 'Take a photo',
        promptLabelCancel: 'Cancel',
        // Downscale on the device. The canvas pass in compressImage still
        // runs afterwards, but handing it a 12MP original is what makes the
        // picker feel slow on an older phone.
        width: 2000,
        correctOrientation: true,
      });
      if (!photo.base64String) throw new Error('No image data');
      return base64ToBlob(photo.base64String, `image/${photo.format || 'jpeg'}`);
    } catch (e) {
      // The plugin rejects for a cancel ("User cancelled photos app") as well
      // as for real failures: access denied, a photo that won't load from
      // iCloud, a picture it can't convert. Only the cancel is silent.
      const reason = e instanceof Error ? e.message : String((e as { message?: unknown })?.message ?? e);
      if (/cancel/i.test(reason)) return null;
      console.warn('[native] camera returned no photo:', reason);
      nativePickerFailed = true;
      throw new PhotoPickError(/denied/i.test(reason) ? PHOTO_PROBLEMS.denied : PHOTO_PROBLEMS.failed);
    } finally {
      nativePickerOpenedAt = 0;
    }
  }

  const file = await pickImageViaInput();
  if (file && !(await opensAsImage(file))) throw new PhotoPickError(PHOTO_PROBLEMS.unreadable);
  return file;
}

/** Whether this browser can draw the file. Chrome can't open an iPhone's HEIC. */
function opensAsImage(file: Blob): Promise<boolean> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const done = (opens: boolean) => {
      URL.revokeObjectURL(url);
      resolve(opens);
    };
    const img = new Image();
    img.onload = () => done(img.naturalWidth > 0);
    img.onerror = () => done(false);
    img.src = url;
  });
}

let openInput: HTMLInputElement | null = null;

/** The web path: a throwaway file input. */
function pickImageViaInput(): Promise<Blob | null> {
  return new Promise((resolve) => {
    if (typeof document === 'undefined') return resolve(null);

    openInput?.remove();
    const input = document.createElement('input');
    openInput = input;
    input.type = 'file';
    input.accept = 'image/*';
    input.style.display = 'none';
    document.body.appendChild(input);

    const finish = (value: Blob | null) => {
      input.remove();
      if (openInput === input) openInput = null;
      resolve(value);
    };

    input.addEventListener('change', () => finish(input.files?.[0] ?? null));
    // Never guess a cancel from the window getting focus back. The picker
    // closes first and the photo can land seconds later, while the phone
    // converts it or fetches it from iCloud, and guessing dropped it. A
    // browser too old for `cancel` just leaves this waiting, which is
    // harmless: nothing shows as busy until a photo arrives.
    input.addEventListener('cancel', () => finish(null));

    input.click();
  });
}

// ---------------------------------------------------------------------------
// Sharing
// ---------------------------------------------------------------------------

/**
 * Opens the native share sheet, falling back to the Web Share API and then
 * to the clipboard. Returns true if something actually handled it.
 */
export async function shareLink(opts: {
  title: string;
  text?: string;
  url: string;
}): Promise<boolean> {
  if (isNative()) {
    try {
      const { Share } = await import('@capacitor/share');
      await Share.share({
        title: opts.title,
        text: opts.text,
        url: opts.url,
        dialogTitle: opts.title,
      });
      return true;
    } catch {
      return false; // cancelled
    }
  }

  if (typeof navigator !== 'undefined' && navigator.share) {
    try {
      await navigator.share({ title: opts.title, text: opts.text, url: opts.url });
      return true;
    } catch {
      return false;
    }
  }

  try {
    await navigator.clipboard.writeText(opts.url);
    return true;
  } catch {
    return false;
  }
}

export type ShareImageResult = 'shared' | 'cancelled' | 'saved' | 'failed' | 'unsupported';

/**
 * Shares an image as a file, never as a link to it. Private photos (the
 * progress-images bucket) have no public link, and a signed one would keep
 * working for anyone it got forwarded to. Uses the Web Share API with files
 * where the platform has it (iOS Safari, Android Chrome, recent iOS web
 * views). A desktop browser without it saves the file instead, so it can be
 * shared by hand.
 *
 * Call it straight from the tap with the image already in hand: Safari
 * refuses to share if a slow download sits between the tap and the share.
 */
export async function shareImage(opts: {
  blob: Blob;
  fileName: string;
  title: string;
}): Promise<ShareImageResult> {
  if (typeof window === 'undefined') return 'unsupported';
  const file = new File([opts.blob], opts.fileName, {
    type: opts.blob.type || 'image/jpeg',
  });

  if (typeof navigator !== 'undefined' && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: opts.title });
      return 'shared';
    } catch (e) {
      return e instanceof DOMException && e.name === 'AbortError' ? 'cancelled' : 'failed';
    }
  }

  // The native share plugin only takes files saved on the device, which
  // needs a filesystem plugin this app doesn't ship. Say so rather than
  // falling back to sharing a link.
  if (isNative()) return 'unsupported';

  const href = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = href;
  a.download = opts.fileName;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 10_000);
  return 'saved';
}

// ---------------------------------------------------------------------------
// Status bar and splash
// ---------------------------------------------------------------------------

/**
 * Matches the status bar to the app's black chrome and dismisses the splash.
 *
 * Both plugins were already configured in capacitor.config.ts but neither was
 * installed, so that config did nothing: `cap sync` reported one plugin, and
 * the splash sat for its full 2s launchShowDuration whether the web view was
 * ready or not. Hiding it on first paint is what removes the dead gap.
 */
export async function primeNativeChrome(): Promise<void> {
  if (!isNative()) return;

  await quietly('status bar', async () => {
    const { StatusBar, Style } = await import('@capacitor/status-bar');
    await StatusBar.setStyle({ style: Style.Dark });
    if (nativePlatform() === 'android') {
      await StatusBar.setBackgroundColor({ color: '#000000' });
    }
  });

  await quietly('splash hide', async () => {
    const { SplashScreen } = await import('@capacitor/splash-screen');
    await SplashScreen.hide();
  });
}

// ---------------------------------------------------------------------------
// App Store rating
// ---------------------------------------------------------------------------

/**
 * True when Apple's own rating pop-up can be asked for: the iOS app, on a
 * build that has the AppReview plugin (build 13 on). Builds 10 and earlier,
 * Android and the web all say false, so the ask is simply skipped there.
 */
export function canRequestAppReview(): boolean {
  if (nativePlatform() !== 'ios') return false;
  const cap = (window as Window & {
    Capacitor?: { isPluginAvailable?: (name: string) => boolean };
  }).Capacitor;
  return cap?.isPluginAvailable?.('AppReview') ?? false;
}

/**
 * Asks iOS for its rating pop-up. iOS decides whether it actually appears
 * (at most three times a year, never again once they have rated), so this
 * can't promise anything and returns nothing.
 */
export async function requestAppReview(): Promise<void> {
  if (!canRequestAppReview()) return;
  await quietly('app review', async () => {
    const { AppReview } = await import('@capawesome/capacitor-app-review');
    await AppReview.requestReview();
  });
}
