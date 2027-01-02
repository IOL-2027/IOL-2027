# IOL 2027 Thailand — website and registration portal

Two apps for the 24th International Linguistics Olympiad in Thailand, built from one repository:

- the **public website** (`index.html`, `src/App.tsx`), and
- the **registration portal** at `/portal` on the same site (`portal/index.html`, `src/portal/`), where Team Leaders register and organisers work in the back office. Every page in it needs an account. It reuses the screens in `src/registration/` and talks to the API in `server/` (see `server/README.md`).

## Local development

```bash
npm install
npm run dev          # http://localhost:5180, and the registration portal at /portal (needs the API: npm run dev:api)
```

Production validation:

```bash
npm run build && npm run preview    # the website and the portal at /portal (dist)
```

## Site routes

- `/` — event landing page
- `/about` — IOL format and purpose
- `/thailand` — host destination and identity, with the Bangkok photos (`/explore` shows the same page)
- `/programme` — schedule and venues; `/event-guide/accommodation`, `/event-guide/transportation`, `/event-guide/guidebook`
- `/gallery` — photos and videos; the content team adds more in the portal
- `/people/committee` — official Thai committee and subcommittee roster
- `/people/jury`, `/people/volunteers` — the people and the text come from the portal (Jury page and Volunteers page in the back office); `/people/problem-committee` shows the Jury page (the jury and the Problem Committee are the same people)
- `/sponsors` — appears on 1 March 2027 (see Hosting)
- `/registration` — how to register, who can register, key dates, working languages, and the button to the registration portal
- `/docs` (also `/help`) — guides for the people who take part: `/docs/national-representatives`, `/docs/jury`, `/docs/volunteers`, and questions and answers at `/docs/faq` (also `/faq`). The staff's guides are not on the website
- `/registration/team-leader`, `/registration/check-in` — old addresses; they forward to the portal (or show `/registration` before it opens)

Registration portal routes (all under `/portal`, served by `portal/index.html`; each needs an account):

- `/portal` — sign in, or create a Team Leader account with an invitation code (`?invite=CODE` fills it in; `?step=travel` opens a step after sign-in)
- `/portal/staff` — organiser sign-in (no invitation-code option); every role lands on what it may see
- `/portal/check-in` — badge scanner for check-in staff, registration admins and super admins: allow the camera, choose the checkpoint, start scanning. Badges are only scanned here; their QR holds a bare code, so a phone's camera app has nothing to open

## Content sources

The copy and structure are based only on the project files supplied in this repository: the IOL 2027 requirements document, IOL Host's Handbook (second edition), working venue proposal, and every file in the official logo and theme package. Working details are labelled as subject to confirmation.

## Deployment direction

The included multi-stage `Dockerfile` serves the Vite build through Nginx on port 8080 and includes the SPA fallback required for direct route access. This is compatible with a future Google Cloud Run deployment without committing the project to a registration backend.

## Image credits

Campus photographs are from Wikimedia Commons under CC BY-SA 4.0. The licence requires the author, licence and source to be shown wherever the image is used; the venue cards on the home page link each credit to its source.

