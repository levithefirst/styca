// Renders the PNG icons and the 1200x630 share image into web/public.
// Run: node scripts/brand/render.mjs
import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../..");
const out = path.join(root, "web/public");
const font = fs.readFileSync(path.join(root, "node_modules/@fontsource-variable/fraunces/files/fraunces-latin-wght-normal.woff2")).toString("base64");
const svg = fs.readFileSync(path.join(out, "favicon.svg"), "utf8");
const css = `@font-face{font-family:F;src:url(data:font/woff2;base64,${font}) format("woff2");font-weight:100 900}
*{margin:0;box-sizing:border-box}body{background:#FBF8F1;color:#14213D;font-family:system-ui,sans-serif}`;

const og = `<!doctype html><style>${css}
.wrap{width:1200px;height:630px;padding:72px 80px;display:grid;grid-template-columns:1.35fr 1fr;gap:56px;align-items:center}
h1{font-family:F;font-weight:600;font-size:66px;line-height:1.04;letter-spacing:-.01em}
h1 span{color:#0B6B45}.mark{font-family:F;font-weight:600;font-size:40px;margin-bottom:34px}.mark i{color:#0B6B45;font-style:normal}
p.sub{margin-top:24px;font-size:26px;color:#4B5563}
.r{background:#fff;border:1px solid #E4DED0;border-top:6px solid #0B6B45;border-radius:14px;padding:32px}
.r .k{color:#0B6B45;font-weight:700;font-size:22px}.r .a{font-family:F;font-weight:600;font-size:76px;margin:10px 0 4px;font-variant-numeric:tabular-nums}
.r dl{display:grid;grid-template-columns:1fr auto;gap:8px;font-size:21px;margin-top:18px}.r dt{color:#4B5563}.r dd{font-weight:700}
</style><div class="wrap"><div><div class="mark">styca<i>.</i></div>
<h1>Get paid for every hour you work, <span>the moment it ends.</span></h1>
<p class="sub">Real Fiber Network payments on CKB testnet.</p></div>
<div class="r"><div class="k">&#10003; Paid, hour 1</div><div class="a">$18.00</div><div style="color:#4B5563;font-size:20px">demo pay at Maya's Cafe</div>
<dl><dt>Fee</dt><dd>$0.00</dd><dt>Paid after the hour</dt><dd>&lt; 1 second</dd></dl></div></div>`;

const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 1 });
await page.setViewportSize({ width: 1200, height: 630 });
await page.setContent(og);
await page.evaluate(() => document.fonts.ready);
await page.screenshot({ path: path.join(out, "og.png") });
for (const [name, size] of [["favicon-32.png", 32], ["apple-touch-icon.png", 180], ["icon-192.png", 192], ["icon-512.png", 512]]) {
  await page.setViewportSize({ width: size, height: size });
  const pad = name === "apple-touch-icon.png" ? "" : "";
  await page.setContent(`<style>*{margin:0}svg{width:${size}px;height:${size}px;display:block}</style>${pad}${svg}`);
  await page.screenshot({ path: path.join(out, name), omitBackground: true });
}
await browser.close();
console.log("rendered icons and og.png");
