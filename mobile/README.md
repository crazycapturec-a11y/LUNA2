# LUNA Android app

This Expo project is the Android companion to the existing Next.js LUNA website. It keeps the same TikTok/Instagram link lookup and media-download flow while using a compact, touch-first app interface. The existing Next.js website and its API routes remain in the repository.

## Run it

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

Downloads are staged in the app cache, then opened in Android's share sheet so the user can choose a save destination. The backend URL is configuration, not a secret. Instagram session credentials, if used by the website, stay server-side and are never placed in the mobile app.

## Android build

For a local native build, install Android Studio/Android SDK, then use `npx expo run:android`. For a cloud Android build, configure an Expo/EAS project and use its Android build workflow. Set the production API origin before building the APK/AAB.
