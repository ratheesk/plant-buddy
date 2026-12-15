// EMQX Cloud Serverless deployment (secure WebSockets, port 8084)
export const MQTT_URL = "wss://qc1ec631.ala.asia-southeast1.emqxsl.com:8084/mqtt";
export const MQTT_USER = "plantbuddy-app";

// Guest pass (exhibitions): a QR code opens the app on one plant for a few minutes, with no setup.
// The guest login can only watch that one plant (EMQX access rules, see docs/cloud-setup.md).
export const GUEST_USER = "plantbuddy-guest";
export const GUEST_MINUTES = 3;

// The app password is never built into the site (it is public). Each phone asks
// for it once in Settings and keeps it in localStorage.

// Same order as PALETTE in firmware/plant_buddy/plant_buddy.ino
export const COLOR_NAMES = [
  "Red", "Orange", "Yellow", "Green", "Mint", "Sky blue", "Blue", "Purple", "Pink", "White",
];
