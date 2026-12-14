# Security Policy

Plant Buddy plants install firmware updates by themselves, so security reports matter.

## Supported versions

| Version | Supported |
|---|---|
| Latest release | ✅ |
| Older releases | ❌ (update the plant; it updates itself from 1.4.1 on) |

## Reporting a vulnerability

Please **don't open a public issue.** Use GitHub's private reporting instead:
[Report a vulnerability](https://github.com/ratheesk/plant-buddy/security/advisories/new).

Include what you found, how to reproduce it, and what an attacker could do with it. You'll get a reply
within a week. Once a fix is released you'll be credited in the advisory, unless you prefer not to be.

## Scope and known limits

In scope: the firmware, the update mechanism and its workflow, the web app, and the setup portal.
Already documented trade-offs (see [architecture.md](docs/architecture.md#security-model)):

- Firmware images are **not signed**. Plants download only over HTTPS from the project's GitHub Pages
  URL, so the GitHub account and its workflow are the trust anchor.
- All plants share one broker login; topics are separated by each plant's pairing key.
- Bluetooth is read-only and unauthenticated (it only exposes the lamp state).
