import type { CapacitorConfig } from "@capacitor/cli";

/**
 * SledWerx iOS and Android proofs of concept (one shared configuration).
 *
 * The app is a thin native shell that loads the live website. Capacitor
 * documents `server.url` as not intended for production; it is approved
 * strictly for these proofs of concept (see docs/ios-proof-of-concept.md and
 * docs/android-proof-of-concept.md).
 *
 * Security choices (keep the native bridge limited to trusted content):
 * - Only https://mysledwerx.com loads inside the app. Every other site opens
 *   in Safari or the Android browser, outside the app, with no access to the bridge.
 * - `allowNavigation` stays empty (and, on iOS, app-bound domains are
 *   enforced), so no other host can load in the web view.
 * - No optional plugins. The built-in HTTP, cookie and system bar plugins
 *   are switched off, so the page can reach almost nothing native.
 * - No credentials, keys or bypass secrets are stored in this file or the app.
 */
const SERVER_URL = "https://mysledwerx.com";

const config: CapacitorConfig = {
  appId: "com.mysledwerx.app",
  appName: "SledWerx",
  // Only the offline screen is bundled; the app itself comes from SERVER_URL.
  webDir: "www",
  backgroundColor: "#0b0d10",
  // Lets the website recognize the app later without changing anything now.
  appendUserAgent: "SledWerxApp/0.1",
  loggingBehavior: "none",
  server: {
    url: SERVER_URL,
    cleartext: false,
    allowNavigation: [],
    // Shown when a page can't load, for example with no internet connection.
    errorPath: "offline.html",
  },
  ios: {
    // Keeps content clear of the notch, Dynamic Island and home bar
    // without any change to the website.
    contentInset: "automatic",
    backgroundColor: "#0b0d10",
    allowsLinkPreview: false,
    limitsNavigationsToAppBoundDomains: true,
    handleApplicationNotifications: false,
    webContentsDebuggingEnabled: false,
  },
  android: {
    // Same choices as iOS: HTTPS only, no web inspector in the app.
    // The safe areas, Back button and sign-in cookie saving are handled in
    // android/app/src/main/java/com/mysledwerx/app/MainActivity.java.
    backgroundColor: "#0b0d10",
    allowMixedContent: false,
    webContentsDebuggingEnabled: false,
  },
  plugins: {
    CapacitorHttp: { enabled: false, disabled: true },
    CapacitorCookies: { enabled: false, disabled: true },
    SystemBars: { disabled: true },
  },
};

export default config;
