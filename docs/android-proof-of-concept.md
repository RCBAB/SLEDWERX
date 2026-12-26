# Android proof of concept

Approved 2026-12-26 (development plan item 9, second mobile assignment).
Branch `claude/project-thread-ahd3ia`, built on top of the iOS proof of
concept branch (`claude/project-thread-wgz9ut`); draft pull request, not
merged.

The goal is a working SledWerx app on an Android phone or tablet through
**Google Play internal testing**, tested by a friend of the owner (the owner
has no Android device), to learn how the existing Next.js app works inside
an Android app.

**Capacitor's remote-URL loading (`server.url`) is approved strictly for
this proof of concept**, exactly as for iOS
([ios-proof-of-concept.md](ios-proof-of-concept.md)). It is not a
commitment to a production architecture.

## What it is

The same Capacitor 9 shell and configuration as iOS, with an Android
project added. Both apps open https://mysledwerx.com in a web view; every
screen, server action and database rule is the existing website, unchanged.

```
mobile/
├── capacitor.config.ts      # Shared: app ID, mysledwerx.com, security settings
├── package.json             # Capacitor only (core, iOS, Android, CLI)
├── www/                     # Shared offline screen
├── ios/                     # iOS project (unchanged by this assignment)
└── android/                 # Android project (Gradle)
    ├── variables.gradle     # Android 8.0 (API 26) minimum, targets API 37
    └── app/
        ├── build.gradle     # Release signing from Codemagic, version code from the build counter
        └── src/main/
            ├── AndroidManifest.xml   # Internet permission only; backups off
            ├── java/com/mysledwerx/app/MainActivity.java
            └── res/         # Launcher icons (adaptive), splash, dark theme
codemagic.yaml               # Adds the android-poc-internal workflow; iOS workflow unchanged
```

### What changed for iOS

Nothing in `mobile/ios/` changed. The shared files gained only Android
parts: an `android` section in `capacitor.config.ts`, `@capacitor/android`
in `mobile/package.json`, a second workflow and header comment in
`codemagic.yaml`. The iOS workflow still runs `npx cap sync ios` only.

### Android shell behaviour

`MainActivity.java` adds the three things the website needs from Android,
while the system bar plugin stays disabled to keep the native bridge small:

- **Safe areas:** content is kept clear of the status bar, navigation bar,
  camera cutout and keyboard (Android 15+ always draws apps edge to edge).
- **Back button:** goes back a page; on the first page it leaves the app.
- **Persistent login:** the web view's cookies are written to disk each time
  the app goes to the background, so closing the app soon after signing in
  does not lose the session.

### Security

- Only mysledwerx.com loads inside the app. Capacitor opens every other
  site in the phone's browser, outside the app and away from the bridge
  (`allowNavigation` is empty).
- No optional Capacitor plugins. The HTTP, cookie and system bar plugins
  stay disabled. Push notifications are not set up (no Firebase file).
- HTTPS only (`cleartext: false`, `allowMixedContent: false`), web
  debugging off, Android backups off (`allowBackup="false"`), so the
  sign-in session is never copied to cloud backups.
- Only the Internet permission is requested. Photo uploads use the system
  file and photo picker, which needs no permission.
- No credentials, keys or passwords are in the repository or the app.
  `*.jks` and `*.keystore` are ignored by git.

### App details

| Setting | Value |
| --- | --- |
| Name | SledWerx |
| Application ID | `com.mysledwerx.app` (same as iOS) |
| Devices | Android phones and tablets, portrait and landscape |
| Minimum Android | 8.0 (API 26), set by Capacitor 9 |
| Target | API 37 (Google Play requires 36 or newer since 2026-08-31) |
| Appearance | `#0b0d10` background, light status bar icons |
| Icon | Adaptive icon: the official snowmobile mark on the dark background |
| Launch screen | Official SledWerx logo on the dark background |
| User agent | Adds `SledWerxApp/0.1`, as on iOS |
| Version | 1.0; version code = Codemagic build number |

## Signing

Google Play App Signing holds the **app signing key** (created by Google
when the first bundle is uploaded). The owner holds only the **upload
key**, stored in Codemagic as `SledWerx Android Upload`; Google can reset a
lost upload key on request. Codemagic provides the key to Gradle at build
time (`CM_KEYSTORE_PATH`, `CM_KEYSTORE_PASSWORD`, `CM_KEY_ALIAS`,
`CM_KEY_PASSWORD`).

