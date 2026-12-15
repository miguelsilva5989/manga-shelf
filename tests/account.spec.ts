import { test, expect } from "@playwright/test";

// Only the isolated, loopback-only hosted fixture uses these credentials.
test.skip(
  process.env.SHELF_ACCOUNT_TEST !== "1",
  "Needs the isolated hosted test database",
);
test.use({ baseURL: "http://localhost:7499" });
test("hosted sign-in, session revocation, password change and logout", async ({
  page,
  playwright,
}) => {
  const password = "local-fixture-sign-in",
    updated = "local-fixture-new-password";
  const second = await playwright.request.newContext({
    baseURL: "http://localhost:7499",
    extraHTTPHeaders: { "X-Shelf": "1" },
  });
  const signIn = (p: string) =>
    second.post("http://localhost:7499/api/login", {
      data: { username: "test", password: p },
    });
  const request = page.context().request;
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: /Welcome back/ }),
  ).toBeVisible();
  for (const path of [
    "books",
    "books/1/cover",
    "books/1/check-status",
    "collectibles",
    "collectibles/1/photo",
    "collectibles/search?q=test",
    "collectibles/art",
    "isbn/9781974761586",
    "wishlist",
    "wishlist/1/cover",
    "pins",
  ]) {
    expect((await request.get("/api/" + path)).status()).toBe(401);
  }
  expect(
    (
      await request.post("/api/assistant", {
        headers: { "X-Shelf": "1" },
        data: { quick: "get_collection_stats" },
      })
    ).status(),
  ).toBe(401);
  expect(
    (await request.post("/api/scan", { headers: { "X-Shelf": "1" } })).status(),
  ).toBe(401);
  expect(
    (
      await request.post("/api/login", { data: { username: "test", password } })
    ).status(),
  ).toBe(403);
  await page.getByLabel("Username").fill("test");
  await page.getByLabel("Password", { exact: true }).fill("incorrect");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("alert")).toContainText("Incorrect");
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByLabel("Account", { exact: true })).toBeVisible();
  expect((await signIn(password)).status()).toBe(200);
  expect((await second.get("http://localhost:7499/api/books")).status()).toBe(
    200,
  );
  const cookie = (await page.context().cookies()).find(
    (c) => c.name === "__Host-manga-session",
  );
  expect(cookie).toMatchObject({
    httpOnly: true,
    secure: true,
    sameSite: "Lax",
  });
  await page.getByLabel("Account", { exact: true }).click();
  await page.getByLabel("Current password", { exact: true }).fill("wrong");
  await page.getByLabel("New password", { exact: true }).fill(updated);
  await page.getByLabel("Confirm new password", { exact: true }).fill(updated);
  await page.getByRole("button", { name: "Change password" }).click();
  await expect(page.getByRole("alert")).toContainText("incorrect");
  await page.getByLabel("Current password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Change password" }).click();
  await expect(page.getByText("Password changed")).toBeVisible();
  expect((await second.get("http://localhost:7499/api/books")).status()).toBe(
    401,
  );
  expect((await signIn(password)).status()).toBe(401);
  expect((await request.get("/api/books")).status()).toBe(200);
  await page.getByLabel("Account", { exact: true }).click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
  expect((await request.get("/api/books")).status()).toBe(401);
  expect((await signIn(updated)).status()).toBe(200);
  expect(
    (
      await second.post("http://localhost:7499/api/password", {
        data: { password: updated, newPassword: password },
      })
    ).status(),
  ).toBe(200);
  await second.dispose();
});

test("the Amazon store is private, allowlisted and shared across sessions", async ({
  page,
  playwright,
}) => {
  const options = {
    baseURL: "http://localhost:7499",
    extraHTTPHeaders: { "X-Shelf": "1" },
  };
  const other = await playwright.request.newContext(options);
  const save = (region: string) =>
    other.put("/api/marketplace", { data: { region } });
  expect((await other.get("/api/marketplace")).status()).toBe(401);
  expect((await save("es")).status()).toBe(401);
  const login = { username: "test", password: "local-fixture-sign-in" };
  expect((await other.post("/api/login", { data: login })).status()).toBe(200);
  const previous = (await (await other.get("/api/marketplace")).json()).region;
  const next = previous === "co.uk" ? "es" : "co.uk";
  try {
    expect((await save("com@untrusted.example")).status()).toBe(400);
    await page.goto("/");
    await page.getByLabel("Username").fill(login.username);
    await page.getByLabel("Password", { exact: true }).fill(login.password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.getByLabel("Account", { exact: true }).click();
    const select = page.getByLabel("Amazon marketplace");
    await expect(select).toHaveValue(previous);
    await select.selectOption(next);
    await page.getByRole("button", { name: "Save marketplace" }).click();
    await expect(
      page.getByText("Marketplace saved · Amazon." + next),
    ).toBeVisible();
    expect(await (await other.get("/api/marketplace")).json()).toEqual({
      region: next,
    });
    await page.reload();
    await page.getByLabel("Account", { exact: true }).click();
    await expect(select).toHaveValue(next);
  } finally {
    await save(previous);
    await other.dispose();
  }
});
