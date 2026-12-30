# Moving NOVA HyperDrive to Cloudflare Pages (free)

The build (`python3 make_pages.py` → `docs/`, pushed to the `cloudflare` branch of github.com/ishaanrastogi/nova-web) already has everything Cloudflare needs:
- `_headers`: a security policy. The app may only talk to TomTom, Groq, Open-Meteo, OpenStreetMap/Overpass and itself. Camera, mic and GPS are allowed for this site only, and it can't be framed by another site.
- `functions/api/[[path]].js`: NOVA's backend on the same site at `/api`. The Groq and TomTom keys live there as Cloudflare secrets and never reach the phone.
- All code and AI models are hosted with the app (`drive/vendor/`). Nothing loads from outside code sites.

GitHub Pages (ishaanrastogi.github.io/nova-web) keeps working the whole time.

## Steps (Ishaan does these; never paste keys in chat)
1. **Create the project.** Go to dash.cloudflare.com → Workers & Pages → Create → Pages → Connect to Git. Pick GitHub repo `ishaanrastogi/nova-web`, production branch `cloudflare`. That branch holds the secure build (v3.3.0 and later); `main` stays as the current GitHub Pages app until you've tried the new one.
   - Project name: `nova-hyperdrive`, which gives you `nova-hyperdrive.pages.dev` if the name is free.
   - Framework preset: None. Build command: leave empty. Build output directory: `/`.
2. **Add the secrets.** In the project, go to Settings → Variables and Secrets → Production. Add three, each as type "Secret":
   - `TOMTOM_KEY`: your TomTom key
   - `GROQ_KEY`: your Groq key
   - `DRIVE_TOKEN`: a passphrase you make up, long and random
   Then go to Deployments → Retry deployment, so the secrets apply.
3. **Connect the phone.** On the phone, open https://nova-hyperdrive.pages.dev, then Settings → Keys:
   - Type the `DRIVE_TOKEN` passphrase into "Backend passphrase".
   - Leave "Backend URL" empty. On pages.dev the app finds its own backend.
   - Don't enter Groq or TomTom keys here any more.
4. **Optional, but the strongest lock:** go to Zero Trust → Access → Applications → Add → Self-hosted. Domain: `nova-hyperdrive.pages.dev`. Policy: Allow, with your email. After that, only you (via a one-time email code) can even open the site. The free plan covers up to 50 users.
5. **Once you're happy with it:** on the old github.io address, open Settings → "Delete my data on this phone" to clear the old saved keys.

## Good to know
- **A new address starts fresh on the phone.** Your name, settings and NOVA's saved voice clips are kept per site, so they save again on the new one. Open the app at home once so the clips save before a long drive.
- **Two branches:** `cloudflare` deploys to Cloudflare Pages, and `main` is the GitHub Pages app. Once you're happy with Cloudflare, `main` gets the same build.
- **Protect the code:** turn on two-factor login on GitHub. Anyone who can push to `nova-web` can change the app.
