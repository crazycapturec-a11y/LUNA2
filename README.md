# LUNA

LUNA is a TikTok and Instagram media saver with a Next.js website and an Android companion app. The website provides the existing API routes; the Expo app uses those same routes and adds a touch-first mobile interface.

## Website

```sh
npm install
npm run dev
```

## Android app

See [`mobile/README.md`](mobile/README.md). In short:

```sh
cd mobile
npm install
cp .env.example .env
# Set EXPO_PUBLIC_API_BASE_URL to the website/API origin.
npm run start
```

Only save media you have permission to download. Keep any Instagram session credentials on the website server; never put them in the mobile app.
