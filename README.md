# Sone

A private website, with phone apps, for playing the music saved in your TorBox account. It runs on Cloudflare Workers.

## Put it online

1. In Cloudflare, go to **Workers & Pages > Create application > GitHub** and choose this repository. Set the build command to `npm run build` and keep the deploy command as `npx wrangler deploy`. The Worker must be named `debridspot`.
2. Open the Worker's **Access** tab, choose **Protect this Worker behind Access**, then **All traffic**. In Zero Trust, edit the new application's policy so it allows only the email addresses that should get in, and add **One-time PIN** as a login method.
3. In the Worker's **Settings > Variables and Secrets**, add a secret called `TORBOX_API_KEY` with the API key from your TorBox settings.
4. In `wrangler.jsonc`, set `ACCESS_TEAM_DOMAIN` to your Zero Trust team domain and `ACCESS_AUD` to the Access application's audience (AUD) tag, found under its **Additional settings**. If you recreate the Access application, update `ACCESS_AUD`.

The app refuses every visitor without a valid sign-in for that Access application.

Optional: to include Jamendo in **Discover > Free music**, get a free client ID from [Jamendo's developer portal](https://devportal.jamendo.com) and add it as a secret called `JAMENDO_CLIENT_ID`.

## Sone, the phone apps

Sone plays the same library on an iPhone (iOS 16 or later) or an Android phone (Android 8 or later), with lock screen controls and music saved on the phone. It isn't in either app store. The newest [release](https://github.com/HarryTheDingle/debridspot/releases) has both:

- **iPhone:** install `Sone.ipa` with a sideloading app, which signs it.
- **Android:** open `Sone.apk` on the phone and allow installing from that source.

To put out a new version, change `version` and `notes` in `src/app/release.json` and merge to `main`. GitHub builds both apps and publishes the release, and the apps offer it to anyone who has an older version. Changes merged without a new version aren't published.

Android updates install from inside the app once the website can read this private repository's releases. Create a [fine-grained token](https://github.com/settings/personal-access-tokens/new) for this repository only, with **Contents** set to **Read-only**, and add it to the Worker as a secret called `GITHUB_TOKEN`. Without it, the app opens the release page instead, which needs a GitHub account with access.

Android only accepts updates signed with the same key as before. The first build makes that key and keeps it in a draft release called **Android signing key**, so don't delete that.

The apps sign in through the same Access application as the website, for as long as that application's **Session duration** allows. If the website moves to another address, change `SONE_SERVER` in `ios/App/App.xcodeproj/project.pbxproj` and `android/app/build.gradle`.

## Work on it

- `npm run demo` runs the app at http://localhost:8787 with made-up albums and test tones.
- `npm run dev` runs it with your own TorBox account. Copy `.dev.vars.example` to `.dev.vars` first.
- `npm run app:dev`, next to either of those, opens the phone apps' screens in a browser. A stand-in replaces the parts that only work on a phone.
- `npm test` and `npm run typecheck` check it.

## How it works

The Worker lists finished TorBox torrents and web downloads, and treats each folder of audio as an album. Names come from the folders and files. When a track plays, the Worker asks TorBox for a temporary link and redirects the browser to it, so the API key never leaves the server and the audio doesn't pass through Cloudflare.

New albums are looked up on MusicBrainz, which is sent only the artist and album name, and artwork comes from the Cover Art Archive. The answers, and any corrections made with **Edit details**, are kept in a Durable Object shared by everyone who signs in. Corrections change what the app shows and never touch the files in TorBox.

Favourites, playlists and listening stats are private to each person: every signed-in email address has its own Durable Object. A song counts as played after 30 seconds, or half of a shorter song.

**Free music** searches the Internet Archive's Live Music Archive and Jamendo, whose artists allow their music to be shared. Adding an album saves only its details, and its songs play straight from the site they're on.

The phone apps' screens are web pages in `src/app`, packed into each app with Capacitor, and share `src/web`'s code for the library, queue and playlists. Everything that has to keep going while the screen is off is in `ios/App/App/Sone` and `android/app/src/main/kotlin/app/sone`: playback, sign-in, downloads and reporting what was played. The screens never see the sign-in token.
