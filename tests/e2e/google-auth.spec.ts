import { test, expect } from "@playwright/test";
import { createHash } from "node:crypto";

const userId = "11111111-1111-4111-8111-111111111111";
const profile = {
  user_id: userId,
  bakery_id: "22222222-2222-4222-8222-222222222222",
  location_id: "33333333-3333-4333-8333-333333333333",
  role: "seller",
  name: "Google Seller",
};

for (const returningUser of [false, true]) {
  test(
    returningUser
      ? "Google sign-in opens the bakery and backup handles reconnect, retry and rejection"
      : "Google sign-up can join an invited bakery",
    async ({ page, context }) => {
      let pushResult: "pause" | "accept" | "reject" = "pause";
      let pushAttempts = 0;
      let hasProfile = returningUser;
      let codeChallenge = "";
      await page.route("https://bakery-auth.test/**", async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        const respond = (json: object) => route.fulfill({ json });

        switch (url.pathname) {
          case "/auth/v1/authorize": {
            expect(url.searchParams.get("provider")).toBe("google");
            expect(url.searchParams.get("code_challenge_method")).toBe("s256");
            codeChallenge = url.searchParams.get("code_challenge") ?? "";
            const callback = new URL(url.searchParams.get("redirect_to")!);
            expect(callback.pathname).toBe("/auth/callback");
            callback.searchParams.set("code", "test-google-code");
            return route.fulfill({
              status: 302,
              headers: { location: callback.href },
            });
          }
          case "/auth/v1/token": {
            expect(url.searchParams.get("grant_type")).toBe("pkce");
            const body = request.postDataJSON();
            expect(body.auth_code).toBe("test-google-code");
            expect(
              createHash("sha256")
                .update(body.code_verifier)
                .digest("base64url"),
            ).toBe(codeChallenge);
            return respond({
              access_token: "test-supabase-access-token",
              refresh_token: "test-supabase-refresh-token",
              expires_in: 3600,
              token_type: "bearer",
              user: { id: userId, email: "seller@example.test" },
            });
          }
          case "/rest/v1/profiles":
            expect(url.searchParams.get("user_id")).toBe("eq." + userId);
            expect(request.headers().authorization).toBe(
              "Bearer test-supabase-access-token",
            );
            return respond(hasProfile ? [profile] : []);
          case "/rest/v1/rpc/accept_invitation":
            expect(request.postDataJSON()).toEqual({
              invite_token: "invite-code",
              person_name: "Google Seller",
            });
            hasProfile = true;
            return respond({});
          case "/rest/v1/ingredients":
          case "/rest/v1/stock_locations":
            return respond([]);
          case "/rest/v1/bakery_settings":
            return respond({ default_price: 2000 });
          case "/rest/v1/rpc/push_events": {
            pushAttempts++;
            const [{ event_id }] = request.postDataJSON().batch;
            if (pushResult === "pause")
              return route.fulfill({
                status: 503,
                json: { message: "Temporary backup interruption." },
              });
            return respond(
              pushResult === "accept"
                ? [{ event_id, accepted: true, server_seq: 1 }]
                : [
                    {
                      event_id,
                      accepted: false,
                      error: "Record requires owner review.",
                    },
                  ],
            );
          }
          case "/rest/v1/rpc/pull_events":
            return respond({ events: [], next_cursor: 0, has_more: false });
          default:
            return route.abort();
        }
      });

      await page.goto("/account");
      await page.getByRole("button", { name: "Continue with Google" }).click();
      if (!returningUser) {
        await expect(
          page.getByRole("heading", { name: "Your bakery" }),
        ).toBeVisible();
        await expect(page).toHaveURL(/\/account$/);
        await page.getByLabel("Your name").fill(profile.name);
        await page.getByLabel("Setup").selectOption("join");
        await page.getByLabel("Invitation code").fill("invite-code");
        await page.getByRole("button", { name: "Join bakery" }).click();
      }
      await expect(
        page.getByRole("heading", { name: "Sales register" }),
      ).toBeVisible();
      await expect(page).toHaveURL(/\/home$/);
      const storedAuth = await page.evaluate(() =>
        Object.entries(sessionStorage),
      );
      expect(storedAuth).toEqual([["bakery-auth-tab", expect.any(String)]]);
      if (returningUser) {
        await expect(
          page.getByText("Up to date", { exact: true }),
        ).toBeVisible();
        await context.setOffline(true);
        await page.getByRole("link", { name: "Stock", exact: true }).click();
        await page
          .getByRole("link", { name: "Count Bread Left", exact: true })
          .click();
        await page.getByRole("spinbutton", { name: /loaves/i }).fill("0");
        await page.getByRole("button", { name: "Save record" }).click();
        await expect(
          page.getByText("Saved on this phone.", { exact: true }),
        ).toBeVisible();
        await expect(page.getByText("1 waiting for backup")).toBeVisible();
        expect(pushAttempts).toBe(0);

        await context.setOffline(false);
        await page
          .getByRole("link", { name: "Backup needs attention" })
          .click();
        await expect(
          page.getByText(/Temporary backup interruption/),
        ).toBeVisible();
        pushResult = "accept";
        await page.getByRole("button", { name: "Sync now" }).click();
        await expect(
          page.getByText("Up to date", { exact: true }),
        ).toBeVisible();
        await expect(page.getByText("1 waiting for backup")).toBeHidden();
        expect(pushAttempts).toBe(2);

        pushResult = "reject";
        await page.getByRole("link", { name: "Stock", exact: true }).click();
        await page
          .getByRole("link", { name: "Count Bread Left", exact: true })
          .click();
        await page.getByRole("spinbutton", { name: /loaves/i }).fill("0");
        await page.getByRole("button", { name: "Save record" }).click();
        await page
          .getByRole("link", { name: "1 need attention", exact: true })
          .click();
        await expect(
          page.getByRole("combobox", { name: "Backup status" }),
        ).toHaveValue("rejected");
        await expect(
          page.getByText("Record requires owner review."),
        ).toBeVisible();
        await expect(
          page.getByText("Up to date", { exact: true }),
        ).toBeHidden();
      }
    },
  );
}

test("unfinished Google sign-in can be retried", async ({ page }) => {
  await page.goto("/auth/callback?error=access_denied");
  await expect(page.getByRole("alert")).toContainText(
    "Google sign-in didn’t finish",
  );
  await expect(
    page.getByRole("button", { name: "Continue with Google" }),
  ).toBeEnabled();
  await expect(page).toHaveURL(/\/account$/);
});
