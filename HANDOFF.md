# Tindur – forsíðusýnidæmi (handoff)

Local, private sales demo for Bókaútgáfan Tindur. **Not deployed. Nothing emailed. No files uploaded anywhere.**

## Run it

```bash
npm install
npm run build
npm run preview
```

Open http://localhost:4321

Stack: plain static HTML/CSS/JS rendered by a small Node build script (`build.mjs`). `sharp` makes the image sizes; fonts are self-hosted (no Google Fonts call, no analytics, no external requests at all).

| Path | What it is |
|---|---|
| `src/data.mjs` | Books, images, contact. Single place to edit facts. Unknown fields are `null` + listed in `needsConfirmation`. |
| `src/page.mjs` | Page markup (components: `picture()`, `bookCard()`, nav). |
| `src/styles.css`, `src/main.js` | Styles; menu, book panel, reveal, "mark proposed copy" toggle. |
| `originals/` | Supplied files, read-only, with `CHECKSUMS.txt`. Never written by the build. |
| `dist/` | Built site. |

## Design direction

Scandinavian editorial: warm paper (#F3EEE4), ink black, Tindur orange used only for buttons, rules and focus. Fraunces (serif display) + Inter (body), both with full Icelandic glyphs. The covers are the heroes: the hero sets three real covers on a "table" with soft shadows and slight rotation; the catalogue uses an asymmetric grid; Fuglar gets a full-bleed dark feature; the children's series gets a muted-green section so it reads as playful without turning the site into a kids' template. Logo only ever on black.

Demo helpers: a discreet top strip says it's a demo, and a **"Merkja tillögur að texta"** button outlines every piece of proposed copy so Helgi can see exactly what is suggested wording.

## Asset inventory

| Original (as received) | Used in | Processing | Rights / questions |
|---|---|---|---|
| `Tindur-logo-á-dökt.png` 2000×1692 | Header, About, footer, favicon | Resized to 240/480/960 (WebP + PNG). Not altered. | Public-use permission for the logo |
| `Fuglar` 2000×1553 (brief says 2338×1816; chat upload arrived downscaled) | Catalogue card, feature section, book panel | Resized 640–2000 (WebP + JPG) | Photographer credit; cover rights. Get the full-res original before launch |
| `Freddi-kápa` 1306×1910 | Hero, catalogue, book panel | Resized 320–1000 | Cover/illustration rights (Hrannar Atli Hauksson) |
| `Enginn-netið nýrri` 1080×1693 | Hero, catalogue, book panel | Resized 320–1080 | Photo credit; person in photo not identified on purpose |
| `BarnabokSER_kapaNY` 1080×1627 | Hero, catalogue, book panel | Resized 320–1080 | Cover/photo rights |
| `Tindur_SYSTUR_1095x386p` 1095×386 | Brostu / Systur section | 600/1095 (WebP + JPG) | Translated-edition rights; Eisner badge kept only as part of the artwork |
| `Tindur_skyggna-barnabækur` 1920×1080 | Children's series section | 800/1280/1920 | Illustration rights |

All images: no crops, no filters, `width`/`height` + aspect-ratio set (no layout shift), lazy-loaded below the fold, Freddi cover gets `fetchpriority="high"`.

## Proposed copy that needs Helgi's approval

- Hero: „Bækur sem rata til lesenda." and „Tindur gefur út fjölbreytt verk fyrir unga sem eldri lesendur."
- Fuglar feature: „Íslensk náttúra í öndvegi."
- About: „Bókaútgáfan Tindur stendur að fjölbreyttri útgáfu …"
- Section headings / eyebrows: „Sögur, fróðleikur og bækur fyrir nýja lesendur.", „Í brennidepli", „Framhaldið er komið" (paraphrased from the Systur banner)
- „Systur er framhald bókarinnar Brostu." (restates the banner)

## Discrepancy to confirm

- **„Inga syngur" vs. „Inga slynga":** the brief lists *Inga syngur*, but the children's-series artwork clearly reads **INGA SLYNGA**. The page uses *Inga slynga* (what the artwork shows). Confirm with Helgi.

## Missing before a public launch

Company description · book descriptions · prices and where to buy · ISBN and publication dates · stock/availability · author and illustrator bios · translator and photographer credits · rights confirmation per asset · public-use permission for logo and covers · legal company details (kennitala, address) · privacy text / contact-form needs · domain and hosting · retailer/distributor links · full-resolution Fuglar file · which two children's books are the new ones.

## Testing

- Build: clean. No console errors (one favicon 404 + one dialog image 404 were found and fixed).
- No horizontal overflow at 320, 375, 430, 768, 1024, 1440, 1920.
- Visually checked at 1440, 1024, 768, 375, 320.
- Mobile menu: opens with focus on first link, Tab is kept inside, Escape closes and returns focus to the button, closes on link tap and when resizing to desktop.
- Book panels: open for all four books, show only title/subtitle/author/illustrator + the „Nánari bókarupplýsingar …" note; focus returns to the button on close.
- All in-page anchors resolve; `tel:+3547772777` and `mailto:helgihjojonsson@gmail.com` appear in contact + footer.
- `noindex, nofollow` meta + `robots.txt` Disallow all; no sitemap; no external requests.
- Search of the built page for prices, ISBN, dates, addresses, reviews, "kaupa"/cart: none found.
- `shasum -c originals/CHECKSUMS.txt`: all originals unchanged.
- Reduced motion: reveals, hover lifts and smooth scroll are turned off.

---

## Update 2026-11-14 – full book collection

Source: Helgi's "Tindur - textar við bækurnar.docx" (20 book texts) + 13 new cover images.

**What changed**
- `src/books.mjs` (new): all 20 books with Helgi's text, authors, translators, illustrators, author notes and a `textNotes` log of every text fix or open question. No years exist in the doc, so `year` is null for all.
- Homepage: the 4-book grid is now a full collection (4/3/2 columns) with filters (Allar / Fyrir unga lesendur / Þýddar). Every cover sits on a common baseline. Filters only use facts stated in the text.
- 20 new book pages at `/baekur/<slug>/` with the full description, credits, author note, a "details to come" note and previous/next links. These replace the old pop-up panel.
- Books without covers get a typographic "Kápa væntanleg" placeholder.
- Hero Freddi cover swapped to the newly supplied file. Hero covers, kids-series titles, Fuglar and Brostu/Systur now link to book pages.
- Fuglar feature shows Helgi's description. The Brostu/Systur copy now says "óbeint framhald" (as in Helgi's text) and credits the translation.
- Demo strip now reads "Sýnidæmi til yfirlestrar · Ekki fullbúin vefverslun" on every page.
- All asset and link paths are root-absolute (`/img/...`), which works on Netlify and on the local preview.

