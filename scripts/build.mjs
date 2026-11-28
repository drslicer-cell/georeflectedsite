// build.mjs
// ---------------------------------------------------------------------
// Builds the publishable site into _site/ from src/.
//
//   npm run build      -> writes _site/
//   npm run serve      -> builds, then serves _site/ at localhost:3000
//
// Runs automatically on GitHub (.github/workflows/deploy.yml) on every
// push to main, including commits made through Pages CMS.
//
// What it does:
//   1. Copies src/ -> _site/ (skipping full-size originals)
//   2. Gallery (src/content/gallery.json): any JPG/PNG photo (e.g. uploaded
//      through the CMS) is resized to 2400px wide, converted to WebP, and
//      has its EXIF/GPS data stripped. The full-size upload is NOT published.
//      WebPs wider than 2400px are published as a 2400px copy too.
//   3. Site settings (src/content/site.json): fills the {{ placeholders }}
//      in index.html - logo, contact links, page title, share preview, etc.
//   4. Fails the build if anything points at a file that doesn't exist,
//      so a broken image can never go live.
// ---------------------------------------------------------------------

import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const SRC = "src";
const OUT = "_site";

// Largest size any gallery photo is published at (sharp enough for a
// high-res laptop screen); smaller copies are made for smaller screens.
const WIDTH = 2400;
const QUALITY = 80;

// Never publish these folders
const SKIP_DIRS = new Set([path.join(SRC, "assets", "img-original")]);

const readJson = (p) => JSON.parse(fs.readFileSync(p, "utf8"));

// "/assets/img/x.jpg" or "./assets/img/x.jpg" -> "assets/img/x.jpg"
const rel = (p) => String(p).replace(/^\.?\/+/, "");
const webPath = (r) => "/" + r.split(path.sep).join("/");

const missing = [];

// --- 1. Fresh copy of src -> _site ------------------------------------

fs.rmSync(OUT, { recursive: true, force: true });
fs.cpSync(SRC, OUT, {
  recursive: true,
  filter: (p) => !SKIP_DIRS.has(path.normalize(p)),
});

// --- 2. Gallery ---------------------------------------------------------

const photos = readJson(path.join(SRC, "content", "gallery.json"));
if (!Array.isArray(photos)) throw new Error("src/content/gallery.json must be a JSON array");

const galleryOut = [];

for (const [i, photo] of photos.entries()) {
  if (!photo || !photo.image) {
    console.warn(`  skipping gallery entry ${i + 1}: no image set`);
    continue;
  }

  const imgRel = rel(photo.image);
  const srcFile = path.join(SRC, imgRel);

  if (!fs.existsSync(srcFile)) {
    missing.push(`gallery: ${photo.image}`);
    continue;
  }

  if (/\.(jpe?g|png)$/i.test(imgRel)) {
    const webpRel = imgRel.replace(/\.(jpe?g|png)$/i, ".webp");

    await sharp(srcFile)
      .rotate() // respect camera orientation before metadata is dropped
      .resize({ width: WIDTH, withoutEnlargement: true })
      .webp({ quality: QUALITY }) // sharp drops EXIF/GPS by default
      .toFile(path.join(OUT, webpRel));

    console.log(`  converted ${imgRel} -> ${webpRel}`);
    galleryOut.push({ ...photo, image: webPath(webpRel) });
  } else {
    // Already WebP - but older photos went in at full camera size (up to
    // 6000px / 10 MB). Publish a capped copy; the repo file is left alone.
    const { width } = await sharp(srcFile).metadata();
    if (width > WIDTH) {
      const buf = await sharp(srcFile)
        .rotate()
        .resize({ width: WIDTH })
        .webp({ quality: QUALITY })
        .toBuffer();
      fs.writeFileSync(path.join(OUT, imgRel), buf);
      console.log(`  shrank ${imgRel} (${width}px -> ${WIDTH}px)`);
    }
    galleryOut.push({ ...photo, image: webPath(imgRel) });
  }
}

// Size + tiny blurred placeholder for each photo, so the page can reserve
// the right space before the photo loads (no jumping) and show a blurred
// preview in the meantime.
//
// Also makes smaller copies (e.g. photo-800w.webp) so phones don't download
// desktop-sized files; the page picks the right one via srcset.
const VARIANT_WIDTHS = [800, 1200, 1600, 2000];

