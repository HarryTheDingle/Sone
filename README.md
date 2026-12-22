# Debridspot

A private web app for playing the music saved in your TorBox account. It runs on Cloudflare Workers.

## Put it online

1. In Cloudflare, go to **Workers & Pages > Create application > GitHub** and choose this repository. Set the build command to `npm run build` and keep the deploy command as `npx wrangler deploy`. The Worker must be named `debridspot`.
2. Open the Worker's **Access** tab, choose **Protect this Worker behind Access**, then **All traffic**. In Zero Trust, edit the new application's policy so it allows only the email addresses that should get in, and add **One-time PIN** as a login method.
3. In the Worker's **Settings > Variables and Secrets**, add a secret called `TORBOX_API_KEY` with the API key from your TorBox settings.
4. In `wrangler.jsonc`, set `ACCESS_TEAM_DOMAIN` to your Zero Trust team domain and `ACCESS_AUD` to the Access application's audience (AUD) tag, found under its **Additional settings**. If you recreate the Access application, update `ACCESS_AUD`.

The app refuses every visitor without a valid sign-in for that Access application.

## Work on it

- `npm run demo` runs the app at http://localhost:8787 with made-up albums and test tones.
- `npm run dev` runs it with your own TorBox account. Copy `.dev.vars.example` to `.dev.vars` first.
- `npm test` and `npm run typecheck` check it.

## How it works

The Worker lists finished TorBox torrents and web downloads, and treats each folder of audio as an album. Names come from the folders and files. When a track plays, the Worker asks TorBox for a temporary link and redirects the browser to it, so the API key never leaves the server and the audio doesn't pass through Cloudflare.
