# NOVA HyperDrive on Cloudflare Pages (free)

The same app as GitHub Pages, hosted on Cloudflare at **nova-hyperdrive.pages.dev**, with the security headers from `_headers`:
- **Allowed sites only:** the app may only talk to TomTom, Groq, Open-Meteo, OpenStreetMap/Overpass and itself.
- **Camera, mic and GPS** are allowed for this site only.
- **No framing:** no other site can put the app inside its own page.

All code and AI models are hosted with the app (`drive/vendor/`).

**Keys stay on the phone,** as before (Ishaan's choice). There is no backend and there are no Cloudflare secrets. The new address has its own storage, so enter the Groq and TomTom keys once in Settings → Keys on the new site.

## How it's deployed
- **Build:** `python3 make_pages.py` writes `docs/`. That folder is pushed to the `cloudflare` branch of github.com/ishaanrastogi/nova-web and uploaded to the Pages project `nova-hyperdrive` with:
  `npx wrangler pages deploy docs --project-name nova-hyperdrive --branch cloudflare`
- **One-time setup:** `npx wrangler login`. Ishaan approves it in the browser.
- **GitHub Pages:** the `main` branch keeps serving the current app until Ishaan has tried the Cloudflare one.

## Good to know
- **A new address starts fresh on the phone.** Keys, name, settings and NOVA's saved voice clips are kept per site. Enter the keys once, and open the app at home so the clips save before a long drive.
- **Protect the code:** turn on two-factor login for GitHub and Cloudflare.
