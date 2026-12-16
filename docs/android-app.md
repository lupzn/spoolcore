# Android app

A small app (about 60 KB, no libraries, no tracking) that shows your stock full screen and reads the NFC tag
of Bambu Lab spools.

## Install

1. Download `spoolcore.apk` from the [latest release](https://github.com/lupzn/spoolcore/releases/latest).
   Your own server also offers it at `http://<server>:3080/app/spoolcore.apk` if you put the file into `web/app/`.
2. Open the file on the phone and allow the installation. Android warns about apps from outside the Play Store;
   that is expected.
3. First start: type the address of your stock (for example `192.168.1.50:3080`).
   Or open `/#/chip` of your stock in the phone's browser and tap **Connect the app with this stock**.

## Reading NFC

Hold the spool against the back of the phone. Its NFC tag sits on the side of the spool, inside,
at the cardboard core. Three things can happen:

- **The Bambu tag is known:** the app shows the spool number, colour, colour code and what is left.
- **The filament is in stock, but without a Bambu tag:** the app lists the matching spools. One tap links the tag.
- **The spool is new:** one tap opens the form with the right filament already chosen.

## Phones

Bambu tags are MIFARE Classic. Phones whose NFC hardware does not support that type cannot read them, and the app
says so. Tested on a Samsung Galaxy S25 Ultra.

## Build it yourself

JDK 17 and the Android SDK (platform 34).

```bash
cd android
gradle testGithubDebugUnitTest assembleGithubRelease
```

There are two variants. `github` is the APK for the GitHub releases; its settings point to new releases.
`play` (`gradle bundlePlayRelease`) is the Play Store build, which never looks for updates itself.
The APK lands in `app/build/outputs/apk/github/release/`.

Without `keystore.properties` the APK is signed with the debug key. Copy `keystore.properties.example` to sign
it with your own key. For a personal build that already knows your server, put
`spoolcore.defaultServer=http://192.168.1.50:3080/` into `android/local.properties`.

## When a scan misbehaves

The app and the page inside it report every scan to your own server: `data/app-log.jsonl`. Nothing leaves your
network. The lines show whether the tag was found, read, handed to the page and answered.
