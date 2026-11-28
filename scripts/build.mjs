// build.mjs
// ---------------------------------------------------------------------
// Builds the publishable site into _site/ from src/.
//
//   npm run build      -> writes _site/
//   npm run preview    -> serves _site/ at localhost:3000
//
// Runs automatically on GitHub (.github/workflows/deploy.yml) on every
// push to main, including commits made through Pages CMS.
//
// What it does:
//   1. Copies src/ -> _site/ (skipping full-size originals)
//   2. Reads src/content/gallery.json
//   3. Any gallery photo that is a JPG/PNG (e.g. uploaded through the CMS)
//      is resized to 2000px wide, converted to WebP, and has its EXIF/GPS
//      data stripped. The original upload is NOT published.
//   4. Fails the build if the gallery points at a file that doesn't exist,
//      so a broken image can never go live.
// ---------------------------------------------------------------------

import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const SRC = "src";
const OUT = "_site";
const GALLERY = "content/gallery.json";

const WIDTH = 2000;
const QUALITY = 82;

// Never publish these folders
const SKIP_DIRS = new Set([path.join(SRC, "assets", "img-original")]);

// --- 1. Fresh copy of src -> _site ------------------------------------

fs.rmSync(OUT, { recursive: true, force: true });
fs.cpSync(SRC, OUT, {
  recursive: true,
  filter: (p) => !SKIP_DIRS.has(path.normalize(p)),
});

// --- 2. Read the gallery ----------------------------------------------

const galleryPath = path.join(SRC, GALLERY);
const photos = JSON.parse(fs.readFileSync(galleryPath, "utf8"));
if (!Array.isArray(photos)) throw new Error(`${galleryPath} must be a JSON array`);

// "/assets/img/x.jpg" or "./assets/img/x.jpg" -> "assets/img/x.jpg"
const rel = (p) => String(p).replace(/^\.?\/+/, "");

const missing = [];
const out = [];

for (const [i, photo] of photos.entries()) {
  if (!photo || !photo.image) {
    console.warn(`  skipping entry ${i + 1}: no image set`);
    continue;
  }

  const imgRel = rel(photo.image);
  const srcFile = path.join(SRC, imgRel);

  if (!fs.existsSync(srcFile)) {
    missing.push(photo.image);
    continue;
  }

  // --- 3. Convert JPG/PNG uploads to web-sized WebP -------------------
  if (/\.(jpe?g|png)$/i.test(imgRel)) {
    const webpRel = imgRel.replace(/\.(jpe?g|png)$/i, ".webp");
    const webpOut = path.join(OUT, webpRel);

    await sharp(srcFile)
      .rotate() // respect camera orientation before metadata is dropped
      .resize({ width: WIDTH, withoutEnlargement: true })
      .webp({ quality: QUALITY }) // sharp drops EXIF/GPS by default
      .toFile(webpOut);

    console.log(`  converted ${imgRel} -> ${webpRel}`);
    out.push({ ...photo, image: "/" + webpRel.split(path.sep).join("/") });
  } else {
    out.push({ ...photo, image: "/" + imgRel.split(path.sep).join("/") });
  }
}

if (missing.length) {
  throw new Error(
    `Gallery points at ${missing.length} file(s) that don't exist:\n  ` + missing.join("\n  ")
  );
}

// Don't publish full-size JPG/PNG uploads (converted ones, or ones not in the gallery)
const imgOut = path.join(OUT, "assets", "img");
for (const f of fs.existsSync(imgOut) ? fs.readdirSync(imgOut) : []) {
  if (/\.(jpe?g|png)$/i.test(f)) fs.rmSync(path.join(imgOut, f), { force: true });
}

fs.writeFileSync(path.join(OUT, GALLERY), JSON.stringify(out, null, 2));

console.log(`Built ${OUT}/ with ${out.length} gallery photo(s).`);