| File | Subject | Author | Source |
| --- | --- | --- | --- |
| `public/assets/venues/chula-mahavajiravudh.jpg` | Maha Vajiravudh Building, Faculty of Arts, Chulalongkorn University | BunBn | [Commons](https://commons.wikimedia.org/wiki/File:Mahavajiravudh_Building,_Chulalongkorn_University.jpg) |
| `public/assets/venues/kasetsart-main-auditorium.jpg` | Main Auditorium, Kasetsart University | David Supervid | [Commons](https://commons.wikimedia.org/wiki/File:Kasetsart_University_Auditorium.jpg) |

`public/assets/about/world-dots.svg` is drawn from [Natural Earth](https://www.naturalearthdata.com/) 1:110m land (public domain): landmasses only, no country borders. The Facebook, Instagram and X icons on the About page are from [Simple Icons](https://simpleicons.org/) (CC0).

Mandarin Hotel Bangkok images come from the hotel's official website.

## Hosting

| Site | URL | Deploys from |
| --- | --- | --- |
| Public website (`prod` target) | https://iol2027.ioling.org (Firebase's own name for the same site, https://iol2027.web.app, keeps working) | push to `main` |
| Development website (`dev` target) | https://iol2027-dev.web.app, portal at https://iol2027-dev.web.app/portal | push to `development` (not indexed by search engines). Its `/api/**` goes to the test API on Cloud Run (`iol2027-api`) |
| Old portal address (`portal` target) | https://iol2027-portal.web.app | redirects to the development site's `/portal` since 30 Oct 2026; deployed by hand (`firebase deploy --only hosting:portal`), not by the workflows |
| Pull request previews | posted as a PR comment | every PR (public website only), expires after 7 days |

Custom domain: the website's address is `iol2027.ioling.org`. It is already added to the Firebase site `iol2027`, and its ownership is confirmed. One DNS change is left for whoever manages `ioling.org` (the IOL Board, at Porkbun): for the host `iol2027`, remove the forward to `pixie.porkbun.com` and add a CNAME to `iol2027.web.app`. Firebase then makes the certificate by itself, which can take up to a day. The portal is part of the website (`/portal`), so one name is enough. Until then the name forwards to ioling.org and https://iol2027.web.app opens this site. Once the name works, set `PORTAL_URL=https://iol2027.ioling.org/portal` on the API, which says where links in emails point.

### Branches until registration opens (18 January 2027)

```
development  ──merge──▶  prelaunch  ──PR──▶  main (public site)
```

- `development` is the full system, registration included. Build features here, and start new branches from `development`, never from `main`.
- Since 9 November 2026 the public website shows everything, the registration portal included, because the IOL committee asked to review the whole site. Both sites use the same API and database, which are the test system until registration opens. What has to be done before then is in the handover document 01 (delete the test registrations, revoke the test codes, set `EXPOSE_DEV_CODES=false` on the API).
- `prelaunch` carries the same code as `development`; it is the staging step before the public site.
- To publish public-site changes: merge `development` into `prelaunch`, then open a PR from `prelaunch` to `main` and check its preview. Do not commit to `main` directly.
- Two build settings, read in `src/launch.ts`, hide parts again. With `VITE_REGISTRATION_OPEN=false` the website has no link to the portal, and the portal only says that registration opens on 18 January 2027. With `VITE_SHOW_PLACEHOLDER_PAGES=false` the People and Sponsors pages show the not-found page. To use one, add it under `env:` at the build step of `firebase-hosting-merge.yml` (the public site) and `firebase-hosting-pull-request.yml` (previews).
- To see the website that way locally: `VITE_REGISTRATION_OPEN=false VITE_SHOW_PLACEHOLDER_PAGES=false npm run build && npm run preview`.
- The Sponsors page, its menu links and the sponsor block on the home page appear by themselves on 1 March 2027, Bangkok time, on every site; nothing has to be deployed on the day. To show them on another day, change `sponsorsFrom` in `src/launch.ts` and deploy.

## Guides and FAQ

The pages under `/docs` are written in `src/guides/*.md`; `src/guides/parse.ts` explains the few marks they use. To change a text, edit the file and deploy. Every button name in bold is the name in the portal, so change it in the guide too when a button or a date changes.

The PDF guides, for sending as attachments, are built from the same files:

```bash
python scripts/guide-docx.py national-representatives IOL2027-national-representative-guide.docx --pdf
python scripts/guide-docx.py jury IOL2027-jury-guide.docx --pdf
python scripts/guide-docx.py volunteers IOL2027-volunteer-guide.docx --pdf
```

Each command saves the PDF and the Word document it is made from; hand out the PDF. It needs `python-docx` and Pillow, and Word on Windows (with `pywin32`) for the page numbers and the PDF; look through the PDF before sending it. Word documents and PDFs are not committed.

The pictures in `public/assets/guides` are screenshots of the portal with a made-up country, taken on a private copy of the database, never with real people's data: two pixels for each one shown, 814 wide for most pages, numbers in `#b5473c`. Save them as WebP (lossless with 256 colours is the smallest and sharpest) and write their sizes in `src/guides/pictures.json`. A few lines under each picture say what the numbers point at.

## Useful Thai audio

The phrase audio on `/about/thai-language` is pre-rendered, not generated in the visitor's browser. `src/thaiPhrases.json` is the single source for the phrases, their IPA and their audio file names; `scripts/generate-thai-audio.py` reads it and writes `public/audio/thai/<slug>.mp3` plus a `-slow` version of each.

- Model: Gemini `gemini-3.8-flash-tts`. Male voice for ครับ forms, female voice for ค่ะ forms and neutral phrases.
- Each clip is transcribed back with `gemini-3.8-flash` and compared with the intended Thai text; mismatches are listed in `tmp/thai-audio-report.json`. A Thai speaker should still listen before release, because a matching transcript does not prove the tones are right.
- Requires `GEMINI_API_KEY` in `.env` and `ffmpeg` on PATH. The key is never needed at build or runtime.

```bash
python scripts/generate-thai-audio.py --audition                      # hear candidate voices: tmp/voice-audition/index.html
python scripts/generate-thai-audio.py --batch --male NAME --female NAME  # regenerate everything, one recording per voice (consistent sound)
python scripts/generate-thai-audio.py --only hello-khrap,help --force    # regenerate specific clips
```

After regenerating, bump `thaiAudioVersion` in `src/App.tsx` so browsers fetch the new files instead of cached ones. Prefer `--batch`: separate requests give the same voice a slightly different delivery each time.

To add a phrase, add it to `src/thaiPhrases.json` with a new `audio` slug and run the script without `--force`; it only generates missing clips.
