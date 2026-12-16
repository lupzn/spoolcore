# Contributing

Thanks for looking into this. A few things that keep the project easy to run and easy to read.

## Ground rules

- **No dependencies, no build step.** The server is plain Node 22, the web app is plain ES modules and one CSS file.
  If a change needs a package, open an issue first.
- **The Android app stays small**: Java, no libraries, one activity.
- **Your stock is real data.** Never test against an instance someone relies on. Start a second one on other ports.
- User-facing text exists in German and English. Change both.

## Running it

```bash
docker compose up -d spoolman          # Spoolman on its own
SPOOLMAN_URL=http://localhost:7912 node server/server.js   # needs the Spoolman port published
npm test
```

Android: open `android/` in Android Studio, or run `gradle testGithubDebugUnitTest assembleGithubRelease` with JDK 17.

## Pull requests

Small and focused. Say what you tested and on what (browser, phone model, printer). For anything that touches
the chip reader, name the phone: NFC behaves differently from device to device.
