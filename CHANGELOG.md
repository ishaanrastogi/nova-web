# Nova changelog

Every update gets its own page in [`updates/`](updates/). Newest first.

| Version | Date | Highlights |
|---|---|---|
| [3.3.3](updates/v3.3.3.md) | 2 Jan 2027 | Install app button (Android/desktop prompt, iPhone steps) |
| [3.3.2](updates/v3.3.2.md) | 30 Dec 2026 | Groq key cleaned and tested on save with plain messages; voice limit follows the real plan |
| [3.3.1](updates/v3.3.1.md) | 30 Dec 2026 | Map tiles load on Cloudflare (referrer fix); no false speed from location jumps |
| [3.3.0](updates/v3.3.0.md) | 30 Dec 2026 | Security: all code and models self-hosted, strict allowed-sites policy, recorder removed, camera-on sign, privacy switch, delete my data, hosted on Cloudflare Pages too |
| [3.2.1](updates/v3.2.1.md) | 30 Dec 2026 | Voice lasts a long drive: reusable direction clips, 25-clip reserve for warnings and directions, usage meter; road cam Auto 1080p/4K switched live and by voice |
| [3.2.0](updates/v3.2.0.md) | 30 Dec 2026 | Lite2 detector + far-road zoom (people found in 70% more frames), 2-of-3 frame confirmation, 1080p/4K and lens choice, "This phone" feature page, TomTom speed limits |
| [3.1.9](updates/v3.1.9.md) | 30 Dec 2026 | Countdown timer heads-up, people crossing further ahead, OpenStreetMap signal and crossing alerts, directions inside guided overtaking, "please move ahead" on green |
| [3.1.8](updates/v3.1.8.md) | 30 Dec 2026 | "What do you see?" from the road cam's detections; amber heads-up, green reminder, stop sign warning |
| [3.1.7](updates/v3.1.7.md) | 30 Dec 2026 | Listening mode (no wake word), Normal (wake word) and Off, switch by voice or settings, mode shown by her name; she resumes her answer after you've spoken |
| [3.1.6](updates/v3.1.6.md) | 30 Dec 2026 | Ducking: NOVA lowers her voice smoothly when you talk over her, comes back up if you stop, fades out (not cuts off) when called |
| [3.1.5](updates/v3.1.5.md) | 30 Dec 2026 | "Hello/hi/yo NOVA" (and misheard spellings), talk over her to silence her, waits for you to finish, listening On/Off (guide only), self-restarting recognition, name + pronunciation setting |
| [3.1.4](updates/v3.1.4.md) | 30 Dec 2026 | Route preview (whole route, travel + arrival time from now, where traffic starts, weather/wind/AQI at the destination), short spoken trip briefing, "tell me more", start by driving off |
| [3.1.3](updates/v3.1.3.md) | 28 Dec 2026 | Front cam button removed (road cam stays), directions card moved to the left under NOVA's subtitles with the next two turns |
| [3.1.2](updates/v3.1.2.md) | 28 Dec 2026 | Navigate by any phrasing (brain recognises destinations), misheard place names corrected, whole-route overview, spoken travel time + arrival + first directions, route progress fix |
| [3.1.1](updates/v3.1.1.md) | 28 Dec 2026 | Tested on Delhi footage: lane lock 8% → 79–96%, autos now recognised, "something in our lane" check, arrow holds behind a blocker and shows an open side lane |
| [3.1.0](updates/v3.1.0.md) | 28 Dec 2026 | Lane guide (blue live path on lane markings), Guided overtaking (2×5 m gaps, warnings, driver decides), green-light / car-moved / speed-aware pedestrian alerts, Autumn alerts stored on the phone, recording moved to Track Cam |
| [3.0.4](updates/v3.0.4.md) | 26 Dec 2026 | Route-by-voice crash fixed (route line drawn mid-zoom); spoken names tried split/joined; closest matching place chosen |
| [3.0.3](updates/v3.0.3.md) | 26 Dec 2026 | Updates load at once (versioned file addresses, version in ⚙️); traffic auto-picks a TomTom style that works, incl. Orbis tiles; exact TomTom reasons |
| [3.0.2](updates/v3.0.2.md) | 26 Dec 2026 | Track Recording records cabin sound from the phone's mic; "hello" pauses during it (tap the orb to talk) |
| [3.0.1](updates/v3.0.1.md) | 26 Dec 2026 | Live traffic fixed: removed the thickness setting TomTom rejects with the dark style (HTTP 400); TomTom errors read in all formats |
| [3.0.0](updates/v3.0.0.md) | 26 Dec 2026 | Renamed NOVA HyperDrive: Drive only (Chat, Voice and moods removed); record asks Track Recording (both cams + G-force animation, speed, distance) or Calm Mode (both cams + speed, NOVA's voice), one combined 1080p video |
| [2.2.1](updates/v2.2.1.md) | 26 Dec 2026 | NOVA Drive: real TomTom key test in Settings, exact reasons when traffic/search/routes fail, pasted keys cleaned |
| [2.2.0](updates/v2.2.0.md) | 26 Dec 2026 | Brain fixed to GPT-OSS 20B and voice fixed to Orpheus Autumn everywhere (other voices, model setting and fallbacks removed); NOVA Drive: smaller search that slides aside for NOVA's subtitles, more spacing |
| [2.1.1](updates/v2.1.1.md) | 26 Dec 2026 | NOVA Drive: road camera records 1080p, front 720p, actual resolution shown on each panel |
| [2.1.0](updates/v2.1.0.md) | 26 Dec 2026 | NOVA Drive: record button, one video per open camera (two on Android phones that run both), save to gallery (Android download / iPhone Save Video) |
| [2.0.1](updates/v2.0.1.md) | 26 Dec 2026 | NOVA Drive: start screen fits portrait, voice-terms link, iPhone motion/sound/full-screen/notch fixes, one-camera switching, battery |
| [2.0.0](updates/v2.0.0.md) | 26 Dec 2026 | NOVA Drive: landscape AI co-driver (map, speed, G-force, route, distance), TomTom traffic and routing, IMU driving reactions, one neural voice with priorities, wake word, dual on-device camera panels, key-holding backend |
| [1.10.0](updates/v1.10.0.md) | 11 Dec 2026 | Clean header with a slide-up menu (modes, mood, voice/language, settings); Nova keeps full PDF text and answers from it; new HUD-style Drive mode, "Drive mode selected", hello/hi wake word |
| [1.9.0](updates/v1.9.0.md) | 11 Dec 2026 | Design pass: high-contrast readable text, one accent colour, calmer glows, consistent cards and buttons everywhere |
| [1.8.0](updates/v1.8.0.md) | 11 Dec 2026 | Drive mode (live map, speed, screen on, Nova reacts to jolts, car intro); teach Nova from a PDF |
| [1.7.0](updates/v1.7.0.md) | 11 Dec 2026 | Natural-language reminders in your GPS time zone, add to calendar and optional phone push when closed; My data screen (edit, export, delete); Nova remembers what you tell her |
| [1.6.1](updates/v1.6.1.md) | 11 Dec 2026 | Traffic / open map / where is always open the floating map; more human voice; Android speech cut-off fixed; pills no longer cover messages |
| [1.6.0](updates/v1.6.0.md) | 11 Dec 2026 | When to leave with ETA and traffic in a floating map, precise GPS start, photo cards for places, full-length launch reveal, smoother replies |
| [1.5.0](updates/v1.5.0.md) | 11 Dec 2026 | Animated launch screen: glowing portrait, greeting by name, all her features, hearts and sparkles |
| [1.4.0](updates/v1.4.0.md) | 11 Dec 2026 | GPS place suggestions matched to Nova's mood; happy and angry vibrations (Android, and iPhone up to iOS 26.4) |
| [1.3.0](updates/v1.3.0.md) | 11 Dec 2026 | Smoother animations everywhere; suggestions, saved chat, replay/copy, thumb-friendly buttons |
| [1.2.0](updates/v1.2.0.md) | 11 Dec 2026 | Voice options (US, British, Indian, Japanese waifu English) with natural voices first; mood animations in Chat |
| [1.1.0](updates/v1.1.0.md) | 11 Dec 2026 | Moods (happy, flirty, seduced, angry, sad), mood button, install as an app with Nova's face as the icon |
| [1.0.0](updates/v1.0.0.md) | 11 Dec 2026 | Nova as a phone web app with Chat and Voice modes, hosted on GitHub Pages |
