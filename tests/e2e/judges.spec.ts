// Drives a real demo shift: every payment here is a real Fiber testnet payment.
import { expect, test } from "@playwright/test";

test("a cold visitor watches a real paycheck land, then uses switch off, restart and stop", async ({ page }) => {
  await page.goto("/judges");
  await expect(page.getByText(/Demo hour = \d+ seconds/).first()).toBeVisible();
  await page.getByRole("button", { name: "Watch a live paycheck" }).click();

  const worker = page.getByRole("region", { name: /Maya$/ });
  await expect(page.getByText("Live pay building up this hour")).toBeVisible();

  // the first hour receipt with a real payment hash
  const r1 = page.getByRole("article", { name: "Hour 1 receipt" });
  await expect(r1).toBeVisible({ timeout: 15_000 });
  await expect(r1.locator("p.text-paid", { hasText: "Paid" })).toBeVisible();
  await expect(r1.getByRole("definition").filter({ hasText: /^Paid$/ })).toBeVisible({ timeout: 5_000 }); // worker node says Paid
  await expect(r1.getByText("$18.00").first()).toBeVisible();
  await expect(r1.getByText("$0.00")).toBeVisible();
  await expect(r1.locator("span.hash").first()).toHaveText(/^0x[0-9a-f]{10}\.\.\.[0-9a-f]{10}$/);
  const share = r1.getByRole("link", { name: /Share this receipt on X/ });
  await expect(share).toHaveAttribute("href", /^https:\/\/x\.com\/intent\/post\?text=.*proof/);

  // switch off the employer server: finished hours stay paid
  await page.getByRole("button", { name: "Switch off employer server" }).click();
  await expect(page.getByText("Finished hours stay paid.")).toBeVisible();
  const paidWhileOff = await worker.locator(".bump").innerText();
  await page.waitForTimeout(5_000); // hour 2 ends while it is off
  expect(await worker.locator(".bump").innerText()).toBe(paidWhileOff);

  // restart: the missed hour is paid, once
  await page.getByRole("button", { name: "Restart employer server" }).click();
  const r2 = page.getByRole("article", { name: "Hour 2 receipt" });
  await expect(r2).toBeVisible({ timeout: 10_000 });
  await expect(r2.getByText("Paid after restart")).toBeVisible();
  await expect(page.getByRole("article", { name: "Hour 2 receipt" })).toHaveCount(1);

  // pause then stop
  await page.getByRole("button", { name: "Pause" }).click();
  await expect(page.getByText("Paused", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Resume" }).click();
  await expect(page.getByText("Working", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Stop shift" }).click();
  await expect(page.getByText(/Stopped|Shift done, all paid/).first()).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole("button", { name: "Start another shift" })).toBeVisible({ timeout: 15_000 });

  // the receipts show up on /proof with the same hash
  const hash = await r1.locator("span.hash").first().getAttribute("title");
  const proof = await (await page.request.get("/api/proof?limit=500")).json();
  expect(proof.payments.some((p: { paymentHash: string }) => p.paymentHash === hash)).toBe(true);
});

test("Maya's worker view pays an hour", async ({ page }) => {
  await page.goto("/try");
  await expect(page.getByRole("heading", { name: "You are Maya." })).toBeVisible();
  await page.getByRole("button", { name: "Start my shift" }).click();
  await expect(page.getByText(/^Hour 1 of \d/)).toBeVisible();
  await page.getByRole("button", { name: "End my shift" }).click({ timeout: 10_000 });
  await expect(page.getByRole("button", { name: "Start a new shift" })).toBeVisible({ timeout: 15_000 });
});
