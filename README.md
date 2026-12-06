# Soft Store (website + API in one)

One Node service: Express serves the React site **and** the API
(`/api/app-config`, `/api/files`, `/api/store`, `/api/admin`), with files stored
in Telegram and metadata in Postgres.

```
backend/    Express API  (see backend/README.md for every endpoint)
frontend/   React + Vite site (built into frontend/dist, served by the backend)
```

## Host it (any Node host, e.g. Render / Railway / a VPS)
- **Build command:** `npm run build`
- **Start command:** `npm start`
- **Env vars:** see `.env.example` (`DATABASE_URL`, `ADMIN_KEY`, `VITE_ADMIN_KEY`,
  `TELEGRAM_BOT_TOKENS`, `TELEGRAM_CHAT_IDS`, `PUBLIC_URL`)

`render.yaml` is included, so on Render you can use **New → Blueprint**.
`VITE_*` variables are read at *build* time — change one, then redeploy.

## Run locally
```bash
npm run install:all
# terminal 1 (API on :3000)
DATABASE_URL=postgres://... ADMIN_KEY=secret TELEGRAM_BOT_TOKENS=... TELEGRAM_CHAT_IDS=... npm run dev:api
# terminal 2 (site on :5173, proxies /api to :3000)
npm run dev:web
```
Or production-style on one port: `npm run build && npm start` → http://localhost:3000

## Appearance and developer settings update

- Soft Store keeps its black/white dark appearance as the default.
- Settings > Appearance & personalization supports light/dark mode and a user-selected accent colour, persisted in local storage.
- Settings > Developer account adds a basic publisher profile screen and lists the required APK and cover-image submission rules.

## Phone install, updates & PWA (frontend 1.1.0)

- Soft Store is now an installable PWA (`public/manifest.webmanifest` + `public/sw.js`):
  "Install app" on a phone puts it on the home screen, fullscreen, working offline.
  The service worker is network-first for pages/API and cache-first only for hashed
  assets; APK downloads are never intercepted. A waiting update surfaces in
  Settings > About as "Reload to update".
- Settings gained Play-style sections (same cards/toggles/layout as before):
  **Downloads & updates** (auto-check toggle, Wi-Fi-only pause, manual check against
  `GET /api/store/updates`, per-app Update buttons, phone install steps),
  **Storage** (real browser-storage usage + clear website cache), **About**
  (version, server status via `/health`, update reload), and a working **Privacy**
  section. Push toggle now actually asks the browser for notification permission.
- App pages track which version this browser downloaded; the button reads
  Install / Update / Installed accordingly, and tapping it on a phone shows the
  Android steps (open the APK, allow installs from the browser once, tap Install).
  Android never allows silent installs, so the confirming tap stays with the user.
- Bug fix: `ScrollToTop` returned `window.scrollTo()`'s result (a Promise in
  current Chrome) from its effect, which crashed the whole app on navigation.

## Standalone storage server (`storage-server/`)

File storage can run as its own service. It holds bot tokens + channel IDs
in its own Postgres DB, manageable live at its `/admin` page (add/remove
bots and channels with no redeploy). Point this backend at it with
`STORAGE_SERVICE_URL` + `STORAGE_SERVICE_KEY`; uploads, downloads (Range
included) and deletes then flow main backend → storage server → Telegram.
See `storage-server/README.md`. `render.yaml` now defines both services.

**Publishing backend requirement:** the current API exposes app uploads only behind the global `ADMIN_KEY` and does not have per-user developer authentication/ownership. The developer profile in this update is therefore a local UI profile only; it does not grant publishing permission and does not upload APKs. Before enabling real uploads, add server-side developer registration/login, authenticated developer sessions, per-developer app ownership, and server-side validation for a JPEG cover image that is exactly 1028 × 720 pixels. Do not expose `ADMIN_KEY` in frontend code.

## Android APK (built by GitHub Actions)

The `android/` Capacitor project lives in this repo. **Every push to `main`
rebuilds the APK automatically** (`.github/workflows/build-apk.yml`):
Actions tab → latest run → download the `SoftStore-APK` artifact.

To point the APK at your live backend, set a repository variable
(Settings → Secrets and variables → Actions → Variables):

```
API_URL=https://soft-store.onrender.com
```

then push (or run the workflow manually) — the downloaded APK will talk to
that backend. Local build: `npx cap sync android && cd android && ./gradlew assembleDebug`.
