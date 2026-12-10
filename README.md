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

## Publish an Android APK from the website

The website only shows its **Download Android APK** link after a real APK URL is configured. To create a properly signed, installable APK:

1. From `mobile/`, log in to Expo and initialize EAS once: `npx eas-cli@latest login` then `npx eas-cli@latest init`.
2. Set `EXPO_PUBLIC_API_BASE_URL` to the public HTTPS origin serving the LUNA website/API.
3. Run `npx eas-cli@latest build --platform android --profile production`. EAS will prompt to create or use a signing keystore; keep it managed by EAS and never commit or share the keystore/passwords.
4. Download the generated APK and place it at `public/downloads/luna.apk` before deploying the website.
5. Set `NEXT_PUBLIC_ANDROID_APK_URL=/downloads/luna.apk` in the website's production environment and redeploy. The site will then show the Android download link.

Android may ask the user to allow APK installation from their browser. Only download media you have permission to save. Keep any Instagram session credentials on the website server; never put them in the mobile app.