**Order:** see the 2026-11-15 update below.

**New originals:** `originals/kapur/*.jpg` (13 files, read-only, checksums added). The covers came in as chat attachments without original filenames, so they're named by book. The old Freddi file (1306 px) is still in `originals/` but no longer used.

**Review sheet for Helgi (Icelandic):** `YFIRFERD-HELGA.md`.

**Tested:** build OK (21 pages). 1,334 links/images checked with 0 broken. `noindex` on every page. No horizontal overflow at 320–1920 on the homepage and a book page. Filters, menu and book pages checked on desktop and at 375. All 25 homepage images load. Not committed, pushed or deployed.

---

## Update 2026-11-15 – newest books first

- Removed the "covers-pending books last" sort. The order is now the Word document's order, which runs newest to oldest.
- `books.mjs` exports `NEWEST` (the first four in the document) and `OLDER` (the last four, including Utanveltumaður), and sets `b.group`. Both lists are inferred from the document order and are waiting for Helgi to confirm them. No dates were added.
- Homepage `#baekur`: a "Nýjustu bækurnar" group of four larger horizontal cards, then "Fleiri bækur" (the other 16 in the existing grid, with the OLDER four last). The group headings are marked `data-proposed`. The filters hide a group when none of its books match.
- Book-page prev/next links follow the new order.
- Open questions: confirm the four older books; what the "swap with Veiðivinir 2" means (not applied); publication years; the four newest books still have no covers, so they show the "Kápa væntanleg" placeholder.
- Domain: still https://tindurbaekur.netlify.app/. Nothing about tindurutgafa.is has been configured.

---

## Update 2026-11-18 – launch preparation (tindurutgafa.is)

- Removed all demo content: the "Sýnidæmi til yfirlestrar · Ekki fullbúin vefverslun" strip, the "Merkja tillögur að texta" toggle and `data-proposed` marks, the "Kápa væntanleg" label on covers, the "Nánari bókarupplýsingar …" note on book pages, the order note under the filters, and demo wording in titles, descriptions and the footer. The footer now reads "© <year> Bókaútgáfan Tindur · Vefhönnun: Gardarvefur".
- Launch switch: `TINDUR_PUBLIC=1` (env). Off (the default), the build writes the noindex meta tag, a `dist/_headers` X-Robots-Tag and a robots.txt that blocks everything. On, it writes canonical and og:url for https://tindurutgafa.is, an open robots.txt and `sitemap.xml`, and no noindex. The old noindex header in `netlify.toml` was moved into the build so the switch controls everything. To launch, add `TINDUR_PUBLIC = "1"` under `[build.environment]` in netlify.toml, but only after Helgi approves.
- Domain: tindurutgafa.is already resolves to this Netlify site (checked 2026-11-18). Public launch approved; `TINDUR_PUBLIC = "1"` is set in netlify.toml.

