import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

const API_ORIGIN = process.env.E2E_API_URL ?? "http://localhost:8000";
const API_URL = `${API_ORIGIN}/api/v1`;
const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL ?? "admin@motormax.local";
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD ?? "AdminPass123!";
const PASSWORD = "E2eBidderPass123!";

test.describe.configure({ mode: "serial" });

async function csrfHeaders(context: APIRequestContext): Promise<Record<string, string>> {
  const response = await context.get(`${API_URL}/auth/csrf/`);
  expect(response.ok()).toBeTruthy();
  const data = (await response.json()) as { csrfToken: string };
  return { "X-CSRFToken": data.csrfToken };
}

async function loginUi(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.locator("#login-email").fill(email);
  await page.locator("#login-password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard/);
}

async function registerAndVerifyThroughUi(page: Page, fullName: string, email: string) {
  await page.goto("/register");
  await page.locator("#register-name").fill(fullName);
  await page.locator("#register-email").fill(email);
  await page.locator("#register-phone").fill("+923001112223");
  await page.locator("#register-password").fill(PASSWORD);
  await page.locator("#register-confirm").fill(PASSWORD);
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Create account" }).click();

  await expect(page).toHaveURL(/\/verify-email/);
  await expect(page.getByRole("heading", { name: "Check your inbox" })).toBeVisible();
  // In development the test email mechanism exposes a one-click verification link.
  await page.getByRole("link", { name: /Verify this account now/i }).click();
  await expect(page.getByRole("heading", { name: "Email verified" })).toBeVisible();
}

test("bidder journey: register, verify, bid in real time, outbid, close, notifications", async ({ browser, playwright }) => {
  test.setTimeout(150_000);
  const stamp = Date.now();

  // ---------- 1. Admin creates and starts a fresh auction through the API ----------
  const adminContext = await playwright.request.newContext({ baseURL: API_ORIGIN });
  const apiContext = await playwright.request.newContext({ baseURL: API_ORIGIN });
  const adminLogin = await adminContext.post(`${API_URL}/auth/login/`, { data: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD } });
  expect(adminLogin.ok(), "Seed demo data (seed_demo) and ensure the admin password is AdminPass123!").toBeTruthy();
  const adminHeaders = await csrfHeaders(adminContext);

  const vehicleResponse = await adminContext.post(`${API_URL}/admin/vehicles/`, {
    headers: adminHeaders,
    data: {
      make: "E2E Motors",
      model: `Auction-${stamp}`,
      variant: "Live Test Edition",
      year: 2022,
      mileage: 12000,
      transmission: "automatic",
      fuel_type: "petrol",
      engine_capacity: "2000 cc",
      body_type: "sedan",
      exterior_color: "Emerald",
      registration_city: "Lahore",
      location: "Lahore",
      description: "End-to-end bidding journey vehicle.",
      condition_notes: "No issues.",
    },
  });
  expect(vehicleResponse.status(), await vehicleResponse.text()).toBe(201);
  const vehicle = (await vehicleResponse.json()) as { id: string; title: string };
  const auctionTitle = vehicle.title;

  const now = Date.now();
  const auctionResponse = await adminContext.post(`${API_URL}/admin/auctions/`, {
    headers: adminHeaders,
    data: {
      vehicle_id: vehicle.id,
      description: "E2E live auction for the bidder journey.",
      starting_price: "1000000.00",
      minimum_increment: "50000.00",
      reserve_price: null,
      start_at: new Date(now - 60_000).toISOString(),
      end_at: new Date(now + 60 * 60 * 1000).toISOString(),
      anti_sniping_enabled: true,
      extension_seconds: 30,
      maximum_extensions: 3,
      is_featured: true,
    },
  });
  expect(auctionResponse.status(), await auctionResponse.text()).toBe(201);
  const auction = (await auctionResponse.json()) as { id: string; status: string };
  expect(auction.status).toBe("DRAFT");

  const publishResponse = await adminContext.post(`${API_URL}/admin/auctions/${auction.id}/publish/`, { headers: adminHeaders });
  expect(publishResponse.status(), await publishResponse.text()).toBe(200);
  const startResponse = await adminContext.post(`${API_URL}/admin/auctions/${auction.id}/start/`, { headers: adminHeaders });
  expect(startResponse.status(), await startResponse.text()).toBe(200);
  expect(((await startResponse.json()) as { status: string }).status).toBe("LIVE");

  // ---------- 2. Bidder A registers, verifies email and logs in via the UI ----------
  const contextA = await browser.newContext();
  const pageA = await contextA.newPage();
  const emailA = `e2e-bidder-a-${stamp}@example.com`;
  await registerAndVerifyThroughUi(pageA, "Ayesha E2E", emailA);
  await pageA.getByRole("link", { name: /Sign in to start bidding/i }).click();
  await pageA.locator("#login-email").fill(emailA);
  await pageA.locator("#login-password").fill(PASSWORD);
  await pageA.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(pageA).toHaveURL(/\/dashboard/);
  await expect(pageA.getByRole("heading", { name: /Welcome back, Ayesha/i })).toBeVisible();

  // ---------- 3. Bidder A browses live auctions and opens the new auction room ----------
  await pageA.goto("/auctions/live");
  await expect(pageA.getByRole("heading", { name: "Live auctions" })).toBeVisible();
  const cardLink = pageA.getByRole("link", { name: auctionTitle }).first();
  await expect(cardLink).toBeVisible();
  await cardLink.click();
  await expect(pageA).toHaveURL(new RegExp(`/auctions/${auction.id}$`));
  await expect(pageA.getByRole("heading", { level: 1, name: auctionTitle })).toBeVisible();
  await expect(pageA.getByText("Live updates connected")).toBeVisible({ timeout: 15_000 });
  await expect(pageA.getByTestId("minimum-next-bid")).toContainText("1,000,000");

  // ---------- 4. Bidder A places the first valid bid ----------
  await pageA.getByTestId("place-bid-button").click();
  await expect(pageA.getByText("Bid accepted", { exact: true })).toBeVisible();
  await expect(pageA.getByTestId("current-price")).toContainText("1,000,000");
  await expect(pageA.getByTestId("minimum-next-bid")).toContainText("1,050,000");
  await expect(pageA.getByTestId("bid-history").getByText(/Bidder\*\*\*/).first()).toBeVisible();

  // ---------- 5. Bidder B (second browser context) registers via API, logs in via UI and outbids ----------
  const registerB = await apiContext.post(`${API_URL}/auth/register/`, {
    data: {
      full_name: "Bilal E2E",
      email: `e2e-bidder-b-${stamp}@example.com`,
      phone_number: "+923001112224",
      password: PASSWORD,
      confirm_password: PASSWORD,
      accept_terms: true,
    },
  });
  expect(registerB.status(), await registerB.text()).toBe(201);
  const registeredB = (await registerB.json()) as { dev_verification_token?: string };
  expect(registeredB.dev_verification_token, "Development verification token should be exposed in DEBUG mode").toBeTruthy();
  const verifyB = await apiContext.post(`${API_URL}/auth/verify-email/`, { data: { token: registeredB.dev_verification_token } });
  expect(verifyB.status()).toBe(200);

  const contextB = await browser.newContext();
  const pageB = await contextB.newPage();
  await loginUi(pageB, `e2e-bidder-b-${stamp}@example.com`, PASSWORD);
  await pageB.goto(`/auctions/${auction.id}`);
  await expect(pageB.getByText("Live updates connected")).toBeVisible({ timeout: 15_000 });
  // Bidder B sees the accepted bid from bidder A without any manual refresh.
  await expect(pageB.getByTestId("current-price")).toContainText("1,000,000");
  await expect(pageB.getByTestId("bid-amount")).toHaveValue("1050000.00");
  await pageB.getByTestId("place-bid-button").click();
  await expect(pageB.getByText("Bid accepted", { exact: true })).toBeVisible();
  await expect(pageB.getByTestId("current-price")).toContainText("1,050,000");
  await expect(pageB.getByTestId("minimum-next-bid")).toContainText("1,100,000");

  // ---------- 6. Bidder A sees the outbid state live, without refreshing ----------
  await expect(pageA.getByTestId("current-price")).toContainText("1,050,000", { timeout: 15_000 });
  await expect(pageA.getByTestId("minimum-next-bid")).toContainText("1,100,000");
  await expect(pageA.getByText("You have been outbid").first()).toBeVisible({ timeout: 15_000 });
  await expect(pageA.getByTestId("bid-history").getByText(/Bidder\*\*\*/)).toHaveCount(2);

  // ---------- 7. Auction is finalized through the server-side finalization service ----------
  const closeResponse = await adminContext.post(`${API_URL}/admin/auctions/${auction.id}/close/`, {
    headers: adminHeaders,
    data: { reason: "E2E close using finalization service" },
  });
  expect(closeResponse.status(), await closeResponse.text()).toBe(200);
  const closed = (await closeResponse.json()) as { status: string; result: { result_status: string; final_amount: string } };
  expect(closed.status).toBe("COMPLETED");
  expect(closed.result.result_status).toBe("SOLD");
  expect(closed.result.final_amount).toBe("1050000.00");

  // ---------- 8. Both bidders see the confirmed result and their notifications ----------
  await expect(pageB.getByText("Auction ended", { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(pageB.getByText("Sold", { exact: true }).first()).toBeVisible();
  await pageB.goto("/dashboard/won");
  await expect(pageB.getByRole("heading", { name: "Won auctions" })).toBeVisible();
  await expect(pageB.getByRole("link", { name: auctionTitle }).first()).toBeVisible();
  await expect(pageB.getByText("Rs 1,050,000").first()).toBeVisible();

  await pageA.goto("/dashboard/notifications");
  await expect(pageA.getByRole("heading", { name: "Notifications" })).toBeVisible();
  await expect(pageA.getByText(/did not win this auction/i).first()).toBeVisible();
  await expect(pageA.getByText("You have been outbid").first()).toBeVisible();

  await pageA.goto("/dashboard");
  await expect(pageA.getByText("Lost auctions").locator("..")).toContainText("1");

  await contextA.close();
  await contextB.close();
  await adminContext.dispose();
  await apiContext.dispose();
});

test("admin console is protected and serves real aggregates", async ({ browser }) => {
  const stamp = Date.now();
  const context = await browser.newContext();
  const page = await context.newPage();

  // Anonymous visitor is redirected to login
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/login\?next=%2Fadmin/);

  // A regular bidder is denied admin access
  const email = `e2e-bidder-c-${stamp}@example.com`;
  await page.goto("/register");
  await page.locator("#register-name").fill("Regular Bidder");
  await page.locator("#register-email").fill(email);
  await page.locator("#register-password").fill(PASSWORD);
  await page.locator("#register-confirm").fill(PASSWORD);
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/verify-email/);
  await page.getByRole("link", { name: /Verify this account now/i }).click();
  await expect(page.getByRole("heading", { name: "Email verified" })).toBeVisible();
  await page.getByRole("link", { name: /Sign in to start bidding/i }).click();
  await page.locator("#login-email").fill(email);
  await page.locator("#login-password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  await page.goto("/admin");
  await expect(page.getByText("Administrator access required")).toBeVisible();

  // Admin sees the real dashboard aggregates
  const adminBrowser = await browser.newContext();
  const adminPage = await adminBrowser.newPage();
  await loginUi(adminPage, ADMIN_EMAIL, ADMIN_PASSWORD);
  await adminPage.goto("/admin");
  await expect(adminPage.getByRole("heading", { name: "Admin dashboard" })).toBeVisible();
  await expect(adminPage.getByText("Total auctions").locator("..")).toBeVisible();
  await expect(adminPage.getByTestId("chart-auctions-over-time")).toBeVisible();
  await adminPage.goto("/admin/vehicles");
  await expect(adminPage.getByRole("heading", { name: "Vehicle management" })).toBeVisible();
  await adminPage.goto("/admin/auctions");
  await expect(adminPage.getByRole("heading", { name: "Auction management" })).toBeVisible();
  await adminPage.goto("/admin/users");
  await expect(adminPage.getByRole("heading", { name: "User management" })).toBeVisible();
  await adminPage.goto("/admin/audit");
  await expect(adminPage.getByRole("heading", { name: "Audit log" })).toBeVisible();

  await adminBrowser.close();
  await context.close();
});
