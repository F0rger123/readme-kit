// Renders an HTML page to a looping animated WebP (or GIF), frame by frame, so motion is perfectly smooth.
// The page must define window.seek(seconds), which draws that exact moment.
// Usage: node film.mjs <playwright-core dir> <jobs.json> [onlyName...]
// Job: { name, url, out, width, height, scale, fps, duration, quality }
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";

const [pwDir, jobsFile, ...only] = process.argv.slice(2);
const require = createRequire(path.join(path.resolve(pwDir), "package.json"));
const { chromium } = require("playwright-core");
const jobs = JSON.parse(fs.readFileSync(jobsFile, "utf8")).filter((j) => !only.length || only.includes(j.name));
const browser = await chromium.launch({ channel: "msedge" });
for (const j of jobs) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "film-"));
  const ctx = await browser.newContext({ viewport: { width: j.width, height: j.height }, deviceScaleFactor: j.scale || 2 });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log("  pageerror:", e.message.slice(0, 200)));
  await page.goto(j.url, { waitUntil: "load" });
  await page.evaluate(() => document.fonts.ready);
  const fps = j.fps || 30, total = Math.round((j.duration || 6) * fps);
  for (let i = 0; i < total; i++) {
    await page.evaluate((t) => window.seek(t), i / fps);
    await page.screenshot({ path: path.join(tmp, `${String(i).padStart(5, "0")}.png`) });
  }
  await ctx.close();
  fs.mkdirSync(path.dirname(j.out), { recursive: true });
  const input = ["-y", "-v", "error", "-framerate", String(fps), "-i", path.join(tmp, "%05d.png")];
  if (j.out.endsWith(".gif")) execFileSync("ffmpeg", [...input, "-vf", "split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=sierra2_4a", "-loop", "0", j.out]);
  else execFileSync("ffmpeg", [...input, "-c:v", "libwebp_anim", "-lossless", "0", "-quality", String(j.quality || 80), "-compression_level", "5", "-loop", "0", j.out]);
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`ok   ${j.name} -> ${j.out} (${total} frames, ${(fs.statSync(j.out).size / 1e6).toFixed(2)} MB)`);
}
await browser.close();
