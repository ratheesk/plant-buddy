# App

The Plant Buddy app in [`app/`](../app/) is a **Progressive Web App**: a static website that phones can install
like an app. It is plain TypeScript built with Vite, with no UI framework. It is hosted free on GitHub Pages.

## Source layout

| File | What |
|---|---|
| `src/main.ts` | Screens (plant list, buddy screen, add plant, settings), routing, MQTT connection, message validation |
| `src/buddy.ts` | The animated buddy: canvas drawing, outfits, hairstyles, glow, sleep/hop/cuddle animations |
| `src/reactions.ts` | Touch reactions and the speech-bubble phrases (shuffled, no repeats until all are used) |
| `src/voice.ts` | Buddy's voice: babble synthesised with Web Audio, one vowel-coloured blip per syllable; no audio files |
| `src/ble.ts` | Web Bluetooth connection to a nearby plant |
| `src/updates.ts` | Service worker registration and the "New version available" bar |
| `src/updateNotice.ts` | Timing rules for update checks and reminders |
| `src/config.ts` | Broker URL, app username, colour names |
| `src/style.css` | All styles |
| `public/icons/` | App icons |
| `vite.config.ts` | Build config, PWA manifest, service-worker caching |

## Run it locally

Requires **Node.js 20+** (CI uses 24).

```sh
cd app
npm ci
npm run dev          # http://localhost:5173/plant-buddy/
```

`npm run dev` listens on your network too, so you can open it from a phone on the same Wi-Fi
(Web Bluetooth needs HTTPS or localhost, so test Bluetooth on the computer).

```sh
npm run build        # type-check + production build into app/dist/
npm run preview      # serve the build at http://localhost:4173/plant-buddy/ (with the service worker)
```

## Configuration

`src/config.ts`:

```ts
export const MQTT_URL = "wss://<your-address>.emqxsl.com:8084/mqtt";
export const MQTT_USER = "plantbuddy-app";
export const COLOR_NAMES = ["Red", "Orange", …];   // same order as PALETTE in the firmware
```

The **app password is never in the code**: the site is public, so each phone enters it in Settings and keeps it in
`localStorage`. See [cloud-setup.md](cloud-setup.md).

The site is served under `/plant-buddy/` (the GitHub Pages repo path). If you host it elsewhere, change `base` in
`vite.config.ts` and `APP_URL` in the firmware (used for the pairing link).

## Deploy

[`.github/workflows/pages.yml`](../.github/workflows/pages.yml) builds and publishes the app on every push to
`main` that touches `app/`. It can also be run by hand from the **Actions** tab.

To set it up in a fork: **Settings → Pages → Source: GitHub Actions**. No secrets are needed.

The commit's short SHA becomes the **build ID** shown in Settings, so you can tell which version a phone runs.

## How updates work

The app is designed so a phone never runs a half-updated version and never reloads under the user's fingers:

- `index.html` is **not** precached. Opening the app always fetches the current page from the network (3 s timeout,
  falling back to the cache offline), so a fresh open gets the newest build.
- Scripts, styles and icons are precached by the service worker for offline use.
- A newly deployed version **waits**. The app shows **"✨ New version available"** with **Update** and ✕.
  ✕ hides it for 30 minutes.
- Checks run when the app comes back to the foreground (at most every 10 minutes), every hour while open, and from
  **Settings → Check for updates**.
- **Update** tells the waiting service worker to take over and reloads once it has.

## Data kept on the phone

All in `localStorage`, nothing on a server:

| Key | Content |
|---|---|
| `pb_plants` | The plants you added: device ID + pairing key |
| `pb_mqtt_pass` | The app password |
| `pb_look_<ID>` | Wardrobe choice per plant (outfit, hairstyle, glow) |
| `pb-voice` | Buddy's voice on or off |

Removing a plant or clearing the site's data removes them.

## Adding an outfit or hairstyle

In `src/buddy.ts`, add an entry to `OUTFITS` or `HAIR_STYLES` and a drawing branch in `costume()` or
`drawHair()`. Everything is drawn on a 600 × 600 design grid with the buddy's feet near the bottom centre.
Outfit colours come from the `cloth(lightness)` helper, so new outfits follow the lamp colour automatically.
The Wardrobe sheet picks up new entries and renders previews by itself.
