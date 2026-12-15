import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";

test.use({
  baseURL: "http://127.0.0.1:7480",
  viewport: { width: 390, height: 844 },
});
test("tooltips, accessible help and interface language persist independently", async ({
  page,
}) => {
  await page.goto("/");
  const audit = page.getByRole("button", { name: "Shelf audit", exact: true });
  await audit.hover();
  await expect(page.getByRole("tooltip")).toContainText("Scan or tick");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("tooltip")).not.toBeVisible();
  await page.getByRole("button", { name: "Library guide" }).click();
  await expect(page.getByRole("dialog")).toContainText("Scan or tick");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Account", exact: true }).click();
  await page.getByLabel("Interface language").selectOption("es");
  await expect(page.locator("html")).toHaveAttribute("lang", "es");
  await page.reload();
  await page.getByRole("button", { name: "Inventario" }).click();
  await expect(page.getByRole("dialog")).toContainText("Inventario");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /^Prestados/ }).click();
  await expect(
    page.locator(".tracking-filters button[aria-pressed=true]"),
  ).toContainText("Prestados");
  await expect(page.locator("body")).toHaveJSProperty("scrollWidth", 390);
});
test("individual and whole series moves, descriptions and loan shortcut", async ({
  page,
  request,
}) => {
  const headers = { "X-Shelf": "1" };
  const title = "Locations " + randomUUID();
  const created = await request.post("/api/books", {
    headers,
    data: ["1", "2"].map((volume) => ({
      title,
      volume,
      kind: "Manga",
      language: "en",
      edition: "VIZ",
      isbn: "",
    })),
  });
  expect(created.ok()).toBe(true);
  const books = (await (await request.get("/api/books")).json())
    .filter((b: any) => b.title === title)
    .sort((a: any, b: any) => a.volume.localeCompare(b.volume));
  const [one, two] = books;
  const locations = async () =>
    await (await request.get("/api/inventory")).json();
  try {
    await page.route("**/api/books/*/description", (r) =>
      r.fulfill({
        json: {
          text: "Catalog synopsis for " + r.request().url().split("/").at(-2),
          source: "Publisher",
          url: "https://example.org/",
        },
      }),
    );
    await page.goto("/");
    const card = page.locator(".collection-card").filter({ hasText: title });
    await card.locator(".series-toggle").click();
    const body = page.locator(".series-body");
    await body.getByRole("button", { name: "Organize" }).click();
    await body.getByLabel("Physical location").fill("Hall · 2");
    await body.getByLabel("Custom shelf").fill("Favorites");
    await body.getByRole("button", { name: "Apply to 2 volumes" }).click();
    await expect
      .poll(locations)
      .toMatchObject({ [one.id]: "Hall · 2", [two.id]: "Hall · 2" });
    await expect(body.locator(".locate-copy").first()).toHaveText("Hall · 2");
    await body.getByRole("button", { name: "View volume 1 details" }).click();
    const details = page.getByRole("dialog", { name: "Volume 1", exact: true });
    await expect(details.locator(".synopsis")).toContainText(
      "Catalog synopsis for " + one.id,
    );
    await details.getByLabel("Physical location").fill("Study");
    await details.getByText("Save location", { exact: true }).click();
    await expect(details).toContainText("Location saved");
    await details.getByLabel("Next owned volume").click();
    await expect(page.locator(".synopsis")).toContainText(
      "Catalog synopsis for " + two.id,
    );
    await expect(page.locator(".volume-location input")).toHaveValue(
      "Hall · 2",
    );
    await page.keyboard.press("Escape");
    await body.getByRole("button", { name: "Organize" }).click();
    await expect(body.getByLabel("Physical location")).toHaveAttribute(
      "placeholder",
      /Different locations/,
    );
    await body.getByLabel("Custom shelf").fill("Keepers");
    await body.getByRole("button", { name: "Apply to 2 volumes" }).click();
    await expect(body.locator(".organize")).toHaveCount(0);
    expect(await locations()).toMatchObject({
      [one.id]: "Study",
      [two.id]: "Hall · 2",
    });
    const stale = await request.put("/api/books/" + one.id + "/collection", {
      headers,
      data: {
        label: "Wrong",
        kind: "Manga",
        language: "en",
        move: {
          books: books.map((b: any) => ({ id: b.id, location: "Hall · 2" })),
          location: "Wrong",
        },
      },
    });
    expect(stale.status()).toBe(409);
    expect(await locations()).toMatchObject({
      [one.id]: "Study",
      [two.id]: "Hall · 2",
    });
    const updated = await (await request.get("/api/books")).json();
    expect(updated.find((b: any) => b.id === one.id)).toMatchObject({
      label: "Keepers",
      language: "en",
    });
    await request.put("/api/books/" + one.id + "/tracking", {
      headers,
      data: { borrower: "Reader A", lentOn: "2025-01-01" },
    });
    await page.reload();
    const loans = page
      .locator(".discover-tools button")
      .filter({ hasText: "On loan" });
    await expect(loans.locator("b")).toHaveText(/[1-9]/);
    await loans.click();
    const row = page.locator(".tracking-item").filter({ hasText: title });
    await expect(row).toContainText("Reader A");
    await row.locator("strong").click();
    await row.getByText("Mark returned").click();
    await expect(row).toHaveCount(0);
  } finally {
    for (const book of books)
      await request.delete("/api/books/" + book.id, { headers });
  }
});

test("keyboard focus marks the title and only wide headers show summaries", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 860 });
  await page.route("**/api/books", (route) =>
    route.fulfill({
      json: [
        {
          id: 42342,
          title: "[Oshi no Ko]",
          language: "en",
          kind: "Manga",
          volume: "1",
          edition: "Yen Press",
          isbn: "9781975363178",
        },
      ],
    }),
  );
  await page.goto("/");
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  const toggle = page.locator(".series-toggle");
  await toggle.focus();
  await expect(toggle).toHaveCSS("outline-style", "none");
  await expect(page.locator(".series .book-name")).toHaveCSS(
    "text-decoration-line",
    "underline",
  );
  await page.keyboard.press("Enter");
  const summary = page.locator(".series-summary");
  await expect(summary).toBeVisible();
  await expect(summary).toContainText("Ai Hoshino");
  const info = page
    .locator(".series-overview .series-info,.expanded .series-info")
    .first();
  const box = await info.boundingBox();
  expect((await summary.boundingBox())!.x).toBeGreaterThan(box!.x + box!.width);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(summary).toBeHidden();
  await page.locator(".volume-cover").click();
  await expect(page.locator(".synopsis")).toBeVisible();
});
