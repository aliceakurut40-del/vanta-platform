# BOAZ Android

The native Android foundation for BOAZ. This project is intentionally isolated under `boaz-android/` so it does not change the VANTA website at the repository root.

## Current milestone

- Native Kotlin + Jetpack Compose application shell.
- Original black-and-gold BOAZ home screen.
- User-controlled persistent, low-priority notification with a custom monochrome face icon.
- Android 13+ notification permission request.
- Tap the notification to reopen BOAZ.

## Important platform behavior

Android places notification icons in the status bar according to its own layout. Apps cannot force an icon to appear beside the battery or choose its exact position. The icon may be hidden when notifications are disabled or restricted by the device.

This notification is a presence indicator only. It does not listen for a wake word, run an always-on microphone, provide an AI model, or claim background intelligence.

## Build

Open this folder as an Android project in Android Studio, or run:

```bash
gradle :app:assembleDebug
```

The debug APK is created at `app/build/outputs/apk/debug/app-debug.apk`.
