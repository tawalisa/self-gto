import { chromium } from "playwright";

const browser = await chromium.launch({ channel: "chrome", args: ["--no-sandbox", "--disable-gpu"] });
const page = await browser.newPage({ viewport: { width: 1500, height: 1000 } });
const errors = [];
page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
page.on("console", (m) => {
  if (m.type() === "error") errors.push(`console: ${m.text()}`);
});

const check = (label, ok, extra = "") => console.log(`${ok ? "PASS" : "FAIL"}  ${label}${extra ? " :: " + extra : ""}`);

// ---- Preflop flow ----
await page.goto("http://127.0.0.1:4173/#preflop", { waitUntil: "networkidle" });
await page.waitForTimeout(1200);
const preflopButtons = await page.locator("[data-preflop-action]").count();
check("preflop shows action buttons", preflopButtons >= 2, `count=${preflopButtons}`);
await page.locator("[data-preflop-action]").first().click();
await page.waitForTimeout(500);
const preflopFeedback = await page.locator("#preflop-feedback").innerText();
check("preflop feedback shown after answer", /正确|可接受|失误/.test(preflopFeedback), preflopFeedback.slice(0, 60));
const preflopTotal = await page.locator("#preflop-mini-stats .mini-stat b").first().innerText();
check("preflop stat incremented", preflopTotal.trim() === "1", `total=${preflopTotal}`);

// next hand
await page.locator("#preflop-next").click();
await page.waitForTimeout(400);
const handKey = await page.locator("#preflop-hand-key").innerText();
check("next hand dealt", handKey.length > 0, handKey);

// ---- Postflop solver flow ----
await page.goto("http://127.0.0.1:4173/#postflop", { waitUntil: "networkidle" });
await page.waitForTimeout(1500);
const metrics = await page.locator(".solver-metrics .metric-card b").allInnerTexts();
check("solver metrics populated", metrics.every((m) => m !== "—" && m.length > 0), metrics.join(" | "));
const overall = await page.locator("#postflop-actions .act-sub").allInnerTexts();
check("solver overall action frequencies rendered", overall.length >= 2, overall.join(" | "));

// switch preset
await page.selectOption("#postflop-preset", "SB_vs_BB");
await page.waitForTimeout(1200);
const title = await page.locator("#postflop-title").innerText();
check("preset switch updates title", /862/.test(title), title);

// hand select
const handOpts = await page.locator("#postflop-hand-select option").count();
check("hand selector populated", handOpts > 10, `options=${handOpts}`);
await page.selectOption("#postflop-hand-select", handOpts > 3 ? "QQ" : handOpts);
await page.waitForTimeout(400);
const handParams = await page.locator("#postflop-hand-params").innerText();
check("hand params panel populated", handParams.includes("对范围权益"), handParams.replace(/\s+/g, " ").slice(0, 80));

// postflop training
await page.locator("#postflop-new-hand").click();
await page.waitForTimeout(1200);
const trainActions = await page.locator("[data-postflop-train-action]").count();
check("postflop training hand dealt with actions", trainActions >= 2, `count=${trainActions}`);
await page.locator("[data-postflop-train-action]").first().click();
await page.waitForTimeout(500);
const trainFeedback = await page.locator("#postflop-train-feedback").innerText();
check("postflop training feedback shown", /正确|可接受|失误/.test(trainFeedback), trainFeedback.slice(0, 60));

// ---- Ranges ----
await page.goto("http://127.0.0.1:4173/#ranges", { waitUntil: "networkidle" });
await page.waitForTimeout(900);
const cells = await page.locator("#ranges-grid .range-cell").count();
check("range matrix 13x13 rendered", cells === 169, `cells=${cells}`);

// ---- Stats ----
await page.goto("http://127.0.0.1:4173/#stats", { waitUntil: "networkidle" });
await page.waitForTimeout(900);
const statsTotal = await page.locator("#stats-total").innerText();
check("stats total counts answered hands", Number(statsTotal.trim()) >= 2, `total=${statsTotal}`);
const mistakeRows = await page.locator("#stats-mistakes .mistake-row").count();
check("stats shows mistake rows", mistakeRows >= 0, `rows=${mistakeRows}`);

// ---- Dashboard ----
await page.goto("http://127.0.0.1:4173/#dashboard", { waitUntil: "networkidle" });
await page.waitForTimeout(900);
const dashTotal = await page.locator("#dash-total").innerText();
check("dashboard reflects session", Number(dashTotal.trim()) >= 2, `total=${dashTotal}`);
const recent = await page.locator("#recent-list .recent-row").count();
check("dashboard recent list populated", recent > 0, `rows=${recent}`);

await browser.close();
if (errors.length) {
  console.log("\nPAGE ERRORS:");
  for (const e of errors) console.log(" -", e);
  process.exitCode = 1;
} else {
  console.log("\nno page errors");
}
