import { test, expect } from "@playwright/test";

test.skip(
  process.env.SHELF_ACCOUNT_TEST !== "1",
  "Requires the hosted fixture",
);
test.use({
  baseURL: "http://localhost:7499",
  viewport: { width: 390, height: 844 },
});
test("phone sign-in, ISBN lookup, offline copy and logout", async ({
  page,
  request,
}) => {
  expect(await (await request.get("/api/mobile/info")).json()).toEqual({
    app: "manga-shelf",
    version: 1,
  });
  for (const path of ["inventory", "tracking"])
    expect((await request.get("/api/" + path)).status()).toBe(401);
  const book = {
    title: "Test shelf",
    volume: "1",
    edition: "VIZ",
    isbn: "9781421536255",
  };
  await page.addInitScript(() => {
    const messages: unknown[] = [];
    Object.assign(window, {
      messages,
      ReactNativeWebView: {
        postMessage: (v: string) => messages.push(JSON.parse(v)),
      },
    });
  });
  const messages = () => page.evaluate(() => (window as any).messages);
  const send = (detail: object) =>
    page.evaluate((detail) => {
      window.dispatchEvent(new CustomEvent("manga-shelf", { detail }));
    }, detail);
  await page.goto("/");
  await expect.poll(messages).toContainEqual({ type: "login" });
  await page.getByLabel("Username").fill("test");
  await page
    .getByLabel("Password", { exact: true })
    .fill("local-fixture-sign-in");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect.poll(messages).toContainEqual({ type: "ready" });
  await expect(page.getByRole("button", { name: "Open on phone" })).toHaveCount(
    0,
  );
  await page.route("**/api/isbn/" + book.isbn, (route) =>
    route.fulfill({ json: book }),
  );
  await page.getByText("Scan barcode", { exact: true }).click();
  await expect.poll(messages).toContainEqual({ type: "scan" });
  await send({ type: "lookup", code: book.isbn });
  await expect(page.getByLabel("Series", { exact: true })).toHaveValue(
    book.title,
  );
  await page.getByLabel("Close", { exact: true }).click();
  await page.route("**/api/books", (route) =>
    route.fulfill({
      json: [
        {
          ...book,
          id: 42,
          artwork: true,
          review: "private",
          borrower: "private",
        },
      ],
    }),
  );
  await page.route("**/api/books/42/cover", (route) =>
    route.fulfill({ path: "tests/isbn.png" }),
  );
  await page.route("**/api/wishlist", (route) =>
    route.fulfill({ json: [{ ...book, id: 43, volume: "2", isbn: "" }] }),
  );
  await page.route("**/api/wishlist/43/cover", (route) =>
    route.fulfill({ status: 404 }),
  );
  await send({ type: "sync", request: 1 });
  await expect
    .poll(messages)
    .toContainEqual({ type: "saved", request: 1, books: 1, wishlist: 1 });
  const received = await messages();
  expect(
    received.find((v: any) => v.list === "books").items[0].thumbnail,
  ).toMatch(/^data:image\/jpeg;base64,/);
  expect(JSON.stringify(received)).not.toMatch(
    /private|password|session|apiKey|local-fixture/i,
  );
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(
    page.locator(".series").filter({ hasText: book.title }),
  ).toBeVisible();
  await send({ type: "book", id: 42 });
  await expect(page.locator(".volume-detail")).toContainText(book.title);
  await page.getByLabel("Close", { exact: true }).click();
  await page.getByRole("button", { name: "Import / export" }).click();
  await page.getByRole("link", { name: "JSON" }).click();
  await expect
    .poll(messages)
    .toContainEqual(
      expect.objectContaining({
        type: "export",
        format: "json",
        contents: expect.any(String),
      }),
    );
  await page.getByLabel("Close", { exact: true }).click();
  await page.getByLabel("Account", { exact: true }).click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect.poll(messages).toContainEqual({ type: "login" });
});
