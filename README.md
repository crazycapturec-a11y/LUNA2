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

The repository includes a GitHub Actions workflow at [`.github/workflows/android-release-apk.yml`](.github/workflows/android-release-apk.yml). Run it from the `main` branch to build a release APK signed with your own stable keystore, verify its signature, upload a `luna-android-apk-*` artifact, and deploy the APK plus website to Vercel production at `/downloads/luna.apk`. The workflow sets `NEXT_PUBLIC_ANDROID_APK_URL=/downloads/luna.apk` for the production build. It does not upload the keystore or commit the APK to Git.

Before running it, add GitHub **Actions secrets** `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`, `VERCEL_TOKEN`, `VERCEL_ORG_ID`, and `VERCEL_PROJECT_ID`. Also create the repository **Actions variable** `EXPO_PUBLIC_API_BASE_URL` with the HTTPS origin that serves this site's API (origin only, no path). See [`mobile/README.md`](mobile/README.md) for keystore setup, Vercel project linking, and exact run instructions. Never send or commit the keystore, passwords, or Vercel token. A Git-only Vercel deployment will not contain this CI-generated APK; use this workflow for production deployments or run it after any separate Git-triggered deployment.

Android may ask users to allow APK installation from their browser. Only download media you have permission to save. Keep any Instagram session credentials on the website server; never put them in the mobile app.
