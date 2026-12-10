# LUNA

LUNA is a TikTok and Instagram media saver with a Next.js website and an Android companion app. The website provides the existing API routes; the Expo app uses those same routes and adds a touch-first mobile interface.

## Website

```sh
npm install
npm run dev
```

## Android app

See [`mobile/README.md`](mobile/README.md). For local development:

```sh
cd mobile
npm install
cp .env.example .env
# Set EXPO_PUBLIC_API_BASE_URL to the website/API origin.
npm run start
```

## Build and publish a signed Android APK

The repository includes a GitHub Actions workflow at [`.github/workflows/android-release-apk.yml`](.github/workflows/android-release-apk.yml). It builds a release APK signed with your own stable keystore, verifies the APK signature, and uploads `luna.apk` as a workflow artifact. It does not upload the keystore or commit the APK to Git.

Before running it, set up these GitHub **Actions secrets** in the repository settings: `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, and `ANDROID_KEY_PASSWORD`. Also create the repository **Actions variable** `EXPO_PUBLIC_API_BASE_URL` with the HTTPS origin that serves this site's API (origin only, no path). See [`mobile/README.md`](mobile/README.md) for keystore creation, base64 encoding, and exact run instructions. Never send or commit the keystore or its passwords.

After a successful workflow run, download its `luna-android-apk-*` artifact. To serve it on the same website, make the artifact's `luna.apk` available as `public/downloads/luna.apk` in the website deployment, then set `NEXT_PUBLIC_ANDROID_APK_URL=/downloads/luna.apk` in the website build environment and redeploy. The `NEXT_PUBLIC_` setting is read at build time. The website hides its Android download link until that URL is configured. The APK is intentionally not committed to the repository; the exact deployment step depends on the website host.

Android may ask users to allow APK installation from their browser. Only download media you have permission to save. Keep any Instagram session credentials on the website server; never put them in the mobile app.
