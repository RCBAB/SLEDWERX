# iOS proof of concept

Approved 2026-12-24 (development plan item 9, first mobile assignment).
Branch `claude/project-thread-wgz9ut`; draft pull request, not merged.

The goal is a working SledWerx app on the owner's iPhone (and iPad) through
**internal TestFlight**, to learn whether the existing Next.js app works well
inside an iOS app before choosing a production architecture.

**Capacitor's remote-URL loading (`server.url`) is approved strictly for
this proof of concept.** Capacitor documents it as "not intended for use in
production", and App Store approval is uncertain. It is not a commitment to
a production architecture.

## What it is

A thin native iOS shell, built with Capacitor 9, that opens
https://mysledwerx.com in a web view. Every screen, server action and
database rule is the existing website, unchanged.

```
mobile/                      # Separate package: not part of the website build
├── capacitor.config.ts      # App ID, mysledwerx.com, security settings
├── package.json             # Capacitor only (core, iOS, CLI)
├── www/
│   ├── offline.html         # "No internet connection" screen with Try again
│   └── index.html           # Required by Capacitor; never shown normally
└── ios/App/                 # Xcode project (Swift Package Manager)
    ├── App/Info.plist       # Permissions, app-bound domains, dark appearance
    └── App/Assets.xcassets  # App icon and launch screen from the official artwork
mobile/assets/               # Approved app icon (SVG source and 1024 × 1024 PNG), shared with Android
codemagic.yaml               # Cloud build, signing and TestFlight upload
```

### Isolation from the website

- The website's `package.json`, `package-lock.json`, source code, Vercel
  settings and Supabase settings are unchanged.
- The only website files touched are `tsconfig.json` and
  `eslint.config.mjs`, which now skip the `mobile/` folder so the website's
  type check and lint ignore the app shell.
- Nothing is deployed. The first build loads the live site exactly as a
  browser would.

### Security (native bridge limited to trusted content)

- Only mysledwerx.com loads inside the app. Apple's app-bound domains
  (`WKAppBoundDomains`: mysledwerx.com, www.mysledwerx.com and the local
  offline screen) and `limitsNavigationsToAppBoundDomains` stop any other
  site from loading in the web view.
- `allowNavigation` is empty. Links to other sites (manufacturer parts
  pages, for example) open in Safari, outside the app and away from the
  bridge.
- No optional Capacitor plugins are installed. The built-in HTTP, cookie
  and system bar plugins are disabled (`plugins.*.disabled`), so web content
  can reach almost nothing native. Push notification handling is off.
- HTTPS only (`cleartext: false`); web inspector off in release builds.
- No credentials, API keys or Vercel bypass secrets are in the repository or
  the app. Signing keys live only in Codemagic and Apple's systems.
- Capacitor 9.2.1 already blocks navigation to its internal proxy path,
  the subject of a 2026 security advisory.

### App details

| Setting | Value |
| --- | --- |
| Name | SledWerx |
| Bundle ID | `com.mysledwerx.app` |
| Devices | iPhone and iPad, all orientations on iPad |
| Minimum iOS | 16 |
| App icon | Approved 2026-12-26: solid black, white SLED above red WERX, red, orange and white stripes beneath; the original logo paths and colors, rearranged only (`mobile/assets/app-icon.svg`). From Version 1.0, Build 2 |
| Appearance | Dark, light status bar text, `#0b0d10` background |
| Safe areas | Content kept clear of the notch, Dynamic Island and home bar by the shell (`contentInset: automatic`), with no website change |
| Camera and photos | Permission messages for camera, photo library and saving to Photos; uploads use the website's existing photo pickers |
| User agent | Adds `SledWerxApp/0.1`, so the website can recognize the app later |
| Export compliance | `ITSAppUsesNonExemptEncryption = false` (HTTPS only) |

## Owner setup, one step at a time

Each step is given in the project thread when the previous one is done.

1. **Apple Developer Program.** Enroll as an individual at
   https://developer.apple.com/programs/enroll/ with your legal name, an
   Apple Account with two-factor authentication and your own payment card
   ($99 per year). Wait for Apple's approval email.
2. **App Store Connect agreement.** Sign in at
   https://appstoreconnect.apple.com and accept the agreement shown there.
   No paid-apps, banking or tax setup is needed.
3. **Register the bundle ID.** In Certificates, Identifiers & Profiles,
   Identifiers, add an App ID: description SledWerx, explicit bundle ID
   `com.mysledwerx.app`, no extra capabilities.
4. **Create the app record.** In App Store Connect, Apps, New App: iOS,
   name SledWerx, primary language English (U.S.), bundle ID
   `com.mysledwerx.app`, SKU `sledwerx-ios`, full access.
5. **API key for Codemagic.** Users and Access, Integrations, App Store
   Connect API: generate a team key named Codemagic with the App Manager
   role. Download the `.p8` file (only possible once) and note the Issuer ID
   and Key ID. Never paste these into chat.
