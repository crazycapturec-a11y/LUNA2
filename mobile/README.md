# LUNA Android app

This Expo project is the Android companion to the existing Next.js LUNA website. It keeps the same TikTok/Instagram link lookup and media-download flow while using a compact, touch-first app interface. The existing website and API routes remain in the repository.

## Run it for development

```sh
cd mobile
npm install
cp .env.example .env
```

Set `EXPO_PUBLIC_API_BASE_URL` in `.env` to the origin serving the existing LUNA website/API, for example `https://your-luna-domain.example`, then start Expo:

```sh
npm run start
```

Press `a` to open an Android emulator, or scan the QR code with Expo Go on an Android phone. You can also enter or change the API origin from **Settings** inside the app. Do not enter `localhost` on a physical phone: it would refer to the phone itself. For local development, use the computer's LAN address on the same Wi-Fi network, or an Android emulator's host bridge (`10.0.2.2`). Android may block plain HTTP in standalone builds, so use an HTTPS website origin for release builds.

The app calls the existing endpoints:

- `GET /api/tiktok/info?url=...`
- `POST /api/download`
- `GET /api/proxy?...` for media files

Downloads are staged in app cache, then opened in Android's share sheet so the user can choose a save destination. Instagram session credentials, if used by the website, stay server-side and are never placed in the mobile app.

## Build a properly signed APK

The project includes an EAS profile that produces an installable Android APK (`mobile/eas.json`). From this directory, log in to Expo, link the project once, and build:

```sh
npx eas-cli@latest login
npx eas-cli@latest init
npx eas-cli@latest build --platform android --profile production
```

Set `EXPO_PUBLIC_API_BASE_URL` to the public HTTPS website/API origin before building. EAS can create and securely manage the Android signing keystore; keep the keystore in EAS credentials and do not commit it or send its password in chat. The APK can then be downloaded from the completed EAS build.

## Make the APK downloadable from the website

After the EAS build finishes, place its APK at `../public/downloads/luna.apk`, set `NEXT_PUBLIC_ANDROID_APK_URL=/downloads/luna.apk` in the website's production environment, and redeploy the Next.js website. The website's Android download button stays hidden until this URL is configured. Android may ask users to allow installation from their browser before installing a downloaded APK.
