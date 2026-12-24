# Vigfin on iPhone and iPad

A native app with what a web page can't do on an iPhone: downloads, Picture in Picture, lock screen controls and proper AirPlay. It needs iOS or iPadOS 17 or newer, and works with a free Apple account.

There are two ways to install it. Both come with Apple's rules for free accounts: the app stops opening 7 days after it was installed until it is installed again (sign-in and downloads stay), and an iPhone can hold 3 apps installed this way. Apple's paid account ($99 a year) makes that a year.

## With Sideloadly (no Xcode, renews by itself)

1. On the Mac, install [Sideloadly](https://sideloadly.io) and download [vigfin-ios.ipa](https://github.com/Viggy1123/vigfin/releases/download/ios-app/vigfin-ios.ipa).
2. Connect the iPhone with a cable, and tap Trust on it.
3. Drag the file into Sideloadly, type your Apple account and press Start. A second Apple account made just for this keeps your main one out of it.
4. On the iPhone, turn on Settings > Privacy & Security > Developer Mode. It restarts.
5. Open Settings > General > VPN & Device Management, tap your Apple account and then Trust.

With automatic refresh turned on in Sideloadly, it renews the app when the iPhone and the Mac are on the same Wi-Fi.

## With Xcode

1. Install Xcode 16 or newer from the App Store and open it once.
2. `git clone https://github.com/Viggy1123/vigfin.git && open vigfin/ios/Vigfin.xcodeproj`
3. Xcode > Settings > Accounts: add your Apple account.
4. Click Vigfin at the top of the file list, then the Vigfin target > Signing & Capabilities, and pick your name (Personal Team) as the team. If Xcode says the bundle identifier is taken, add a word to the end of it.
5. Connect the iPhone, choose it at the top of the window and press the play button. Do steps 4 and 5 of the list above when the iPhone asks.

## First start

- Allow access to devices on your local network when iOS asks, or the server at home can't be found.
- **Server address:** `http://192.168.86.27:8097` is filled in. For watching away from home, add the public address under Account > Server > Away from home. The app uses whichever answers.
- Requests and Discover need an address that leads to Vigfin, not straight to Jellyfin.

## Good to know

- **Downloads** go on while the app is closed. "Original quality" copies the file without re-encoding, so the server hardly notices. "Smaller file" is re-encoded to 720p, which takes a while and keeps the server busy.
- Text subtitles in English are downloaded too. Picture subtitles (PGS, DVD) are not.
- What you watch without a connection is sent to the server the next time it can be reached.
- **Picture in Picture** starts with its button, or by itself when you leave the app during a video.
- **Not in the app yet:** watch parties. Use Vigfin in the browser for those.

## Working on it

The code is in `ios/Vigfin`; new files are picked up by the project on their own. `.github/workflows/ios.yml` builds it and tries it in simulators against a real Jellyfin with made-up movies from `ios/scripts`. Picture in Picture and AirPlay don't exist in the iPhone simulator, so check those on a real one.