for (const photo of galleryOut) {
  const imgRel = rel(photo.image);
  const file = path.join(OUT, imgRel);
  const { width, height } = await sharp(file).metadata();
  const tiny = await sharp(file).resize(24).webp({ quality: 50 }).toBuffer();
  photo.width = width;
  photo.height = height;
  photo.placeholder = `data:image/webp;base64,${tiny.toString("base64")}`;

  const srcset = [];
  for (const w of VARIANT_WIDTHS) {
    if (w >= width) break;
    const vRel = imgRel.replace(/\.webp$/i, `-${w}w.webp`);
    await sharp(file).resize(w).webp({ quality: 80 }).toFile(path.join(OUT, vRel));
    srcset.push(`${webPath(vRel)} ${w}w`);
  }
  srcset.push(`${webPath(imgRel)} ${width}w`);
  photo.srcset = srcset.join(", ");
}

fs.writeFileSync(path.join(OUT, "content", "gallery.json"), JSON.stringify(galleryOut, null, 2));

// --- 3. Site settings -> index.html -----------------------------------

const site = readJson(path.join(SRC, "content", "site.json"));
const branding = site.branding || {};
const sharing = site.sharing || {};
const enquire = site.enquire || {};

const siteUrl = fs.existsSync(path.join(SRC, "CNAME"))
  ? "https://" + fs.readFileSync(path.join(SRC, "CNAME"), "utf8").trim()
  : "";

// Site images referenced by settings - checked, and never deleted below
const keep = new Set();
function siteImage(label, p) {
  if (!p) {
    missing.push(`site settings: ${label} is empty`);
    return "";
  }
  const r = rel(p);
  if (!fs.existsSync(path.join(SRC, r))) missing.push(`site settings: ${label} -> ${p}`);
  keep.add(path.join(OUT, r));
  return webPath(r);
}

const MIME = { png: "image/png", jpeg: "image/jpeg", jpg: "image/jpeg", webp: "image/webp", gif: "image/gif", svg: "image/svg+xml", ico: "image/x-icon" };
const mimeOf = (p) => MIME[path.extname(p).slice(1).toLowerCase()] || "image/png";

let logo = siteImage("Logo", branding.logo);

// Logo: shown at 100px, so publish a 200px WebP (sharp on high-res screens)
// instead of whatever size was uploaded. SVGs are already tiny - left as-is.
if (logo && !/\.svg$/i.test(logo) && fs.existsSync(path.join(SRC, rel(logo)))) {
  const outRel = "assets/logo-200.webp";
  await sharp(path.join(SRC, rel(logo)))
    .resize({ width: 200, height: 200, fit: "inside", withoutEnlargement: true })
    .webp({ quality: 90 })
    .toFile(path.join(OUT, outRel));
  logo = webPath(outRel);
}
const favicon = siteImage("Favicon", branding.favicon);
const shareImage = siteImage("Share image", sharing.share_image);
let aboutPhoto = enquire.about_photo ? siteImage("Enquire photo", enquire.about_photo) : "";

// Enquire photo: published as a 1000px WebP (EXIF stripped) whatever was uploaded
if (aboutPhoto && fs.existsSync(path.join(SRC, rel(aboutPhoto)))) {
  const outRel = "assets/enquire-photo.webp";
  await sharp(path.join(SRC, rel(aboutPhoto)))
    .rotate()
    .resize({ width: 1000, withoutEnlargement: true })
    .webp({ quality: 80 })
    .toFile(path.join(OUT, outRel));
  aboutPhoto = webPath(outRel);
}

let shareMeta = { width: "", height: "" };
if (shareImage && fs.existsSync(path.join(SRC, rel(shareImage)))) {
  shareMeta = await sharp(path.join(SRC, rel(shareImage))).metadata();
}

