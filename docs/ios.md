# Vigfin on iPhone, iPad and Apple TV

Native apps with what a web page can't do there: downloads, Picture in Picture, lock screen controls and proper AirPlay on an iPhone, and Apple's own player with the remote, Siri and HDR on an Apple TV. They need iOS, iPadOS or tvOS 17 or newer.

Apple only lets an app onto a device that an Apple account has signed. Which account decides how comfortable that is:

| | Free account | Paid developer account ($99 a year, a friend's works too) |
| --- | --- | --- |
| How it gets there | Sideloadly or atvloadly | TestFlight, from a link or an invitation |
| Runs for | 7 days, then it has to be renewed (the tools do that by themselves) | 90 days per version |
| Who can have it | Devices at home, 3 apps each | Up to 100 people the account owner adds as users; up to 10,000 others after Apple has reviewed it |

## With a paid account: TestFlight

The account owner does this once, on a Mac with the current Xcode (Apple refuses uploads from old ones):

1. On [App Store Connect](https://appstoreconnect.apple.com), Apps > + > New App. Tick iOS and tvOS, pick a name that is still free, and a bundle ID of their own such as `com.theirname.vigfin` (made under Certificates, Identifiers & Profiles > Identifiers).
2. `git clone https://github.com/Viggy1123/vigfin.git && open vigfin/ios/Vigfin.xcodeproj`
3. For the targets Vigfin and VigfinTV: Signing & Capabilities, choose their team, and put in the bundle ID from step 1, the same for both.
4. Choose the scheme Vigfin and Any iOS Device, then Product > Archive > Distribute App > TestFlight Internal Only. Do the same with VigfinTV and Any tvOS Device.
5. In App Store Connect, Users and Access: add everyone who gets the app. Then TestFlight > Internal Testing: make a group and put them in it.

Everyone else installs TestFlight from the App Store, on the iPhone and on the Apple TV, and finds Vigfin in it. For a new version, raise the build number (General > Build) and do step 4 again.

### Will Apple let it through?

**TestFlight Internal Only is the sure way:** App Review doesn't look at those builds. Apple's computers only check the file on upload (built with Xcode 26 or later, privacy file, icons), and every build on GitHub checks the same things. The people on it have to be users in the account owner's App Store Connect, so give them a role that can't change much. Builds sent this way can't be given to anyone else later.

**A public TestFlight link or the App Store is reviewed by a person**, and nobody can promise the outcome. What helps:

- Give them a server to sign in to, reachable from the internet, with a user name and password in the review notes. Apple turns down apps it can't get into. Use a separate Jellyfin with films that are free to share, such as Blender's open movies, never the one at home.
- In the notes, say that the app is a player for the user's own Jellyfin server, has no content of its own and plays over plain http because servers at home have no certificate. Downloads only come from that server.
- Leave Seerr off on that server, so there is no Discover page. Asking for movies to be added is what looks most like piracy to a reviewer.
- Use [privacy.md](privacy.md) as the privacy policy, and answer "Data Not Collected".
- Screenshots and the description must not have real posters or the names of streaming services.

The server stays at home: the account only signs and hands out the app. It has no addresses or passwords in it.

## With a free account: iPhone and iPad

1. On the Mac, install [Sideloadly](https://sideloadly.io) and download [vigfin-ios.ipa](https://github.com/Viggy1123/vigfin/releases/download/ios-app/vigfin-ios.ipa).
2. Connect the iPhone with a cable, and tap Trust on it.
3. Drag the file into Sideloadly, type your Apple account and press Start. A second Apple account made just for this keeps your main one out of it.
4. On the iPhone, turn on Settings > Privacy & Security > Developer Mode. It restarts.
5. Open Settings > General > VPN & Device Management, tap your Apple account and then Trust.

With automatic refresh turned on in Sideloadly, it renews the app when the iPhone and the Mac are on the same Wi-Fi.

## With a free account: Apple TV

An Apple TV 4K has no port for a cable, so this goes over the network. [atvloadly](https://github.com/bitxeno/atvloadly) runs in Docker on a Linux server at home and renews the app by itself. Follow its page to start it, then:

1. On the Apple TV, open Settings > Remotes and Devices > Remote App and Devices, and leave it open.
2. Open atvloadly in a browser, click the Apple TV and type the code it shows.
3. Upload [vigfin-tvos.ipa](https://github.com/Viggy1123/vigfin/releases/download/ios-app/vigfin-tvos.ipa) and sign in with an Apple account made just for this, not your own.

A Mac with Xcode works too: pair the Apple TV under Window > Devices and Simulators, choose the scheme VigfinTV and press the play button. It then has to be done again every 7 days.

## First start

- Allow access to devices on your local network when iOS asks, or the server at home can't be found.
- **Server address:** `http://192.168.86.27:8097` is filled in. For watching away from home, add the public address under Account > Server > Away from home. The app uses whichever answers.
- **On the Apple TV**, sign in with the code on the screen: open Vigfin on a phone or computer, press the profile picture, then Quick Connect. For requests it asks for your password once, on the Discover page.
- Requests, Discover, "Because you watched" and search by description need an address that leads to Vigfin, not straight to Jellyfin.

## Good to know

- **Downloads** go on while the app is closed. "Original quality" copies the file without re-encoding, so the server hardly notices. "Smaller file" is re-encoded to 720p, which takes a while and keeps the server busy.
- Text subtitles in English are downloaded too. Picture subtitles (PGS, DVD) are not.
- What you watch without a connection is sent to the server the next time it can be reached.
- **Picture in Picture** starts with its button, or by itself when you leave the app during a video.
- **On the Apple TV**, press the middle of the remote for the controls. Subtitles, audio and quality are on the right above the time line (the last two buttons are Apple's own and do little here); the episodes of the season are in a tab below it. Hold the middle on a poster for more choices.
- **Not in the apps yet:** watch parties. Use Vigfin in the browser for those.

## Working on it

`ios/Shared` has what both apps use (the server, the player's logic, themes), `ios/Vigfin` the iPhone and iPad screens, and `ios/VigfinTV` the Apple TV ones. New files are picked up by the project on their own. `.github/workflows/ios.yml` builds both and tries them in simulators against a real Jellyfin with made-up movies from `ios/scripts`. Picture in Picture, AirPlay, HDR and surround sound don't exist in the simulators, so check those on real devices.
