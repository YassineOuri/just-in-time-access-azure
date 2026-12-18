import { chromium } from "file:///C:/Users/BestLab/.claude/skills/feature-workflow/scripts/ui/node_modules/playwright/index.mjs";

const base = process.argv[2] ?? "http://localhost:5173";
const out = new URL("./after/", import.meta.url);

const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width: 1200, height: 700 } });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));

await page.goto(base);
const signIn = page.getByRole("button", { name: "Sign in" });
await signIn.waitFor();
const bridge = await page.request.get(`${base}/redirect.html`);

await page.screenshot({ path: new URL("01-signed-out.png", out).pathname.replace(/^\/([A-Z]:)/, "$1") });

const result = {
  signInVisible: await signIn.isVisible(),
  signInEnabled: await signIn.isEnabled(),
  redirectBridgeStatus: bridge.status(),
  redirectBridgeIsBridge: (await bridge.text()).includes("Processing authentication"),
  errors,
};
console.log(JSON.stringify(result, null, 2));
await browser.close();
process.exit(result.signInVisible && result.redirectBridgeStatus === 200 && result.redirectBridgeIsBridge && !errors.length ? 0 : 1);
