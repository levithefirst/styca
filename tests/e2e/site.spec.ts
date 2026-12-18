import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

const PAGES = ["/", "/judges", "/try", "/proof", "/docs", "/privacy", "/terms"];

async function noHorizontalScroll(page: Page) {
  const { sw, vw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, vw: window.innerWidth }));
  expect(sw).toBeLessThanOrEqual(vw);
}

for (const path of PAGES) {
  test(`${path} renders with one h1, a title, no console errors and no sideways scroll`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    const res = await page.goto(path);
    expect(res?.status()).toBe(200);
    await expect(page.locator("h1")).toHaveCount(1);
    await expect(page).toHaveTitle(/Styca/);
    await page.waitForTimeout(500);
    await noHorizontalScroll(page);
    // tap targets: every visible button is at least 44 px tall
    for (const b of await page.locator("main button:visible").all()) {
      const box = await b.boundingBox();
      if (box) expect(box.height, await b.innerText()).toBeGreaterThanOrEqual(44);
    }
    expect(errors).toEqual([]);
  });
}

test("landing passes the 5 second test", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Paid the moment each hour ends. No fees.");
  await expect(page.getByText(/Workers pay \$0\.00, not the \$2\.99 to \$4\.99 per cash-out/)).toBeInViewport();
  // the live payout card shows a real receipt or an honest empty state, never a made up one
  await expect(page.getByRole("region", { name: /Hour \d+ paid|Waiting for the first paycheck/ })).toBeVisible();
  const cta = page.getByRole("link", { name: "Watch a live paycheck" }).first();
  await expect(cta).toBeInViewport();
  await expect(page.getByRole("link", { name: "See every receipt" })).toBeVisible();
  await cta.click();
  await expect(page).toHaveURL(/\/judges$/);
});

test("unknown pages return 404 with a way back", async ({ page }) => {
  const res = await page.goto("/nothing-here");
  expect(res?.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "This page clocked out." })).toBeVisible();
  await page.getByRole("link", { name: "Go home" }).click();
  await expect(page).toHaveURL(/\/$/);
});

test("proof exports CSV and JSON", async ({ request }) => {
  const csv = await request.get("/api/proof.csv");
  expect(csv.status()).toBe(200);
  expect(csv.headers()["content-type"]).toContain("text/csv");
  expect((await csv.text()).split("\n")[0]).toContain("payment_hash");
  const json = await request.get("/api/proof.json");
  expect(json.status()).toBe(200);
  const body = await json.json();
  expect(body.network).toContain("testnet");
  expect(Array.isArray(body.payments)).toBe(true);
});

test("health reports both nodes and the channel", async ({ request }) => {
  const h = await (await request.get("/healthz")).json();
  expect(h.ok).toBe(true);
  expect(h.nodes).toEqual({ employer: true, worker: true });
  expect(h.channel.state).toBe("ChannelReady");
});

test("theme toggle switches and remembers dark mode", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Switch to (dark|light) theme/ }).click();
  const theme = await page.evaluate(() => document.documentElement.dataset.theme);
  await page.reload();
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe(theme);
});
