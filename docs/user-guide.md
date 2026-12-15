# User guide

## Controls on the plant

Everything is done by touching the plant (or the soil the touch wire goes into).

| Touch | What happens |
|---|---|
| Touch (quick tap) | Next colour, and it stays on it: red → orange → yellow → green → mint → sky blue → blue → purple → pink → white |
| Hold it (a cuddle) | Buddy giggles in the app (again every few seconds while you hold). The colour stays the same, and it never switches off while held |
| No touch for 2 minutes | Fades out and sleeps (counted from when you let go) |
| Touch while asleep | Wakes up on the last colour |
| 5 quick taps (within 3 s) | Opens Wi-Fi setup (the light breathes blue) |
| Battery low (below 3.3 V) | Blinks red 3 times and sleeps. Charge it. |

There is no "off" touch: it goes to sleep by itself, and the **POWER** switch on the side turns it fully off.
Every time it is switched on, it starts on red.

> Don't touch the plant while switching on: the touch sensor calibrates itself in that moment.

## Charging

Plug a USB-C cable into the **CHARGE** port. The charger light is red while charging and
turns blue/green when full (about 2.5 hours from empty). The lamp keeps working while charging.

## First-time Wi-Fi setup

1. Switch the plant on. With no Wi-Fi saved yet it goes straight into setup: **the light breathes blue**.
2. On your phone, join the Wi-Fi network **`PlantBuddy-XXXXXX`**. The setup page should open by itself.
   If it doesn't, open a browser and go to **http://192.168.4.1**.
3. **Take a screenshot** of the *Device ID* (like `PB-E50284`) and *Pairing key* shown at the top.
   You need both to add the plant in the app.
4. Pick your home network (2.4 GHz only), type its password, give the plant a name, and tap **Save & connect**.
5. Watch the light: **green flashes** = connected and saved. **Red flashes** = it couldn't connect; the page lets you try again.
6. The page then shows an **Open in the Plant Buddy app** link. Open it once your phone is back on normal Wi-Fi or mobile data.

<p align="center">
  <img src="images/setup-page.jpg" width="260" alt="Setup page: device ID, pairing key, Wi-Fi network, password and plant name">
  &nbsp;
  <img src="images/setup-connected.jpg" width="260" alt="Setup page after connecting, with the Open in the Plant Buddy app button">
</p>

Your phone may warn "No internet connection" while it is on the plant's hotspot. That is expected: stay connected until setup finishes.

To change the Wi-Fi later, tap the plant **5 times quickly** to open setup again.
Hold the plant for 3 s to cancel setup; it also closes by itself after 5 minutes.
If the saved Wi-Fi can't be reached for 30 s after switching on, setup opens automatically.

## The app

Open **https://ratheesk.github.io/plant-buddy/** on your phone.

**Install it** so it opens full-screen like an app:
- Android (Chrome): menu ⋮ → **Install app** / **Add to Home screen**.
- iPhone (Safari): Share → **Add to Home Screen**.

### Connect to the cloud (once per phone)

Go to **Settings ⚙** and enter the **app password**. Whoever set up the cloud broker gives
you this (see [cloud-setup.md](cloud-setup.md)). It is saved only on that phone.

### Add your plant

For nearby use, tap **Connect via Bluetooth** and select your awake Buddy. No pairing key or cloud password is required.

For cloud access, open the **Open in the Plant Buddy app** link from the setup page, or tap **+ Add a plant via cloud** and type
the **Device ID** and **Pairing key** from your screenshot. Nothing is added until you tap **Add plant**.

The pairing key is what lets a phone see the plant, so only share it with people who should.

### Pair another phone with a QR code

On a paired phone, open your Buddy and choose **⋯ → Plant info → Show pairing QR**.
Scan the code with the other phone's camera, open the link and tap **Add plant**.
For cloud access, enter the app password separately in **Settings** on the new phone.
**Save pairing QR** lets you print the code. Keep it private because it contains the pairing key.

### The buddy screen

With one plant, the app opens straight onto its buddy.

- The buddy's **outfit is the lamp's colour**. Touch the real plant and the buddy hops and sparkles into the new colour.
- When the lamp sleeps, the buddy **curls up asleep**. Touch the plant to wake both.
- **Buddy reacts to the real plant only.** Each quick touch gets a little dance and a speech bubble, said out loud by Buddy; **holding the plant** makes him giggle. Tapping Buddy on the screen just shows a hint.
- Top: the plant's name, **Awake / Asleep / Offline**, and battery level.
- **⋯** opens the menu:
  - 👗 **Wardrobe**: outfit (Petal fairy, Starry night, Strawberry, Ribbon tutu), hairstyle (6 styles) and glow (Soft or Off). Saved per plant on this phone.
  - ℹ️ **Plant info**: status, battery, when it last reported, firmware version, and **Remove this plant**.
  - **Bluetooth**: connect directly when you're nearby (see below).
  - 🗣️ **Voice**: tap to switch between 🗣️ *talking* (Buddy says the words), 💬 *babble* (cute gibberish) and 🔇 *off*. Saved on this phone. Phones only allow sound after you have tapped the app once, and an iPhone on silent mode stays quiet.
  - ⚙️ **Settings**: cloud login, app version and update check.
- **‹** goes to the list of all your plants.

**Offline** means the plant hasn't been heard from: it is switched off, out of Wi-Fi range, or flat.

### Bluetooth (nearby, no internet)

On Android Chrome or a desktop Chrome/Edge, tap **Connect via Bluetooth** on the plant list
and pick `PlantBuddy-XXXXXX`. The plant has to be awake (touch it first). The app reconnects by
itself while the screen stays open. Bluetooth is read-only: it shows the colour, battery and touches.

For a saved Buddy, use **⋯ → Bluetooth** to reconnect. To add cloud access later, open
**⋯ → Plant info → Enable cloud access** and enter the pairing key. If your browser
doesn't offer Bluetooth, use the cloud option.

### Updates

**The plant updates itself.** Each time it goes to sleep on Wi-Fi it checks for new firmware and, if there
is one, downloads and installs it with the light off, so you never see it.
**Plant info** shows the firmware version. If an update ever fails, the plant goes back to the version it had.

**The app:** when a new version of the app is published, a **"✨ New version available"** bar appears.
Tap **Update** to switch, or ✕ to be reminded in 30 minutes. Settings → **Check for updates**
checks right away and shows the current build.

## Battery life

The light draws about 30–60 mA while on; asleep it draws a few mA (mostly the two small power
LEDs on the boards). Expect a few weeks per charge with everyday use. A 2300 mAh cell takes
about 2.5 hours to charge.

Problems? See [troubleshooting.md](troubleshooting.md).