---

## Update 2026-11-22 – TindurTV

- Source: Helgi's YouTube channel TindurTV (https://www.youtube.com/@TindurTV, id UC0day7iA-LGriGhZb3hnxPg). Verified through his playlists (BLIK ÚR BERNSKU 1–3, SORGIN GLEYMIR ENGUM, STAKIR ÞÆTTIR, STAKIR ÞÆTTIR 2026) and video descriptions ("Dagskrárgerð: Helgi Jónsson", "eftir Helga Jónsson").
- Pages: `/tv/`, `/tv/blik-ur-bernsku/`, `/tv/sorgin-gleymir-engum/`, `/tv/stakir-thaettir/`. There's a TindurTV section on the homepage (before "Um Tind") and a TindurTV item in the main and mobile menus. TV pages are in the sitemap.
- Data: `src/tv.config.mjs` lists which playlists feed each collection, plus an `exclude` list. `npm run tv:update` reads the public playlist and watch pages (no API key), keeps only playable TindurTV videos, writes `src/tv-data.json` and saves each thumbnail once to `originals/tv/<id>.jpg`. The build crops thumbnails to 16:9 and makes WebP and JPG sizes.
- Playback: the site shows a thumbnail with a play button, and nothing loads from YouTube until a visitor presses play. Videos are embedded privacy-enhanced (youtube-nocookie.com). Every video also links straight to YouTube, and the cards work as plain YouTube links without JavaScript. Clicking a card plays it in the page's player and sets `#v=<id>`, so the link can be shared.
- Display titles are the YouTube titles with the series name trimmed off (`displayTitle()`); the original is kept as `youtubeTitle`. Card text is the first paragraph of the YouTube description. Episode numbers are shown only for Sorgin gleymir engum, where the descriptions state them.
- Wording I wrote (needs Helgi's OK): "Sögur í mynd", the TindurTV intro line, and the one-line intro for each collection.

## Update 2026-11-22 – TindurTV syncs automatically
- `.github/workflows/tv-sync.yml` runs `npm run tv:update` twice a day (cron 06:23 and 18:23 UTC; GitHub often starts scheduled runs late), on manual "Run workflow", and on pushes that change the sync code. If the videos changed it checks that the site builds, commits `src/tv-data.json` plus any new thumbnails to `main` as github-actions[bot], and Netlify deploys that push. No change means no commit and no deploy.
- Helgi's part: upload to TindurTV and add the video to the right playlist. It shows on the site after the next run, usually within 12 hours.
- Safeguards (`scripts/tv-sync-lib.mjs`, tested in `scripts/tv-sync.test.mjs`, `npm test`). The tests run before every sync, against a generated fixture with relative counts; the real `src/tv-data.json` is only checked for invariants (valid, ordered, thumbnails present, round-trips unchanged), so new or removed videos never break them:
  - If a playlist page fails, the playlist's RSS feed is used to find new videos; nothing is removed from that collection in that run.
  - If YouTube cannot be read at all, the run fails (red in Actions, GitHub emails the repo owner) and nothing is written.
  - Existing videos keep their details when a watch page is blocked or rate-limited.
  - A video is removed only when it is out of all its collection's playlists (all read successfully), or YouTube says it is private or deleted. More than 3 removals in one run, or an emptied collection, aborts the run. Tick "allow_removals" on a manual run to allow a larger cleanup.
  - Video ids are validated, other channels' videos are ignored, and a video in two collections' playlists appears once (in the first collection).
  - Requests time out after 20 s and retry with backoff, including on HTTP 429 (`scripts/tv-http.mjs`). Waits YouTube asks for are capped at 30 s, and each run has a 10-minute fetch budget (`TV_TIME_BUDGET_MIN`); when it runs out, the videos not yet checked are kept as they were, nothing is removed, and the run ends with a warning well inside the job's 20-minute timeout. (A run on 2026-12-14 was cancelled by that timeout before this.)
  - A new video that YouTube says cannot be played (e.g. blocked by a copyright claim) is never added from the RSS feed.
  - Only one sync runs at a time (`concurrency`).
- Each run's result (added, removed, kept, warnings) is in the Actions run summary.
- The repo is public, so Actions minutes are free. GitHub disables schedules in public repos after 60 days without commits; the workflow's last step re-enables itself on every run to prevent that.
- Each run posts a one-line notice (counts, added/removed) on the run page, readable without signing in.
- `https://tindurutgafa.is/build.json` shows the live commit (`COMMIT_REF` from Netlify), build time and the TindurTV data date and video count.
