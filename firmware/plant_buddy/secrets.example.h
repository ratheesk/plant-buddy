// Copy this file to secrets.h and fill in the password.
// secrets.h is in .gitignore, so it never goes to GitHub.
// A USB flash with the password saves it on the plant; over-the-air updates are
// built from this file as-is (no password) and use the saved one.
// Keep MQTT_PASS empty here: the update workflow refuses to build otherwise.
#pragma once

// EMQX Cloud Serverless deployment (console: Deployment -> Overview)
#define MQTT_HOST "qc1ec631.ala.asia-southeast1.emqxsl.com"
#define MQTT_PORT 8883                       // MQTT over TLS

// Device login (EMQX console: Access Control -> Authentication)
#define MQTT_USER "plantbuddy-device"
#define MQTT_PASS ""                         // <- paste the device password here
