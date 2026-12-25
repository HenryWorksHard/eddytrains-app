import type { Metadata, Viewport } from "next";
import { Sora } from "next/font/google";
import "./globals.css";
import { ThemeProvider } from "@/components/ThemeProvider";
import NativeShell from "@/components/NativeShell";
import ViewportReset from "@/components/ViewportReset";
import PressFeedback from "@/components/PressFeedback";

// Self-hosted at build time rather than fetched from Google at runtime.
// The <link> version cost a DNS lookup, a TLS handshake and two round trips
// (stylesheet, then the font file) before the headings could paint, on a
// phone that may be on gym wifi. next/font serves the file from our own
// origin and inlines the @font-face, so there is no third-party request and
// no swap from the fallback once it arrives.
const sora = Sora({
  subsets: ["latin"],
  weight: ["400", "600", "700", "800"],
  variable: "--font-sora",
  display: "swap",
});

export const metadata: Metadata = {
  title: "CMPD Fitness",
  description: "CMPD Fitness Portal - Training & Coaching Platform",
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "CMPD",
  },
  // Safari's App Store banner on iPhone: someone using the site in Safari
  // gets a one-tap Get (or Open, if installed) for the iOS app. Safari only;
  // it never shows inside the app itself or in a saved home screen web app.
  itunes: { appId: "6839503828" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  themeColor: "#000000",
  viewportFit: "cover", // required for env(safe-area-inset-*) to return real values on iOS
};

// The portal's light mode was retired in Dec 2026: the web app, the trainer
// portal and the iOS app all use the one dark Aurora look. This clears the
// old setting so a trainer who had switched to light comes back to dark. It
// also puts the laptop's left menu back the way it was left (nav/SideNav).
const themeScript = `
  (function() {
    try {
      localStorage.removeItem('admin-theme');
      if (localStorage.getItem('cmpd:side') === 'closed') document.documentElement.dataset.side = 'closed';
    } catch (e) {}
  })();
`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={sora.variable} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
        {/* The CMPD loader's logo, fetched with the page so it is ready
            before the loader first shows (see loaderOverlay.ts). */}
        <link rel="preload" as="image" href="/cmpd-wordmark.png" />
      </head>
      <body className="antialiased min-h-screen">
        <ThemeProvider>
          <NativeShell />
          <ViewportReset />
          <PressFeedback />
          {children}
        </ThemeProvider>
      </body>
    </html>
  );
}
