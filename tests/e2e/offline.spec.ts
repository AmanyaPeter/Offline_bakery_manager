import { test, expect } from "@playwright/test";
const identity = {
  user_id: "11111111-1111-4111-8111-111111111111",
  bakery_id: "22222222-2222-4222-8222-222222222222",
  location_id: "33333333-3333-4333-8333-333333333333",
  role: "manager",
  name: "Test Manager",
};
test("installed shell saves bread offline and survives a reload", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await page.evaluate(async (i) => {
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open("bakery-manager");
      request.onsuccess = () => {
        const d = request.result;
        const t = d.transaction("meta", "readwrite");
        t.objectStore("meta").put({ key: "identity", value: i });
        t.objectStore("meta").put({
          key: "ingredients:" + i.bakery_id,
          value: [
            {
              id: "44444444-4444-4444-8444-444444444444",
              name: "Flour",
              unit: "kg",
              scale: 1000,
            },
          ],
        });
        t.oncomplete = () => {
          d.close();
          resolve();
        };
        t.onerror = () => reject(t.error);
      };
    });
    await navigator.serviceWorker.ready;
  }, identity);
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Bakery register" }),
  ).toBeVisible();
  await page.screenshot({
    path: "test-results/mobile-home.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 320, height: 640 });
  await expect(page.getByRole("link", { name: "Record Bake" })).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(320);
  await page.setViewportSize({ width: 390, height: 844 });
  await context.setOffline(true);
  await page.getByRole("link", { name: "Open step-by-step guide" }).click();
  const guide = page.getByRole("dialog");
  await expect(guide).toHaveAccessibleName("Record ingredient purchases");
  await guide.getByRole("button", { name: "Next step" }).click();
  await expect(guide).toHaveAccessibleName("Record a bake");
  await guide.getByRole("link", { name: "Record a bake" }).click();
  await expect(page.getByText("How to fill this in")).toBeVisible();
  await page.getByLabel("Number of loaves").fill("200");
  await page.getByRole("button", { name: "Save record", exact: true }).click();
  await expect(guide).toHaveAccessibleName("Give bread to a seller");
  await guide.getByRole("button", { name: "Skip to bakery sale" }).click();
  await expect(guide).toHaveAccessibleName("Record a bread sale");
  await guide.getByRole("link", { name: "Record a sale" }).click();
  await expect(page.getByText("1 waiting for backup")).toBeVisible();
  await page.getByLabel("Loaves sold").fill("20");
  await page.getByLabel("Price of one loaf (UGX)").fill("2000");
  const amount = page.getByLabel("Money received now (UGX)");
  const fullPayment = page.getByRole("checkbox", {
    name: "Use full sale total",
  });
  await fullPayment.check();
  await expect(amount).toHaveValue("40000");
  await page.getByLabel("Loaves sold").fill("21");
  await expect(amount).toHaveValue("42000");
  await page.getByLabel("Loaves sold").fill("20");
  await page.getByLabel("Payment method").selectOption("credit");
  await expect(amount).toHaveValue("0");
  await expect(fullPayment).not.toBeChecked();
  await expect(fullPayment).toBeDisabled();
  await expect(amount).not.toBeEditable();
  await page.getByLabel("Payment method").selectOption("cash");
  await amount.fill("10000");
  await page.getByLabel("Customer (required for unpaid bread)").fill("Grace");
  await page.getByRole("button", { name: "Save record", exact: true }).click();
  await expect(guide).toHaveAccessibleName("Sale saved");
  await guide.getByRole("button", { name: "Close guide" }).click();
  await page.reload();
  await expect(page.getByText("2 waiting for backup")).toBeVisible();
  await expect(page.getByText("180 loaves", { exact: false })).toBeVisible();
  await expect(page.getByText("Money collected", { exact: true })).toBeHidden();
  await page.setViewportSize({ width: 1280, height: 800 });
  const mainNavigation = page.getByRole("navigation", {
    name: "Main navigation",
  });
  await expect(mainNavigation).toHaveCSS("position", "static");
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(1280);
  await page.getByText("Money summary", { exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(".money-card")).toBeVisible();
  await expect(page.locator(".money-card")).toContainText("UGX 10,000");
  await expect(page.locator(".money-card")).toContainText("UGX 30,000");
  await page.getByText("More actions", { exact: true }).click();
  await page.getByRole("link", { name: "Reports" }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(
    page.locator("dl div").filter({ hasText: "Customer credit outstanding" }),
  ).toContainText("UGX 30,000");
  await expect(
    page.locator("dl div").filter({ hasText: "Money collected" }),
  ).toContainText("UGX 10,000");
  await page.getByRole("link", { name: "Register", exact: true }).click();
  await page.getByRole("link", { name: "Open step-by-step guide" }).click();
  await guide.getByRole("link", { name: "Record a purchase" }).click();
  await page
    .getByRole("combobox", { name: "Ingredient", exact: true })
    .selectOption("44444444-4444-4444-8444-444444444444");
  await page.getByLabel("Quantity in the ingredient’s unit").fill("1.5");
  await page.getByLabel("Total paid for this item (UGX)").fill("3000");
  await page.getByRole("button", { name: "Save record", exact: true }).click();
  await expect(guide).toHaveAccessibleName("Record a bake");
  await guide.getByRole("button", { name: "Close guide" }).click();
  await expect(page.getByText("3 waiting for backup")).toBeVisible();
  await page
    .getByRole("navigation", { name: "Main navigation" })
    .getByRole("link", { name: "Records", exact: true })
    .click();
  await expect(page.getByText(/Flour: 1.5 kg/)).toBeVisible();
  await page.getByRole("link", { name: "Receive Payment" }).click();
  const sale = page.getByRole("combobox", { name: "Sale", exact: true });
  await expect(sale.getByRole("option").nth(1)).toHaveText(
    /Grace.*UGX 30,000 due/,
  );
  await sale.selectOption({ index: 1 });
  await expect(page.getByLabel("Money received (UGX)")).toHaveAttribute(
    "max",
    "30000",
  );
  await page.getByLabel("Money received (UGX)").fill("12000");
  await page.getByRole("button", { name: "Save record", exact: true }).click();
  await expect(page.getByText("4 waiting for backup")).toBeVisible();
  await page.getByText("Money summary", { exact: true }).click();
  await expect(page.locator(".money-card")).toContainText("UGX 22,000");
  await expect(page.locator(".money-card")).toContainText("UGX 18,000");
  await mainNavigation.getByRole("link", { name: "Backup" }).click();
  await expect(
    page.getByRole("heading", { name: "Keep your records safe" }),
  ).toBeVisible();
});
test("seller register puts sales and receipts first", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await page.evaluate(
    async (i) => {
      await new Promise<void>((resolve, reject) => {
        const r = indexedDB.open("bakery-manager");
        r.onsuccess = () => {
          const db = r.result;
          const t = db.transaction(["meta", "records"], "readwrite");
          const timestamp = new Date().toISOString();
          t.objectStore("meta").put({
            key: "identity",
            value: { ...i, role: "seller" },
          });
          t.objectStore("records").put({
            event_id: crypto.randomUUID(),
            entity_id: crypto.randomUUID(),
            device_id: crypto.randomUUID(),
            user_id: crypto.randomUUID(),
            bakery_id: i.bakery_id,
            location_id: crypto.randomUUID(),
            event_type: "transfer",
            schema_version: 1,
            payload: { quantity: 24, destination: i.location_id },
            client_created_at: timestamp,
            effective_at: timestamp,
            server_seq: 1,
          });
          t.oncomplete = () => {
            db.close();
            resolve();
          };
          t.onerror = () => reject(t.error);
        };
      });
    },
    { ...identity },
  );
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await context.setOffline(true);
  const quickActions = page.getByRole("navigation", {
    name: "Bakery actions",
    exact: true,
  });
  await expect(quickActions.getByRole("link")).toHaveText([
    "Sold Bread",
    "Received Bread",
  ]);
  await expect(
    page.getByRole("link", { name: "Bread Left", exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Return Bread" })).toBeHidden();
  await page.getByText("More actions", { exact: true }).click();
  await expect(page.getByRole("link", { name: "Return Bread" })).toBeVisible();
  const openGuide = page.getByRole("link", { name: "Open step-by-step guide" });
  await openGuide.click();
  const guide = page.getByRole("dialog");
  await expect(guide).toHaveAccessibleName("Confirm bread received");
  await guide.getByRole("button", { name: "Next step" }).click();
  await expect(guide).toHaveAccessibleName("Record a bread sale");
  await page.keyboard.press("Escape");
  await expect(guide).toBeHidden();
  await expect(openGuide).toBeFocused();

  await openGuide.click();
  await guide.getByRole("link", { name: "Confirm a handover" }).click();
  await page.getByLabel("Handover").selectOption({ index: 1 });
  await page.getByLabel("Loaves actually received").fill("24");
  await page.getByRole("button", { name: "Save record" }).click();
  await expect(guide).toHaveAccessibleName("Record a bread sale");
  await guide.getByRole("link", { name: "Record a sale" }).click();
  await page.getByLabel("Loaves sold").fill("4");
  await page.getByLabel("Price of one loaf (UGX)").fill("2000");
  await page.getByRole("checkbox", { name: "Use full sale total" }).check();
  await page.getByRole("button", { name: "Save record" }).click();
  await expect(guide).toHaveAccessibleName("Sale saved");
  await guide.getByRole("button", { name: "Close guide" }).click();
  await expect(page.getByText("20 loaves", { exact: true })).toBeVisible();
  await expect(page.getByText("2 waiting for backup")).toBeVisible();
});