6. **Codemagic account.** Sign up at https://codemagic.io with GitHub
   (personal account, free plan) and add the SLEDWERX repository only.
7. **Connect the key in Codemagic.** Personal account settings,
   Integrations, Developer Portal, Manage keys: add the key with the name
   **SledWerx Codemagic** (exactly, it is referenced by
   `codemagic.yaml`), the Issuer ID, Key ID and `.p8` file.
8. **Signing certificate.** Codemagic, Code signing identities, iOS
   certificates: Generate certificate (Apple Distribution) using that key.
   Then iOS provisioning profiles: Fetch profiles, and pick the App Store
   profile for `com.mysledwerx.app` (create it in Apple's portal if none is
   listed).
9. **First build.** In Codemagic, start the workflow
   "iOS proof of concept to TestFlight" on branch
   `claude/project-thread-wgz9ut`. It takes about 10 to 20 minutes, then
   Apple processes the upload for 10 to 30 minutes.
10. **Internal testing group.** App Store Connect, the app, TestFlight:
    create an internal group, add yourself, and enable automatic
    distribution so new builds arrive on their own.
11. **Install.** On the iPhone and iPad, install Apple's TestFlight app,
    sign in with the same Apple Account, and install SledWerx.
12. **Test account.** On mysledwerx.com, sign up a separate test account
    with an email address you control but don't use for your main account,
    and add one or two sample snowmobiles with test photos.

## Test script

Use the test account unless a step says otherwise. Record pass, fail or
notes for each line.

1. The app opens with the SledWerx launch screen, then the sign-in page.
2. Sign in. Force-quit the app and reopen: still signed in.
3. Restart the iPhone and reopen: still signed in.
4. Leave the app unopened for 7 days and reopen: still signed in.
5. Sign out, then sign in again. The website and the garage touchscreen
   stay signed in throughout.
6. My Snowmobiles, a snowmobile page, maintenance, mileage, issues, parts
   inventory, suspension and trip checklists all open and save normally.
7. Photos: take a new photo with the camera, and choose one from the
   library, for a snowmobile (including framing), an issue, a part and a
   suspension setup. Each uploads and displays correctly.
8. Deny camera access in iOS Settings, then try to take a photo: a clear
   message, no crash. Turn it back on.
9. Free Draw: draw, use full screen (iPad), save or export.
10. Parts CSV import: pick a file from the Files app.
11. Parts fiche and other outside links open in Safari; switching back
    returns to SledWerx where you left it.
12. Garage Mode on the iPad: everything works by touch and is readable from
    a distance, in portrait and landscape.
13. Airplane mode, then open the app: the No internet connection screen.
    Turn airplane mode off: it reconnects on its own or with Try again.
14. Airplane mode in the middle of a save: the save fails visibly and
    nothing is lost or duplicated once back online.
15. Layout: nothing hidden behind the notch, Dynamic Island or home bar;
    no text cut off; rotation works on the iPad.
16. Typical pages load in under 3 seconds on Wi-Fi and good mobile data.
17. Admin screens (owner's own account, view only, no changes): they open
    and display.
18. Overall: does it feel like a proper mobile app? Note anything that feels
    like a website (bounce scrolling, tap highlights, text selection,
    zooming, back navigation).

## Stages for adjustments

1. **Stage A**: the unchanged site (this build).
2. **Stage B**: app-only fixes applied by the shell (style or script layer
   in `mobile/`), with no website change.
3. **Stage C**, only if unavoidable: website changes on this branch's Vercel
   preview, with a separate build pointing at the preview. Previews use the
   production Supabase database, so only the test account is used. Needs
   app-bound domains updated for the preview host and, if Deployment
   Protection is on, a bypass secret supplied at build time, never stored
   in the app or repository. Website changes reach production only through
   a normal approved pull request.

## Known limitations

- `server.url` is unsupported by Capacitor for production; App Store
  approval for this approach is uncertain (guideline 4.2).
- An internet connection is required (approved); there is no offline mode.
- Email verification and password reset links open Safari, not the app.
  Six-digit codes are a separate assignment.
- Element full screen in Free Draw works on iPad; on iPhone, iOS limits full
  screen to video, so the website's fallback applies.
- Not built or tested here: an iOS build in CI (builds run only in
  Codemagic), payments, subscriptions, push notifications, offline use,
  Face ID, account deletion, invitation-only registration, external
  TestFlight and App Store submission.

## Rollback

Nothing in production depends on the app. Closing the pull request (or
reverting it if ever merged) removes the shell; the website is unaffected.
Expiring or removing the build in TestFlight stops installs. No database or
Supabase change was made, so none needs reversing.

## Findings

To be completed after testing: results of the test script, what would move
the app from this proof of concept to a supported production architecture,
and a sizing of the bundled alternative (which pages and server actions
would need app-side versions) that keeps the existing Next.js codebase
without a rewrite.
