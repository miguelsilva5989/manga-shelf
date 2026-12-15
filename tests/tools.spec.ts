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
  await expect(page.getByPlaceholder("Series title")).toBeFocused();
  await page.keyboard.type("look");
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

test("navbar groups library tools and achievements track separate editions", async ({
  page,
}) => {
  const checks = {
    source: "Catalog",
    url: "https://example.org",
    checked: "2026-01-01",
    partial: true,
    releases: [1, 2, 3, 4, 5].map((number) => ({
      number,
      date: "2025-01-01",
      isbn: "",
      url: "https://example.org",
    })),
  };
  const make = (id: number, volume: string, language = "en") => ({
    id,
    title: "Test series",
    volume,
    language,
    edition: "Press",
    kind: "Manhwa",
    artwork: true,
    isbn: "",
  });
  const books = [
    { ...make(1, "1"), report: checks },
    make(2, "2"),
    make(3, "3"),
    make(4, "4"),
    make(5, "5", "es"),
    { ...make(6, ""), title: "One-shot A" },
    { ...make(7, ""), title: "One-shot B" },
  ];
  await page.route("**/api/books", (route) => route.fulfill({ json: books }));
  await page.route("**/api/books/*/cover*", (route) =>
    route.fulfill({ path: "public/192.png" }),
  );
  await page.goto("/");
  const refresh = () =>
    page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await refresh();
  const tools = page
    .getByRole("banner")
    .getByRole("navigation", { name: "Library tools" });
  await expect(tools.getByRole("button")).toHaveCount(4);
  await expect(page.locator("main .library-tools")).toHaveCount(0);
  for (const width of [
    320, 375, 430, 625, 826, 986, 1071, 1151, 1241, 1281, 1366,
  ]) {
    await page.setViewportSize({ width, height: 844 });
    const fits = await tools.evaluate((nav) => {
      const bar = nav.parentElement!.getBoundingClientRect();
      const controls = Array.from(nav.parentElement!.querySelectorAll("button"))
        .map((b) => b.getBoundingClientRect())
        .filter((r) => r.width);
      return (
        bar.height <= 120 &&
        controls.every(
          (r) => r.left >= bar.left - 1 && r.right <= bar.right + 1,
        )
      );
    });
    expect(fits, "navigation width " + width).toBe(true);
  }
  await page.setViewportSize({ width: 375, height: 844 });
  await tools.getByRole("button", { name: /Collection achievements/ }).click();
  const dialog = page.getByRole("dialog");
  const badge = (name: string) =>
    dialog
      .locator(".award")
      .filter({ has: page.getByText(name, { exact: true }) });
  await expect(dialog.locator(".award")).toHaveCount(40);
  await expect(badge("Parallel worlds")).toHaveAttribute(
    "data-complete",
    "true",
  );
  await expect(badge("One-shot wonder")).toHaveAttribute(
    "data-complete",
    "true",
  );
  await expect(badge("In a row")).toContainText("4 / 5");
  await expect(badge("Caught up")).toHaveAttribute("data-complete", "false");
  await dialog.getByRole("button", { name: "Next up" }).click();
  await expect(dialog.locator(".award").first()).toContainText("In a row");
  await expect(dialog.locator(".award[data-complete=true]")).toHaveCount(0);
  books.push(make(8, "5"));
  await refresh();
  await expect(badge("In a row")).toHaveCount(0);
  await expect(badge("Caught up")).toHaveCount(1);
  checks.partial = false;
  await refresh();
  await expect(badge("Caught up")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Unlocked", exact: true }).click();
  await expect(badge("Caught up")).toHaveCount(1);
  await expect(dialog.locator(".award[data-complete=false]")).toHaveCount(0);
});

test("release inbox shows the matching jacket, retries by ISBN and handles missing art", async ({
  page,
}) => {
  const date = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  const publisher = "https://dw9to29mmj727.cloudfront.net/products/";
  const fallback =
    "https://covers.openlibrary.org/b/isbn/9788467984484-M.jpg?default=false";
  const books = ["en", "es", "fr"].map((language, i) => ({
    id: i + 1,
    title: "Same series",
    language,
    kind: "Manga",
    volume: "1",
    edition: "Print",
    isbn: "",
    report: {
      source: "Catalog",
      url: "https://example.org",
      checked: date,
      releases: [
        {
          number: 2,
          date,
          url: "https://example.org/" + language,
          cover: i === 2 ? "" : publisher + language + ".jpg",
          isbn: ["9781974769148", "9788467984484", ""][i],
        },
      ],
    },
  }));
  await page.route("**/api/books", (route) => route.fulfill({ json: books }));
  await page.route(publisher + "en.jpg", (route) =>
    route.fulfill({ path: "public/192.png" }),
  );
  await page.route(publisher + "es.jpg", (route) =>
    route.fulfill({ status: 404 }),
  );
  await page.route(fallback, (route) =>
    route.fulfill({ path: "public/192.png" }),
  );
  await page.goto("/");
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await page.getByLabel("Release notifications, 3 unread").click();
  const alerts = page.locator(".release-alert");
  await expect(
    alerts.filter({ hasText: "English" }).locator("img"),
  ).toHaveAttribute("src", publisher + "en.jpg");
  const spanish = alerts.filter({ hasText: "Spanish" });
  await expect(spanish.locator("img")).toHaveAttribute("src", fallback);
  await expect(spanish.getByRole("link")).toHaveAttribute(
    "href",
    "https://example.org/es",
  );
  await expect(
    alerts.filter({ hasText: "French" }).getByLabel("Cover unavailable"),
  ).toBeVisible();
  await page.getByText("Mark all read").click();
  await expect(alerts.locator("img")).toHaveCount(2);
  await page.setViewportSize({ width: 320, height: 680 });
  expect(
    await alerts.evaluateAll((rows) =>
      rows.every((r) => r.scrollWidth <= r.clientWidth),
    ),
  ).toBe(true);
});
