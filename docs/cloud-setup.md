# Cloud setup (EMQX Cloud Serverless)

The plant and the app never talk to each other directly over the internet. Both connect to an
**MQTT broker**, a small message server: the plant publishes its colour and touches, and the app
subscribes to them. Plant Buddy uses **EMQX Cloud Serverless**, which has a free monthly quota that a
few lamps never come close to.

If you are only *using* a Plant Buddy someone else set up, skip this page: you just need the
**app password** from them (see the [user guide](user-guide.md#connect-to-the-cloud-once-per-phone)).

## What you will end up with

| Item | Example | Goes into |
|---|---|---|
| Broker address | `xxxxxxxx.ala.asia-southeast1.emqxsl.com` | `secrets.h` (plant) and `app/src/config.ts` (app) |
| Device login | user `plantbuddy-device` + password | `secrets.h` only |
| App login | user `plantbuddy-app` + password | Typed into each phone's Settings; never stored in the repo |
| One access rule | `plantbuddy-app` may **not publish** | EMQX console |

## Free quota

At the time of writing, a Serverless deployment includes every month: **1 million session minutes**,
**1 GB of traffic** and **1 million rule actions**, with up to 1,000 sessions at once. One plant that is awake
for a few hours a day plus a couple of phones uses a tiny part of that. Setting the **spend limit to $0**
means you can never be charged: if a quota ran out, the deployment would pause instead.

## Step 1: Create an account

1. Go to **https://www.emqx.com/en/cloud** and sign up for EMQX Cloud.
2. Sign up and verify your email. No credit card is needed for Serverless with a $0 spend limit.
3. You land in the **EMQX Cloud Console**. Optionally create a project (e.g. "Plant Buddy") to keep things tidy.

## Step 2: Create a Serverless deployment

1. Click **New Deployment**.
2. Choose **Serverless**. (Not *Dedicated* / *Dedicated Flex*: those are paid plans and the form often defaults to them.)
3. Pick the **region closest to you** (for example *Asia Pacific – Singapore* on GCP or AWS). Lower distance means a snappier app.
4. Set **Spend Limit** to **$0**.
5. Give it a name if you like and click **Deploy**. It is ready in a minute or two (status **Running**).

## Step 3: Note the connection details

Open the deployment's **Overview** page. Under **MQTT Connection Information** you'll see:

| Field | Used for |
|---|---|
| **Address** | The broker host name, for both the plant and the app |
| **MQTT over TLS/SSL Port**: `8883` | The plant (`MQTT_PORT` in `secrets.h`) |
| **WebSocket over TLS/SSL Port**: `8084` | The app (`MQTT_URL` in `config.ts`, path `/mqtt`) |

Serverless deployments only accept encrypted (TLS) connections, which is what both sides use. The certificate
is signed by a public authority, so nothing has to be downloaded: the firmware uses the ESP32's built-in
certificate bundle and browsers trust it already.

## Step 4: Create the two logins

Left menu → **Access Control** → **Authentication** → **+ Add**. Create two users:

| Username | Password | Used by |
|---|---|---|
| `plantbuddy-device` | a long random password | Every plant (baked into the firmware) |
| `plantbuddy-app` | a different long random password | Every phone (typed into the app) |

Use a password manager to generate them (20+ characters). Keep both somewhere safe; EMQX won't show them again.

Why two logins: the app password has to be given to every person who uses the app, so it gets a
**read-only** role in the next step. The device password stays inside the firmware.

## Step 5: Make the app login read-only

Left menu → **Access Control** → **Authorization** → open the **Username** tab → **+ Add**:

| Field | Value |
|---|---|
| Username | `plantbuddy-app` |
| Topic | `plantbuddy/#` |
| Action | **Publish** |
| Permission | **Deny** |

Save it, and check it appears in the **Username** list (not under *Client ID*: client IDs are random
for the app, so a rule there would never match).

This stops anyone with the app password from faking a plant's colour or status. Everything else stays
allowed by default, so the app can still subscribe and the plant can still publish.

## Step 6: Point the plant and the app at your broker

**Plant**: in `firmware/plant_buddy/secrets.h` (copied from `secrets.example.h`; it is git-ignored):

```c
#define MQTT_HOST "your-address.emqxsl.com"
#define MQTT_PORT 8883
#define MQTT_USER "plantbuddy-device"
#define MQTT_PASS "the device password"
```

Then flash it ([firmware.md](firmware.md)).

**App**: in `app/src/config.ts`:

```ts
export const MQTT_URL = "wss://your-address.emqxsl.com:8084/mqtt";
export const MQTT_USER = "plantbuddy-app";
```

Then build and deploy it ([app.md](app.md)). The app password is **not** put in the code; each phone enters it
once in **Settings**.

> The repository's `config.ts` points at the maintainer's own deployment. If you build your own Plant Buddy,
> change it to yours, and change `APP_URL` in the firmware if you host the app somewhere else.

## Step 7: Test it

1. Switch the plant on and let it join Wi-Fi. In the console, **Overview → Sessions** goes to 1
   (the plant connects with client ID `PB-XXXXXX`).
2. Watch the messages from your computer (reads the login from `secrets.h`, never prints it):

   ```sh
   pip install paho-mqtt
   python firmware/tools/mqtt_watch.py
   ```

   Touch the plant: you should see a `touch` message and an updated `state`.
3. Open the app, enter the app password in **Settings**, add the plant: its colour shows live.

## Security notes

- Each plant's topics include its **pairing key** (`plantbuddy/PB-XXXXXX-<key>/…`), so the app only follows plants you added.
- The app login can **subscribe to all** `plantbuddy/#` topics. Anyone who has the app password could, with an
  MQTT tool, see every plant on your broker. Only share it with people you'd let see your plants. Changing it
  (Authentication → edit user) locks everyone out until they enter the new one.
- The device password is in every plant's firmware. Treat a lost plant like a lost key: change the device
  password and re-flash the others.
- Plants can't be controlled from the cloud; they only report. The worst a leaked app password allows is reading.
- See [architecture.md](architecture.md#security-model) for the full picture.

## Optional: a guest QR code for exhibitions

A guest QR lets visitors scan and play with one plant for **3 minutes**, with no password and no setup.
After that the app shows "Scan again". Guests use their own login, and that login can **only watch that one plant**.
If the cloud is unavailable (for example the free quota ran out), guests see no error, just the
usual screen with a **Connect via Bluetooth** button. Bluetooth works in Chrome on Android and on computers, not on iPhone.

1. **Access Control → Authentication → + Add**: username `plantbuddy-guest`, with its own random password.
2. **Access Control → Authorization → Username → + Add**: add two rules for `plantbuddy-guest`, in this order:

   | Topic | Action | Permission |
   |---|---|---|
   | `plantbuddy/PB-XXXXXX-<pairing key>/#` | Subscribe | **Allow** |
   | `#` | All | **Deny** |

3. Generate the QR on the box sticker (`print/box/stickers.mjs`) from a git-ignored `guest.local.json`
   (`{"id", "key", "pass"}`).

The QR contains the plant's pairing key and the guest password, so treat it as public while it's on display.
That's safe because the guest login can't publish. After the event, **delete the `plantbuddy-guest` user**:
every printed QR then stops working, and Bluetooth still works.