// Background colour: hex (#f7f5ef) or a plain colour name - nothing that
// could break out of the style attribute.
const bg = String(branding.background_color || "#f7f5ef").trim();
if (!/^(#[0-9a-f]{3,8}|[a-z]+)$/i.test(bg)) {
  throw new Error(`Background colour "${bg}" isn't valid - use a hex code like #f7f5ef`);
}

const esc = (s) =>
  String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const vars = {
  site_url: siteUrl,
  site_name: branding.site_name || "",
  logo,
  favicon,
  favicon_type: mimeOf(favicon),
  background_color: bg,
  page_title: sharing.page_title || branding.site_name || "",
  share_title: sharing.share_title || sharing.page_title || "",
  share_description: sharing.share_description || "",
  share_image_url: siteUrl + shareImage,
  share_image_type: mimeOf(shareImage),
  share_image_width: shareMeta.width ?? "",
  share_image_height: shareMeta.height ?? "",
  share_image_alt: sharing.share_image_alt || "",
  enquire_label: enquire.button_label || "Enquire",
  enquire_heading: enquire.heading || "Get in touch",
};

// Enquire panel links (Site settings -> Contact links), as big buttons with
// the address shown. The first email link is the highlighted (primary) one.
let primaryDone = false;
function enquireLinkHtml(l) {
  const value = String(l.value || "").trim();
  const label = String(l.label || value).trim();
  if (!label || !value) return "";

  let href;
  let name = label;
  let shown;
  const external = l.type !== "email" && l.type !== "phone";
  if (l.type === "email") {
    const subject = String(l.email_subject || "").trim();
    href = `mailto:${value}` + (subject ? `?subject=${encodeURIComponent(subject)}` : "");
    shown = value;
  } else if (l.type === "phone") {
    href = `tel:${value.replace(/[^\d+]/g, "")}`;
    // Label is usually the number itself: show "Phone  07917 401989"
    name = "Phone";
    shown = /\d/.test(label) ? label : value;
  } else {
    href = /^https?:\/\//i.test(value) ? value : `https://${value}`;
    shown = value.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, "").split(/[/?]/)[0];
  }
  const primary = l.type === "email" && !primaryDone;
  if (primary) primaryDone = true;
  return (
    `<a class="enq-link${primary ? " enq-link--primary" : ""}" href="${esc(href)}"` +
    (external ? ` target="_blank" rel="noreferrer"` : "") +
    `><span>${esc(name)}</span><span class="enq-val">${esc(shown)}${external ? " ↗" : ""}</span></a>`
  );
}
// Direct contact first (email, then phone), then social links - each in CMS order
const contactRank = { email: 0, phone: 1 };
const enquireLinks = [...(site.links || [])]
  .map((l, i) => ({ l, i }))
  .sort((a, b) => (contactRank[a.l.type] ?? 2) - (contactRank[b.l.type] ?? 2) || a.i - b.i)
  .map(({ l }) => enquireLinkHtml(l))
  .filter(Boolean);

// About text: blank line = new paragraph, single line break = <br>
const aboutText = String(enquire.about_text || "").trim();
const aboutHtml = aboutText
  ? `<div class="enq-about">` +
    aboutText
      .split(/\n\s*\n/)
      .map((p) => `<p>${esc(p.trim()).replace(/\n/g, "<br>")}</p>`)
      .join("") +
    `</div>`
  : "";

const tagline = String(branding.tagline || "").trim();

const raw = {
  enquire_links: enquireLinks.join("\n          "),
  about_html: aboutHtml,
  about_photo_html: aboutPhoto
    ? `<img class="enq-photo" src="${esc(aboutPhoto)}" alt="${esc(branding.site_name || "")}" decoding="async" />`
    : "",
  tagline_html: tagline ? `<span class="brand-tag">${esc(tagline)}</span>` : "",
  gallery_shuffle: JSON.stringify(site.gallery?.shuffle !== false),
};

const indexPath = path.join(OUT, "index.html");
let html = fs.readFileSync(indexPath, "utf8");

const unknown = new Set();
html = html
  .replace(/\{\{\{\s*(\w+)\s*\}\}\}/g, (m, k) => (k in raw ? raw[k] : (unknown.add(k), m)))
  .replace(/\{\{\s*(\w+)\s*\}\}/g, (m, k) => (k in vars ? esc(vars[k]) : (unknown.add(k), m)));

if (unknown.size) throw new Error(`index.html uses unknown placeholder(s): ${[...unknown].join(", ")}`);

fs.writeFileSync(indexPath, html);

// --- 4. Checks + cleanup ------------------------------------------------

if (missing.length) {
  throw new Error(`Missing file(s) - nothing was published:\n  ` + missing.join("\n  "));
}

// Don't publish full-size JPG/PNG gallery uploads (converted ones, or ones
// not in the gallery) - unless site settings use them (e.g. share image).
const imgOut = path.join(OUT, "assets", "img");
for (const f of fs.existsSync(imgOut) ? fs.readdirSync(imgOut) : []) {
  const p = path.join(imgOut, f);
  if (/\.(jpe?g|png)$/i.test(f) && !keep.has(p)) fs.rmSync(p, { force: true });
}

console.log(`Built ${OUT}/ with ${galleryOut.length} gallery photo(s) and ${enquireLinks.length} contact link(s).`);
