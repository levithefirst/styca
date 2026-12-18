import { expect, test } from "@playwright/test";
import fs from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const axeSource = fs.readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");

const PAGES = ["/", "/judges", "/try", "/proof", "/docs", "/privacy"];

// axe is injected as an inline script, which the site policy rightly blocks; bypass it for the audit only
test.use({ bypassCSP: true });

type AxeResult = { violations: { id: string; impact: string | null; help: string; nodes: { target: unknown[]; html: string }[] }[] };

for (const theme of ["light", "dark"] as const) {
  for (const path of PAGES) {
    test(`axe: no serious or critical violations on ${path} (${theme})`, async ({ page }) => {
      await page.addInitScript((t) => {
        try {
          localStorage.setItem("styca-theme", t);
        } catch {
          // ignore
        }
      }, theme);
      await page.goto(path);
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      if (path === "/judges") await page.locator("#pay-invoice summary").click();
      await page.waitForTimeout(600);
      await page.addScriptTag({ content: axeSource });
      const result = (await page.evaluate(() => (window as unknown as { axe: { run: () => Promise<unknown> } }).axe.run())) as AxeResult;
      const bad = result.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
      expect(
        bad.map((v) => `${v.id} (${v.impact}): ${v.help} :: ${v.nodes.slice(0, 3).map((n) => n.html.slice(0, 120)).join(" | ")}`),
      ).toEqual([]);
    });
  }
}
