import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
test.use({
  baseURL: "http://127.0.0.1:7480",
  viewport: { width: 390, height: 844 },
});
test("manual title suggestions and photo one-shots need no invented volume", async ({
  page,
}) => {
  await page.route("**/api/suggest?*", (r) =>
    r.fulfill({
      json: [
        {
          title: "Look Back",
          volume: "",
          edition: "VIZ",
          language: "en",
          kind: "Manga",
        },
      ],
    }),
  );
  await page.goto("/");
  await page.getByText("Add manually", { exact: true }).click();
  await page.getByPlaceholder("Series title").fill("look");
  await page.getByRole("button", { name: /Look Back.*Catalog/ }).click();
  await expect(
    page.getByRole("button", { name: "Add to shelf" }),
  ).toBeEnabled();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await page.route("**/api/scan", (r) =>
    r.fulfill({
      json: ["Look Back", "Goodbye, Eri"].map((title) => ({
        title,
        volume: "1",
        edition: "VIZ",
        language: "en",
        isbn: "",
      })),
    }),
  );
  await page.getByRole("button", { name: /Scan bookshelf/ }).click();
  const key = page.locator("dialog summary");
  if (await key.count()) await key.click();
  await page.getByLabel(/OpenAI API key/).fill("test-only");
  await page
    .locator("dialog input[type=file]")
    .last()
    .setInputFiles("public/512.png");
  await page.getByRole("button", { name: "Analyze photo" }).click();
  await expect(page.getByPlaceholder("One-shot")).toHaveCount(2);
  await expect(
    page.getByRole("button", { name: "Add 2 volumes" }),
  ).toBeEnabled();
});
test("cover misses, release inbox, achievement progress and value", async ({
  page,
}) => {
  const d = new Date();
  d.setDate(d.getDate() + 2);
  const date = d.toISOString().slice(0, 10);
  const book = {
    id: 123,
    title: "Cover test",
    volume: "1",
    edition: "VIZ",
    language: "en",
    isbn: "",
    lookupIssue: "unmatched",
    retryAt: Math.round(Date.now() / 1000) + 600,
    report: {
      source: "VIZ",
      url: "https://example.org",
      checked: "2025-01-01",
      releases: [{ number: 2, date, url: "https://example.org" }],
    },
  };
  await page.route("**/api/books", (r) => r.fulfill({ json: [book] }));
  await page.route("**/api/books/123/retry-cover", (r) => {
    book.lookupIssue = "";
    return r.fulfill({ json: true });
  });
  await page.goto("/");
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await page.getByText("1 cover needs attention").click();
  await expect(page.getByText(/No matching cover/)).toBeVisible();
  await expect(page.getByText(/Next retry/)).toBeVisible();
  await page.getByRole("button", { name: "Retry now" }).click();
  await expect(page.getByText("Finding 1 cover…")).toBeVisible();
  await page.getByLabel("Release notifications, 1 unread").click();
  await page.getByText("Mark all read").click();
  await page.keyboard.press("Escape");
  await expect(
    page.getByLabel("Release notifications, 0 unread"),
  ).toBeVisible();
  await page.getByLabel(/Collection achievements,/).click();
  await expect(page.getByText("First paw print")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByLabel(/Estimated collection value /).click();
  await page.getByLabel("Paperback / unknown").fill("19.75");
  await expect(page.locator(".value-head strong")).toContainText("19.75");
  await page.keyboard.press("Escape");
  for (const width of [320, 375, 430, 810, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    expect(await page.evaluate(() => document.body.scrollWidth)).toBe(width);
  }
});
test("CSV import preview skips duplicates and exports a portable one-shot", async ({
  page,
  request,
}) => {
  const title = "Transfer " + randomUUID();
  const headers = { "X-Shelf": "1" };
  try {
    await page.goto("/");
    await page.getByLabel("Import / export").click();
    await page.getByLabel("Import file").setInputFiles({
      name: "shelf.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(
        "title,volume,label\n" + title + ",,Gift\n" + title + ",,Gift\n",
      ),
    });
    await expect(page.getByText(/1 new · 1 duplicate/)).toBeVisible();
    await page.getByRole("button", { name: "Import 1 book" }).click();
    await expect(
      page.locator(".series").filter({ hasText: title }),
    ).toContainText("One-shot");
    const result = (await (await request.get("/api/export")).json()).find(
      (b: any) => b.title === title,
    );
    expect(result).toMatchObject({ title, volume: "", label: "Gift" });
    expect(result.id).toBeUndefined();
    const csv = await (await request.get("/api/export?format=csv")).text();
    expect(csv).toContain(title + ",");
    const preview = await request.post("/api/import?preview=1", {
      headers,
      data: Array.from({ length: 110 }, (_, i) => ({
        title,
        volume: String(i + 1),
      })),
    });
    expect((await preview.json()).length).toBe(110);
  } finally {
    for (const b of await (await request.get("/api/books")).json())
      if (b.title === title)
        await request.delete("/api/books/" + b.id, { headers });
  }
});
