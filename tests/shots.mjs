import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";

const OUT = path.resolve("public");
fs.mkdirSync(OUT, { recursive: true });

const views = process.argv[2] ? [process.argv[2]] : ["dashboard", "preflop", "postflop", "ranges", "stats"];

const browser = await chromium.launch({
  channel: "chrome",
  args: ["--no-sandbox", "--disable-gpu"],
});
const page = await browser.newPage({ viewport: { width: 1600, height: 1200 } });
const errors = [];
page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
page.on("console", (m) => {
  if (m.type() === "error") errors.push(`console: ${m.text()}`);
});

for (const view of views) {
  await page.goto(`http://127.0.0.1:4173/#${view}`, { waitUntil: "networkidle" });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: path.join(OUT, `view-${view}.png`), fullPage: true });
  console.log(`captured ${view}`);
}

await browser.close();
if (errors.length) {
  console.log("PAGE ERRORS:");
  for (const e of errors) console.log(" -", e);
  process.exitCode = 1;
} else {
  console.log("no page errors");
}