## Google Play rules checked 2026-12-26

- **Internal testing** (up to 100 testers, available within minutes) is
  open to a new personal account straight away.
- **12 testers for 14 days in a closed test** is required for personal
  accounts created after 2023-11-13 only before applying for production
  access. It does not affect internal testing.
- **Identity verification** with a government ID; the legal name must match
  the payments profile.
- **Device verification:** sign in to the Play Console mobile app on a
  physical, non-rooted Android device running Android 10 or newer. Google's
  help page says it takes under a minute, the device need not be kept
  afterwards, and one device can verify several accounts. It does not say
  whether the device must belong to the account owner; community reports
  say a borrowed phone works. Emulators are not accepted.
- **Android developer verification** (apps on certified devices must come
  from verified developers; four countries since 2026-09-30, worldwide
  during 2027) is covered by Play Console verification; Play apps are
  registered automatically.
- The **first upload** must be done by hand in Play Console.

## Owner setup, one step at a time

Each step is given in the project thread when the previous one is done.

1. **Google Play developer account.** At
   https://play.google.com/console/signup, choose a personal account, enter
   your legal name and address as on your ID, and pay the $25 one-time fee.
2. **Identity verification.** Upload your government ID when asked and wait
   for approval.
3. **Device verification.** With your tester's phone (Android 10+), install
   the Play Console app, sign in with your Google account, tap Verify, then
   remove your account from the phone.
4. **Phone verification** when Play Console asks.
5. **Upload key.** Install Java 21 (Eclipse Temurin, free) and run
   `keytool -genkeypair -v -keystore sledwerx-upload.keystore -alias upload -keyalg RSA -keysize 2048 -validity 10000`.
   Back up the file and password somewhere safe; never send them in chat.
6. **Add the key to Codemagic.** Code signing identities, Android
   keystores: upload the file, enter the passwords and alias `upload`, and
   use the reference name **SledWerx Android Upload** exactly.
7. **First build.** Start "Android proof of concept for Play internal
   testing" on branch `claude/project-thread-ahd3ia` and download the
   `.aab` from the build's artifacts.
8. **Create the app** in Play Console: name SledWerx, App, Free.
9. **Internal testing.** Add an email list with your tester's Google
   account, create a release, upload the `.aab`, accept Play App Signing,
   answer only the details Play Console requires, and roll out.
10. **Invite the tester.** Send the opt-in link. They accept it and install
    SledWerx from Google Play.

## Test script (Android tester)

Use the dedicated test account, never the owner's own.

1. The app opens with the SledWerx launch screen, then the sign-in page.
2. Sign in. Swipe the app away and reopen: still signed in.
3. Restart the phone and reopen: still signed in. Reopen after a few days:
   still signed in.
4. Snowmobiles, maintenance, mileage, issues, parts, suspension and trip
   checklists open and save normally.
5. Photos: choose a photo from the gallery for a snowmobile, an issue, a
   part and a suspension setup. Note whether taking a new photo is offered.
6. Parts CSV import: pick a file.
7. The Back button goes back a page; on the first page it closes the app.
8. Outside links open in the browser; switching back returns to SledWerx.
9. Nothing hidden behind the status bar, camera cutout, navigation bar or
   keyboard; rotation works.
10. Garage Mode on a tablet, if available: works by touch and is readable
    from a distance.
11. Airplane mode, then open the app: the No internet connection screen.
    Turn it off: it reconnects with Try again.
12. Overall: note anything that feels like a website rather than an app.

Report problems with a screenshot, the device model and Android version.

## Known limitations

- `server.url` is unsupported by Capacitor for production (approved for
  the proof of concept only).
- Internet connection required (approved); no offline mode.
- The website's photo inputs do not ask for the camera directly, so Android
  shows its photo and file picker; taking a new photo may need the camera
  app first. To be confirmed in testing.
- Email verification and password reset links open the browser, not the
  app. Six-digit codes are a separate assignment.
- Not compiled in this workspace (the Android SDK download host is not in
  its network allowlist); the first compile happens in Codemagic.
- Not included: payments, subscriptions, push notifications, offline use,
  account deletion, invitation-only registration, closed, open or
  production testing.

## Rollback

Nothing in production depends on the app. Closing the pull request removes
the Android project; the iOS branch and the website are unaffected. Pausing
the internal test in Play Console stops installs. No database or Supabase
change was made.

## Findings

To be completed after testing.
