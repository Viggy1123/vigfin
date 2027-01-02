# Vigfin

A fast, custom web client for Jellyfin with Seerr (Jellyseerr) built in. Runs on desktop, phones and tablets as an installable web app (PWA). Built for smooth scrolling first.

## Features

- Home: Continue Watching, Next Up, Recently Added per library, My Requests, Discover Movies and TV
- Libraries with sorting, genre, first letter and Unwatched filters, virtualized so huge libraries scroll smoothly
- Movie, show and episode pages: logo, ratings, ends-at time, file size, video/audio/subtitle info, credits, cast, seasons and episodes, More Like This
- Streaming availability (US) from Seerr on every movie and show page
- Requests (mine or everyone's), Discover pages, request button with status, "Watch now" once available
- Watchlist (Jellyfin per-user "Likes" flag, the same storage KefinTweaks uses), Favorites, Collections
- "Because you watched" rows on Home: unwatched titles that go with what you watched last, from their tags and genres plus TMDB's recommendations
- Search across your library and Seerr at the same time, by title, person or description: "90s heist movies", "funny shows under 30 minutes", "space movies I haven't seen", "movies like Heat", "comedies with Tom Hanks". Matched in the browser with the tags Jellyfin has (`src/lib/describe.ts`); no AI service or key
- Trailers (YouTube) that play when the mouse rests on a card. Switch them off in the account menu
- Player: direct play when the browser can, HLS remux/transcode when it cannot, resume, progress sync, audio and subtitle switching (image subtitles are burned in by the server), next episode, keyboard shortcuts, volume boost up to 800% for when a FaceTime call turns the movie down (not in Safari)
- Sign in with username and password (also signs in to Seerr with the same account) or Quick Connect
- Watch parties: play, pause and skip together, with voice and video chat, text chat, reactions, a shared queue and planned parties, on computers, phones and TVs
- Arrow-key / remote navigation for TV browsers
- TV apps for Roku, Samsung, LG, Android TV, Google TV, Fire TV and (experimental) Vizio: see [docs/tv.md](docs/tv.md)
- iPhone and iPad app with downloads, Picture in Picture, lock screen controls and AirPlay: see [docs/ios.md](docs/ios.md)

## Why it is smooth

- Only `transform` and `opacity` are animated; nothing animates layout.
- No `backdrop-filter` blur on anything that scrolls. The nav bar is a solid color.
- Rows use native overflow scrolling (runs on the compositor) and `content-visibility: auto`, so off-screen rows cost nothing.
- Library grids are window-virtualized: only the visible rows exist in the DOM.
- Every image box has a fixed aspect ratio (no layout shift), images are lazy, decoded off the main thread, and requested at the size they are shown.
- nginx caches Jellyfin images on disk, so posters load instantly after the first view.
- No theme songs, background videos or animated backdrops. A trailer loads only when the mouse rests on a card.
- "Because you watched" needs tags for the whole library (about 1 KB per title), so it is fetched once, and only when you scroll there or describe something in Search.
- Pages are code split; the player and hls.js load only when you press play.

## Deploy (Docker)

On the server:

```bash
mkdir -p ~/docker && cd ~/docker
git clone https://github.com/Viggy1123/vigfin.git
cd vigfin
docker compose up -d --build
```

Open `http://vigs-server:8097`.

`docker-compose.yml` points at Jellyfin `http://192.168.86.27:8096` and Seerr `http://192.168.86.27:5055`. Change `JELLYFIN_URL` / `SEERR_URL` there if those move.

Update later:

```bash
cd ~/docker/vigfin && git pull && docker compose up -d --build vigfin
```

### HTTPS (optional, recommended for installing as an app)

Browsers only enable the service worker and the "Install app" button over HTTPS. With Tailscale:

```bash
sudo tailscale serve --bg --https=8444 localhost:8097
```

Then use `https://<your server tailscale name>:8444`.

### Seerr sign in

Vigfin signs in to Seerr with your Jellyfin username and password (`/api/v1/auth/jellyfin`). That works for any user that already exists in Seerr. If someone signs in with Quick Connect, the Requests and Discover pages ask for the password once.

## Watch parties

Friends with an account on the server watch the same thing in step, wherever they are, with chat and reactions.

- Start: open a movie or episode, press the two-people button and choose Start now (or use the same button in the player). It opens paused; press play when everyone is in.
- Without a movie yet: open Watch Party in the menu and press Start a party (or plan one). People join, chat and talk, add ideas to Up next, and pick one together. Everyone who came to watch goes to the video by itself.
- Plan: choose Plan it for later instead. Friends get an invite page with a countdown, can say they are coming, and can put it in their calendar. Vigfin reminds them 15 minutes before. It starts by itself once the host is there; if the host is late, anyone can press play.
- Up next: everyone can add movies and shows from the panel next to the video, or from any poster's menu. The queue plays before the next episode does.
- Voice chat: press Join voice chat in the panel, for up to 8 people. V mutes (or talks, with push to talk on). The movie gets quieter while others talk. Each person's volume is under the faces at the top.
- Cameras: the camera button next to the microphone. Movie and People set how loud each is. Point at someone to put them over the movie (drag them anywhere, resize at the corner) or in a window of their own. Cameras only go straight from person to person, so on a few strict networks only the sound gets through.
- Invite: send the link, or the 6 digit code. On a TV: Watch Party in the menu, then the code. Chat only turns a phone into the keyboard for the TV.
- Everyone can pause and skip unless the host turns that off. The next episode opens for everyone.
- When someone buffers, the others wait for them, for 12 seconds at most and only a few times in 5 minutes. After that they catch up by themselves.
- Lost connections and server restarts don't end a party: the movie keeps playing and everyone falls back into step.
- For friends outside your home the link needs a public address. Open Vigfin at that address, or set `PUBLIC_ORIGIN` in `.env` if it leads to Vigfin.
- Voice needs the https address, because browsers don't allow the microphone on plain http pages. It is for computers and phones: next to a TV, join on the phone with Chat only.
- The pencil next to the reactions swaps them for any emoji you like. Everyone picks their own, per device; TVs offer the usual eight.
- In the Roku app the chat can be read, and answered with reactions. Not for Live TV.

How it works: a small service in the same container (`party/`, passed on by nginx at `/watch-party/`) holds the position of each party and asks Jellyfin who
people are. Each player measures the difference between its clock and the server's, then corrects its own drift: slightly faster or slower when it is a little
off, a jump when it is far off.

Voice goes straight from person to person (WebRTC, using Cloudflare's and Google's public STUN servers to find the way, so people in a voice chat can see each
other's internet address). Until that connection stands, or when a network doesn't allow it, the sound goes through the service instead, so no TURN server is needed. To work on it, run `npm run dev:party` next to `npm run dev`.

## AirPlay

AirPlay works from Safari on Mac, iPhone and iPad (Apple only allows it there; Chrome, Firefox and Windows have no AirPlay). Tap the AirPlay button in the player's top right.

In every other browser the same button opens "Play on a TV" instead: it lists your TVs and devices that have Vigfin (or another Jellyfin app) open with your account and starts the movie there at the same spot. The Roku app does not take remote commands yet, so it is not listed (Roku TVs can still use AirPlay). On a Mac it can also copy a link that continues in Safari, for AirPlay.

You can also choose the TV first: the same button is in the menu bar at the top of every page.
- In Safari it opens Apple's list of TVs. The TV then shows "Pick something to watch", and whatever you play goes there until you turn AirPlay off or reload the page (Safari doesn't let a page reconnect by itself).
- In other browsers it lists the TVs that have Vigfin open. That choice is remembered. Play then starts the video on the TV and leaves this page where it was.
- Live TV channels and watch parties don't follow the choice made in the other browsers.

Why it works here when most web players fail: the Apple TV downloads the video itself, so the player
1. uses Safari's native HLS instead of a JavaScript player (JavaScript-fed video cannot be AirPlayed),
2. on hand-off, asks Jellyfin again for a stream the Apple TV plays natively (MP4 or HLS, HEVC, Dolby audio, subtitles inside the stream), and
3. gives the Apple TV an absolute LAN address (`LAN_ORIGIN` in `docker-compose.yml`, default `http://192.168.86.27:8097`) instead of a hostname it may not resolve. Away from home, where that address doesn't answer, it uses `PUBLIC_ORIGIN` (the server's public HTTPS address, set in `.env`). When Vigfin is opened over HTTPS, the TV gets that HTTPS address instead, because Safari blocks plain HTTP video on HTTPS pages.

## Apple TV

tvOS has no web browser, so no web app (this one included) can run on Apple TV. Realistic options:

1. **Today:** Swiftfin (free, open source Jellyfin app) or Infuse on the Apple TV, pointed at `http://192.168.86.27:8096`.
2. **Native Vigfin for tvOS:** a SwiftUI app that talks to the same Jellyfin and Seerr APIs through this same server. It needs Xcode on a Mac. Installing with a free Apple ID expires every 7 days; a paid Apple Developer account ($99/yr) allows TestFlight installs that last 90 days.

## Development

```bash
npm install
JELLYFIN_URL=http://192.168.86.27:8096 SEERR_URL=http://192.168.86.27:5055 npm run dev
```

Tests: `npm test` checks the logic. `npm run build && npm run test:e2e` clicks through the built app in a real browser against
a stand-in server (`tests/e2e/server.ts`), so it needs no Jellyfin; run `npx playwright install chromium` once first.
Both run on every pull request.

Vite proxies `/jf` and `/seerr` to those servers, just like nginx does in production.
