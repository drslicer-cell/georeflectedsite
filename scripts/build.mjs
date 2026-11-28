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
//      through the CMS) is resized to 2000px wide, converted to WebP, and
//      has its EXIF/GPS data stripped. The full-size upload is NOT published.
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

const WIDTH = 2000;
const QUALITY = 82;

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
    galleryOut.push({ ...photo, image: webPath(imgRel) });
  }
}

fs.writeFileSync(path.join(OUT, "content", "gallery.json"), JSON.stringify(galleryOut, null, 2));

// --- 3. Site settings -> index.html -----------------------------------

const site = readJson(path.join(SRC, "content", "site.json"));
const branding = site.branding || {};
const sharing = site.sharing || {};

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

const logo = siteImage("Logo", branding.logo);
const textLogo = siteImage("Text logo", branding.text_logo);
const favicon = siteImage("Favicon", branding.favicon);
const shareImage = siteImage("Share image", sharing.share_image);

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

const LINK_CLASS = "block px-4 py-3 text-sm text-white/90 hover:bg-white/10";

function linkHtml(l) {
  const label = String(l.label || l.value || "").trim();
  const value = String(l.value || "").trim();
  if (!label || !value) return "";

  let href;
  let external = false;
  switch (l.type) {
    case "email": {
      const subject = String(l.email_subject || "").trim();
      href = `mailto:${value}` + (subject ? `?subject=${encodeURIComponent(subject)}` : "");
      break;
    }
    case "phone":
      href = `tel:${value.replace(/[^\d+]/g, "")}`;
      break;
    default:
      href = /^https?:\/\//i.test(value) ? value : `https://${value}`;
      external = true;
  }

  return (
    `<a class="${LINK_CLASS}" role="menuitem" href="${esc(href)}"` +
    (external ? ` target="_blank" rel="noreferrer"` : "") +
    `>${esc(label)}</a>`
  );
}

const vars = {
  site_url: siteUrl,
  site_name: branding.site_name || "",
  logo,
  text_logo: textLogo,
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
};

const menuLinks = (site.links || []).map(linkHtml).filter(Boolean);

const raw = {
  menu_links: menuLinks.join("\n        "),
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

console.log(`Built ${OUT}/ with ${galleryOut.length} gallery photo(s) and ${menuLinks.length} menu link(s).`);
