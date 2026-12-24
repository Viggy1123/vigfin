# Vigfin on TVs

| TV or device | How it runs | How to install |
| --- | --- | --- |
| Roku sticks, boxes and Roku TVs | Native Roku app | [Roku](#roku) |
| Samsung (2020 or newer) | Installed app that opens the TV version | [Samsung](#samsung) |
| LG (2020 or newer, webOS 5+) | Installed app that opens the TV version | [LG](#lg) |
| Android TV and Google TV (Sony, TCL, Hisense, Chromecast, Shield, Onn) | Installed app that opens the TV version | [Android TV, Google TV and Fire TV](#android-tv-google-tv-and-fire-tv) |
| Fire TV | Same app as Android TV | Same section. Not possible on the newest sticks, see there |
| Vizio | Sent to the TV from a computer (experimental) | [Vizio](#vizio-experimental) |

None of these are in the TV brands' app stores. A store listing needs a paid or reviewed developer account and a server that the reviewers can reach.

## Before you start

The TV version is part of Vigfin itself, at `http://192.168.86.27:8097/tv/`. Update Vigfin on the server first:

```bash
cd ~/docker/vigfin && git pull && docker compose up -d --build vigfin
```

To see it, open that address in any browser and use the arrow keys, Enter and Esc.

The packages are on the [tv-apps release page](https://github.com/Viggy1123/vigfin/releases/tag/tv-apps).

- **Signing in:** the TV shows a code. In Vigfin on a phone or computer, open the profile picture, then Quick Connect, and type the code.
- **Server address:** the apps use `http://192.168.86.27:8097`. If that doesn't answer, they ask for another address.
- **Updates:** the Samsung, LG, Android TV, Fire TV and Vizio versions load their screens from the server, so they update when Vigfin does. The Roku app has to be installed again.

## Roku

1. On the Roku remote press Home 3 times, Up 2 times, then Right, Left, Right, Left, Right.
2. The screen shows the Roku's address. Choose to turn the installer on, accept, and make up a password. The Roku restarts.
3. On a computer, download [vigfin-roku.zip](https://github.com/Viggy1123/vigfin/releases/download/tv-apps/vigfin-roku.zip) and don't unzip it.
4. Open the Roku's address in a browser. The user name is `rokudev` and the password is the one from step 2.
5. Upload the zip and press Install.

A Roku holds one app installed this way at a time. It stays after a restart.

The Roku app has Home, Movies, TV Shows, Live TV, Discover with requests, Watchlist (with Favorites and Collections), Watch Party and Search.

- **Watch parties** need Vigfin on the server to be as new as the app, so update both.
- **Requests:** after signing in with a code, Discover asks for your Jellyfin password once.
- **Subtitles:** Off still shows English lines for foreign dialogue. English shows everything.

## Samsung

A Samsung TV only accepts apps signed with a certificate made for that TV. [Apps2Samsung](https://github.com/Apps2Samsung/Apps2Samsung) is a free community tool for Mac, Windows and Linux that makes the certificate and installs the app. It asks for a Samsung account the first time.

1. On the TV open Apps and press 1 2 3 4 5 on the remote (on a remote without numbers, use the on-screen number pad).
2. Turn Developer mode on, type the IP address of the computer you will install from, and restart the TV by holding the power button.
3. On the computer, download [vigfin-samsung.wgt](https://github.com/Viggy1123/vigfin/releases/download/tv-apps/vigfin-samsung.wgt).
4. In Apps2Samsung, pick the TV, choose that file as your own `.wgt`, and press Install.

Tizen Studio or Samsung's VS Code extension does the same job officially, with more steps.

## LG

1. Make a free account at [webostv.developer.lge.com](https://webostv.developer.lge.com/develop/getting-started/developer-mode-app).
2. On the TV, install the Developer Mode app from the LG store, sign in, turn on Dev Mode Status and let the TV restart. Open the app again and turn on Key Server.
3. On the computer, download [vigfin-lg.ipk](https://github.com/Viggy1123/vigfin/releases/download/tv-apps/vigfin-lg.ipk) and install [webOS Dev Manager](https://github.com/webosbrew/dev-manager-desktop).
4. Add the TV in webOS Dev Manager, then install the ipk from its Apps page.

LG's developer mode runs out. Press Extend in the Developer Mode app before the time shown there ends. If it does end, the TV removes Vigfin and it has to be installed again. webOS Dev Manager can also make a script that renews it on a schedule.

## Android TV, Google TV and Fire TV

1. Install the free app **Downloader** by AFTVnews from the TV's app store.
2. Allow it to install apps:
   - Android TV and Google TV: Settings, Apps, Security & restrictions, Unknown sources, Downloader on. The exact place differs by brand.
   - Fire TV: Settings, My Fire TV, About, press the device name 7 times. Then Settings, My Fire TV, Developer options, Install unknown apps, Downloader on.
3. In Downloader, type this address, then choose Install:

   `https://github.com/Viggy1123/vigfin/releases/download/tv-apps/vigfin-android-tv.apk`

If a later version won't install over the old one, uninstall Vigfin first. Each build has its own signature.

**Fire TV sticks that can't do this:** the Fire TV Stick 4K Select, the 2026 Fire TV Stick HD and the third generation Fire TV Stick 4K run Amazon's Vega OS, which doesn't run Android apps or accept apps from outside the store.

## Vizio (experimental)

Vizio has no way to install an app from outside its store. The TV can be told over the home network to open a web page, which is what this does. Vizio doesn't document it, it may not work on every model, and Vigfin is gone from the screen when you switch to something else, so run it again to come back.

With the TV on, run this on vigs-server:

```bash
python3 ~/docker/vigfin/tv/vizio/vigfin-vizio.py
```

It finds the TV and the first time asks for the PIN the TV shows. If it finds nothing, add the TV's IP address (on the TV under Network settings) to the end of the command.

If the page doesn't open or video doesn't play, use AirPlay to the Vizio from Vigfin in Safari on an iPhone.

## Picks, descriptions and trailers

- **Because you watched** rows on Home, in every TV app. A small service in the Vigfin container (`smart/`, passed on by nginx at `/smart/`) picks them with your own sign-in, because a TV is too slow to go through a whole library.
- **Search by description:** "90s heist movies", "funny shows under 30 minutes". Shows what fits in the library and what can be requested.
- **Trailers** (YouTube, not on Roku): play without sound behind the title when you stay on a card, and with sound from the Trailer button. Settings has an off switch. Roku can't play YouTube inside another app, so there the Trailer button only shows for movies with a trailer file next to them.

## Remote buttons

| Button | What it does |
| --- | --- |
| Arrows and OK | Move and choose |
| Back | Back one screen |
| Play/Pause, Rewind, Fast forward | The same in the player |
| Up and Down during Live TV | Change channel |
| Options (*) in the Roku player | Subtitles |

## Building the packages

GitHub Actions (`.github/workflows/tv-apps.yml`) builds all of them and updates the release when `tv/` changes on main. To build all but the Android app yourself:

```bash
tv/scripts/build-packages.sh
```

The code is in `src/tv` (the TV version), `tv/roku` (Roku), and `tv/samsung`, `tv/lg`, `tv/android` and `tv/shared` (the installed apps). `npm run dev:tv` starts the TV version for development.
