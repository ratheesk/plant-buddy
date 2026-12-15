import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

// Build id baked into the bundle and shown in Settings: the short git SHA in CI,
// otherwise a UTC timestamp, so every build can be told apart on a phone screen.
const BUILD_ID =
  process.env.VITE_BUILD_ID?.trim().slice(0, 7) || new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");

// Served from https://ratheesk.github.io/plant-buddy/ (GitHub Pages project site)
export default defineConfig({
  base: "/plant-buddy/",
  define: {
    "import.meta.env.VITE_BUILD_ID": JSON.stringify(BUILD_ID),
  },
  plugins: [
    VitePWA({
      // Update pattern from Viyanix: a new version waits until the person taps
      // "Update" (src/updates.ts registers the worker itself, hence injectRegister: null).
      registerType: "prompt",
      injectRegister: null,
      includeAssets: ["icons/buddy-apple-touch-icon.png", "icons/favicon.png"],
      manifest: {
        name: "Plant Buddy",
        short_name: "Plant Buddy",
        description: "See your Plant Buddy's light colour live.",
        start_url: "./",
        scope: "./",
        display: "standalone",
        background_color: "#0f1a12",
        theme_color: "#0f1a12",
        icons: [
          { src: "icons/buddy-icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "icons/buddy-icon-512.png", sizes: "512x512", type: "image/png" },
          { src: "icons/buddy-icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      workbox: {
        // html is NOT precached: it is the one file whose content changes without its
        // name changing. Fingerprinted js/css/images are safe to precache.
        // Buddy's voice clips are precached too, so the voice works offline.
        globPatterns: ["**/*.{js,css,png,svg}", "voice/*.{mp3,json}"],
        // Without this the plugin adds its own precache-backed navigation route,
        // which would win over the NetworkFirst rule below and serve old builds.
        navigateFallback: null,
        cleanupOutdatedCaches: true,
        // Opening the app always asks the server first (fresh build); the cached
        // page is only used when offline or the network takes longer than 3 s.
        runtimeCaching: [
          {
            urlPattern: ({ request }) => request.mode === "navigate",
            handler: "NetworkFirst",
            options: { cacheName: "navigations", networkTimeoutSeconds: 3 },
          },
        ],
      },
    }),
  ],
});
