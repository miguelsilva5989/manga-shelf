import { test, expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
test.use({
  baseURL: "http://127.0.0.1:7480",
  viewport: { width: 390, height: 844 },
});
const headers = { "X-Shelf": "1" };
const isbn = "9781975363178";
const code2 = "9781421536255";
async function scan(page: Page) {
  await page.getByText("Scan barcode", { exact: true }).click();
  await page.locator("dialog input[type=file]").setInputFiles("tests/oshi.png");
}

test("barcode fills a missing ISBN without replacing the shelf entry or a concurrent update", async ({
  page,
  request,
}) => {
  const title = "Link test " + randomUUID();
  const saved = {
    title,
    volume: "1",
    edition: "VIZ",
    language: "en",
    kind: "Manga",
    binding: "Paperback",
    isbn: "",
  };
  const all = async () => await (await request.get("/api/books")).json();
  const mine = async () => (await all()).filter((b: any) => b.title === title);
  test.skip(
    (await all()).some((b: any) => [isbn, code2].includes(b.isbn)),
    "ISBN fixture already in use",
  );
  try {
    expect(
      (await request.post("/api/books", { headers, data: [saved] })).ok(),
    ).toBe(true);
    const [original] = await mine();
    await page.route("**/api/isbn/" + isbn, (r) =>
      r.fulfill({
        json: { ...saved, edition: "VIZ Media", binding: "", isbn },
      }),
    );
    await page.goto("/");
    await scan(page);
    await expect(page.getByText(/ISBN missing/)).toBeVisible();
    expect((await mine())[0].isbn).toBe("");
    await page
      .getByRole("button", { name: "Add ISBN to existing book" })
      .click();
    await expect(page.getByText(/ISBN added to/)).toBeVisible();
    const updated = await mine();
    expect(updated).toHaveLength(1);
    expect(updated[0]).toMatchObject({ ...saved, id: original.id, isbn });
    const stale = await request.put("/api/books/" + original.id + "/isbn", {
      headers,
      data: { ...saved, isbn: code2 },
    });
    expect(stale.status()).toBe(409);
    expect((await mine())[0].isbn).toBe(isbn);
    await page.reload();
    await scan(page);
    await expect(page.getByText(/Already on your shelf/)).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Add to shelf" }),
    ).toBeDisabled();
    await expect(page.locator(".isbn-target")).toHaveCount(0);
  } finally {
    for (const b of await mine())
      await request.delete("/api/books/" + b.id, { headers });
  }
});

test("different editions require confirmation and leave both language and publisher intact", async ({
  page,
}) => {
  const saved = {
    id: 501,
    title: "Alternate",
    volume: "1",
    edition: "Editorial",
    language: "es",
    kind: "Manga",
    isbn: "",
  };
  await page.route("**/api/books", (r) => r.fulfill({ json: [saved] }));
  await page.route("**/api/isbn/" + isbn, (r) =>
    r.fulfill({ json: { ...saved, language: "en", edition: "Other", isbn } }),
  );
  let attached: any;
  await page.route("**/api/books/501/isbn", (r) => {
    attached = r.request().postDataJSON();
    return r.fulfill({ json: true });
  });
  await page.goto("/");
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.locator(".series")).toContainText("Alternate");
  await scan(page);
  await expect(
    page.getByText("Check the edition before linking"),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Add separate book" }),
  ).toBeEnabled();
  await page.getByRole("button", { name: "Review match" }).click();
  expect(attached).toBeUndefined();
  await page.getByRole("button", { name: "Confirm ISBN update" }).click();
  await expect(page.getByText(/ISBN added to/)).toBeVisible();
  expect(attached).toMatchObject({
    language: "es",
    edition: "Editorial",
    isbn,
  });
});

test("cached ISBN matches work without a catalog call and stay in the right format", async ({
  page,
}) => {
  const item = {
    id: 502,
    title: "Shared name",
    volume: "1",
    edition: "Yen On",
    language: "en",
    kind: "Novel",
    isbn: "",
  };
  const report = {
    checked: "2025-02-02",
    partial: false,
    source: "Test",
    url: "https://example.org",
    releases: [
      { number: 1, date: "2025-01-01", isbn, url: "https://example.org" },
    ],
  };
  await page.route("**/api/books", (r) =>
    r.fulfill({
      json: [
        { ...item, id: 503, kind: "Manga" },
        { ...item, report },
      ],
    }),
  );
  let online = false;
  await page.route("**/api/isbn/*", (r) => {
    online = true;
    return r.abort();
  });
  await page.goto("/");
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.locator(".series")).toHaveCount(2);
  await scan(page);
  await expect(page.locator(".isbn-target")).toHaveCount(1);
  await expect(page.locator(".isbn-target")).toContainText("Novel");
  await expect(
    page.getByRole("button", { name: "Add ISBN to existing book" }),
  ).toBeEnabled();
  expect(online).toBe(false);
});

test("manual novel suggestions keep numbered series separate from standalone books", async ({
  page,
}) => {
  await page.route("**/api/suggest?*", (r) =>
    r.fulfill({
      json: [
        {
          title: "Lord of Mysteries",
          language: "en",
          kind: "Novel",
          binding: "Paperback",
          edition: "Yen On",
          volume: "",
          standalone: false,
        },
        {
          title: "Another book",
          language: "en",
          kind: "Book",
          volume: "",
          standalone: true,
        },
      ],
    }),
  );
  await page.goto("/");
  await page.getByText("Add manually", { exact: true }).click();
  const title = page.getByPlaceholder("Series title");
  await title.fill("lord of mysteries");
  await page.getByRole("button", { name: /Lord of Mysteries.*Novel/ }).click();
  await expect(
    page.getByRole("combobox", { name: "Type", exact: true }),
  ).toHaveValue("Novel");
  await expect(page.getByLabel("Edition or publisher")).toHaveValue("Yen On");
  await expect(page.getByLabel("Volume", { exact: true })).toBeEnabled();
  await page.getByLabel("Volume", { exact: true }).fill("1");
  await expect(
    page.getByRole("button", { name: "Add to shelf" }),
  ).toBeEnabled();
  await title.fill("Another book");
  await page.getByRole("button", { name: /Another book.*Catalog/ }).click();
  await expect(
    page.getByRole("combobox", { name: "Type", exact: true }),
  ).toHaveValue("Book");
  await expect(page.getByLabel("Volume", { exact: true })).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Add to shelf" }),
  ).toBeEnabled();
});

test("manual ISBN entry offers the update next to the ISBN field", async ({
  page,
}) => {
  const item = {
    id: 505,
    title: "Serenity",
    kind: "Book",
    volume: "",
    language: "en",
    edition: "Press",
    isbn: "",
  };
  await page.route("**/api/books", (r) => r.fulfill({ json: [item] }));
  await page.route("**/api/suggest?*", (r) => r.fulfill({ json: [] }));
  await page.goto("/");
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.locator(".series")).toContainText("Serenity");
  await page.getByText("Add manually", { exact: true }).click();
  await page.getByPlaceholder("Series title").fill("Serenity");
  await page.getByRole("button", { name: /Serenity.*On your shelf/ }).click();
  await expect(
    page.getByRole("button", { name: /Standalone · no volume number/ }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.getByLabel("ISBN-13", { exact: true }).fill(isbn);
  await expect(
    page
      .locator(".field:has(#volume-isbn) + .isbn-match")
      .getByRole("button", { name: "Add ISBN to existing book" }),
  ).toBeEnabled();
  await expect(page.getByRole("button", { name: "Add to shelf" })).toHaveCount(
    0,
  );
});
