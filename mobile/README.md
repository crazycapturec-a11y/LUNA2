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

## Build a properly signed APK with GitHub Actions

The repository workflow [`.github/workflows/android-release-apk.yml`](../.github/workflows/android-release-apk.yml) builds an installable release APK and verifies its signature. It uses the same stable Android signing key on every run; a missing signing configuration makes the release build fail rather than fall back to Android's debug key.

### 1. Create and back up the signing key

On a trusted computer with Java `keytool`, create the keystore locally. `keytool` prompts for passwords; do not put passwords in the command line:

```sh
keytool -genkeypair -v -keystore luna-release.jks -alias luna-release -keyalg RSA -keysize 2048 -validity 10000
```

Keep the keystore and passwords private and make a secure offline backup. Losing this key means Android will not accept future APKs as updates to an installation signed with it. Do not add the file to Git or share it in chat.

Encode the keystore as one base64 string (do not include the keystore password in this output):

```sh
# Linux
base64 -w 0 luna-release.jks

# macOS
base64 < luna-release.jks | tr -d '\n'

# Windows PowerShell
[Convert]::ToBase64String([IO.File]::ReadAllBytes('luna-release.jks'))
```

### 2. Add GitHub Actions settings

In the GitHub repository, open **Settings → Secrets and variables → Actions** and add these repository secrets:

- `ANDROID_KEYSTORE_BASE64` — the base64 output above.
- `ANDROID_KEYSTORE_PASSWORD` — the keystore password.
- `ANDROID_KEY_ALIAS` — the alias used when creating the key (the command above uses `luna-release`).
- `ANDROID_KEY_PASSWORD` — the key password (it may be the same as the keystore password).
- `VERCEL_TOKEN` — a Vercel access token with permission to deploy this project.
- `VERCEL_ORG_ID` and `VERCEL_PROJECT_ID` — the IDs for the Vercel team/account and the LUNA website project. To obtain them, run `npx vercel@latest link` at the repository root and copy the `orgId` and `projectId` values from the generated `.vercel/project.json`; do not commit that file.

Add the repository **variable** `EXPO_PUBLIC_API_BASE_URL` with the public HTTPS origin serving the LUNA website/API, for example `https://your-domain.example` (origin only, no path). This public value is embedded in the APK; it is not a secret.

### 3. Run the release build and Vercel deployment

After these settings are in place and the workflow is on `main`, open **Actions → Android release APK → Run workflow** and select `main`. The workflow installs dependencies, generates the Android project, signs the APK using the configured key, verifies its signature, and uploads a `luna-android-apk-*` artifact containing `luna.apk` and its SHA-256 checksum. The artifact is retained for 30 days. A separate job then downloads that artifact, places the APK at `public/downloads/luna.apk`, builds the Next.js production site with `NEXT_PUBLIC_ANDROID_APK_URL=/downloads/luna.apk`, and deploys the prebuilt site to the linked Vercel production project. Make sure the Vercel project has its production environment variables configured; `vercel pull` uses them for the build. The signing key is only decoded into the temporary Actions runner directory and is not uploaded.

Increase `android.versionCode` in `app.json` before each subsequent public update so Android can install it over the previous version. Keep the same keystore for every update. The APK is deployed to the website but is not committed to Git. If the Vercel project also auto-deploys directly from Git, that deployment will not include the CI-generated APK; run this workflow after any separate Git-triggered production deploy, or configure Vercel so this workflow is the final production deployment.

Android may ask users to allow installation from their browser before they can install the downloaded APK.
