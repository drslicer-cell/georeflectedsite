# georeflected.com

Personal event photography portfolio. Plain HTML + Tailwind, no framework.
Hosted on GitHub Pages, edited through [Pages CMS](https://pagescms.org).

---

## The short version

**Editing the site — the easy way (Pages CMS):**

1. Go to https://app.pagescms.org, sign in with GitHub, open `georeflectedsite`
2. Edit, then **Save**:
   - **Gallery** — add/remove photos (upload full-size JPGs), add descriptions
   - **Site settings** — logo, text logo, browser icon, background colour,
     menu links (social / email / phone), page title, link-preview title,
     description and image, shuffle on/off
3. Wait a minute or two, then hard-refresh georeflected.com (Ctrl+Shift+R)

Saving in the CMS commits to `main` on GitHub. That triggers the deploy
workflow, which resizes/converts any JPGs to WebP and publishes the site.
You can watch it in the repo's **Actions** tab.

**Working locally:**

```powershell
cd C:\Users\DrSli\GeoReflectedSite

git pull                                                 # pick up anything edited in the CMS
.\scripts\add-photos.ps1 -From "C:\path\to\new-photos"   # optional: add photos locally instead
npm run serve                                            # check it at localhost:3000
.\scripts\deploy.ps1 -Message "Added new photos"         # pull, test-build, commit, push, verify
```

---

## How this is put together

| Path | What it is |
|---|---|
| `src/` | **The source. Edit here.** |
| `src/content/gallery.json` | **The list of photos in the gallery.** Edited by the CMS. |
| `src/content/site.json` | **Logos, menu links, titles, share preview.** Edited by the CMS. |
| `src/assets/img/` | Gallery images (and CMS uploads) |
| `src/assets/img-original/` | Full-size JPG originals. Never published. |
| `.pages.yml` | Pages CMS config — what the CMS lets you edit |
| `.github/workflows/deploy.yml` | Builds and deploys the site on every push to `main` |
| `scripts/build.mjs` | The build: copies `src` → `_site`, converts JPG/PNG gallery photos to WebP |
| `scripts/` | Helper scripts |
| `docs/` | **Old.** What Pages used to publish. Delete once the Actions deploy is confirmed working. |
| `dist/` | Leftover from an earlier setup. Unused. |

- Repo: https://github.com/drslicer-cell/georeflectedsite
- Pages source: **GitHub Actions** (Settings → Pages → Build and deployment)

### npm scripts

| Command | Does |
|---|---|
| `npm run serve` | Builds, then previews the site at localhost:3000 — exactly what will go live. Re-run after editing. |
| `npm run build` | Builds the publishable site into `_site/` (what GitHub runs) |
| `npm run dev` | Tailwind watch mode — rebuilds `src/output.css` as you edit. Runs until Ctrl+C. |

The build does **not** rebuild Tailwind — `src/output.css` is committed as-is.
If you change Tailwind classes in the HTML, rebuild it yourself and commit it:

```powershell
npx @tailwindcss/cli -i ./src/input.css -o ./src/output.css
```

Adding photos (via CMS or script) doesn't need this.

---

## How the gallery works

`src/index.html` loads `content/gallery.json` and shows every photo in it.
Each entry is:

```json
{ "image": "/assets/img/some-photo.webp", "alt": "Optional description" }
```

- **Order doesn't matter** — `SHUFFLE = true`, so it reorders on every page load.
- **Filenames don't matter** — there's no numbering any more.
- **Removing an entry hides the photo** but leaves the file in `src/assets/img`.
  Delete the file too (CMS → Media) if you want it gone from the repo.
- **JPG/PNG uploads are fine** — the build turns them into 2000px WebP with
  EXIF/GPS stripped, and the full-size upload is not published.
- **A missing file fails the build** instead of showing a broken image, so
  the site stays on the last good version. Check the Actions tab if a change
  doesn't appear.

---

## Things that have gone wrong before

**The push didn't land.** A commit can succeed while the push quietly fails.
After pushing, `git status` must say *"up to date with origin/main"*.
`deploy.ps1` checks this automatically.

**Local copy behind the CMS.** CMS edits go straight to GitHub. If you then
push from your PC without pulling, the push is rejected. `git pull` first
(`deploy.ps1` does this for you).

**Is the live site actually running my code?** Open
https://georeflected.com/content/gallery.json — it should list the photos you
expect. If not, check the latest run in the Actions tab, then try a private
window.

**Originals in the repo are public.** The site no longer serves
`img-original/` or full-size uploads, but if the GitHub repo is public, anyone
can still download them from GitHub itself — with their EXIF/GPS data.
Make the repo private, or strip GPS before uploading, if that matters.
(Pages on a private repo needs a paid GitHub plan.)

---

## How site settings work

`src/index.html` is a template: things like `{{ logo }}` and
`{{{ menu_links }}}` are placeholders that `scripts/build.mjs` fills in from
`src/content/site.json`. This happens at build time (not in the browser) so
that WhatsApp/Facebook/Google, which don't run JavaScript, see the real
title, description and preview image.

That's why opening `src/index.html` directly, or serving `src/`, shows raw
`{{ }}` — always preview with `npm run serve`.

To make something new editable: add a field to `.pages.yml`, a value to
`site.json`, a `{{ placeholder }}` in `index.html`, and a matching entry in
`vars` in `build.mjs`. The build fails on a placeholder it doesn't know.

The build also fails (and the live site stays as it was) if a logo or image
points at a missing file, or the background colour isn't a valid colour.

---

## Gallery config

Top of the `<script>` block in `src/index.html`:

```js
const GALLERY_URL = "./content/gallery.json";
const SHUFFLE = {{{ gallery_shuffle }}};  // set in Site settings
const MOBILE_FADE_COUNT = 6;   // fade-in applies to the first N images on mobile
```

Desktop and mobile take completely different code paths — desktop builds a
looping snap-scroller with three cloned sets, mobile builds a simple vertical
feed. Test both; a change to one often doesn't affect the other.
