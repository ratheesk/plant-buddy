import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

// Served from https://ratheesk.github.io/plant-buddy/ (GitHub Pages project site)
export default defineConfig({
  base: "/plant-buddy/",
  plugins: [
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["icons/apple-touch-icon.png", "icons/favicon.svg"],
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
          { src: "icons/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "icons/icon-512.png", sizes: "512x512", type: "image/png" },
          { src: "icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      workbox: {
        globPatterns: ["**/*.{js,css,html,png,svg}"],
        navigateFallback: "index.html",
      },
    }),
  ],
});
