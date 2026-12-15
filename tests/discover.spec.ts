import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { readingList } from "../src/reading-list";
import { validCode } from "../src/books";
test.use({
  baseURL: "http://127.0.0.1:7480",
  viewport: { width: 390, height: 844 },
});
const example = {
  title: "Magus of the Library",
  edition: "Kodansha Comics",
  volume: "1",
  language: "en",
  kind: "Manga",
  isbn: "",
};
const titles = [
  example.title,
  "Please Put Them On, Takamine-san",
  "My Dress-Up Darling",
  "Parallel Paradise",
  "Unknown series",
  "Magi: The Labyrinth of Magic",
];
const books = titles.map((title, i) => ({ ...example, title, id: 600 + i }));
test("reading picks have valid print ISBNs and publisher references", () => {
  for (const [title, , rating, url, isbn] of readingList) {
    if (!isbn) continue;
    expect(validCode(isbn), title).toBe(true);
    expect(rating).toBeTruthy();
    expect(url).toMatch(
      /^https:\/\/(www.viz.com|yenpress.com|sevenseasentertainment.com)\//,
    );
  }
});
test("age and genre filters distinguish unverified editions and apply to recommendations", async ({
  page,
}) => {
  await page.route("**/api/books", (route) =>
    route.fulfill({
      json: [...books, { ...books[3], id: 888, language: "es" }],
    }),
  );
  await page.goto("/");
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  const rows = page.locator(".series");
  await expect(rows).toHaveCount(7);
  await expect(page.locator(".adult-badge")).toHaveCount(3);
  await expect(rows.filter({ hasText: "Takamine" })).toContainText("18+");
  await page.getByLabel("Age filter", { exact: true }).selectOption("Mature");
  await expect(rows).toHaveCount(3);
  await page.getByLabel("Genre filter").selectOption("Romance");
  await expect(rows).toHaveCount(2);
  await page.getByLabel("Genre filter").selectOption("");
  await page.getByLabel("Age filter", { exact: true }).selectOption("nonadult");
  await expect(rows).toHaveCount(2);
  await page.getByRole("button", { name: "Suggest manga" }).click();
  const dialog = page.getByRole("dialog", {
    name: /What to read next|More like this/,
  });
  await expect(dialog.locator("article")).toHaveCount(4);
  await expect(dialog.locator(".adult-text")).toHaveCount(0);
  await expect(dialog).not.toContainText("Magi: The Labyrinth");
  await page.keyboard.press("Escape");
  await page.getByLabel("Age filter", { exact: true }).selectOption("");
  await page.getByLabel("Sort by Age rating").click();
  await expect(rows.last()).toContainText("Unknown series");
  await page.getByLabel("Group by Genre").click();
  await expect(
    page.locator(".bucket h3").filter({ hasText: "Fantasy" }),
  ).toHaveCount(1);
  await rows.filter({ hasText: "Magus" }).click();
  await page.getByRole("button", { name: "More like this" }).click();
  await expect(dialog).toContainText("Magus of the Library");
  await expect(dialog.getByRole("article").first()).toContainText("Fantasy");
  await expect(dialog).not.toContainText("Magi: The Labyrinth");
  await dialog.getByRole("button", { name: "Review vol. 1" }).first().click();
  await expect(page.getByPlaceholder("Series title")).not.toHaveValue("");
  await expect(page.getByLabel("ISBN-13", { exact: true })).toHaveValue(
    /^97[89]\d{10}$/,
  );
  await expect(
    page.getByRole("button", { name: "Add to shelf" }),
  ).toBeEnabled();
  await page.keyboard.press("Escape");
  for (const width of [320, 375, 390, 768, 1024, 1366]) {
    await page.setViewportSize({ width, height: 844 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      ),
      String(width),
    ).toBeLessThanOrEqual(1);
  }
});
test("custom genre and rating persist on the series and export", async ({
  page,
  request,
}) => {
  const title = "Rating " + randomUUID(),
    headers = { "X-Shelf": "1" };
  const mine = async () =>
    (await (await request.get("/api/books")).json()).filter(
      (b: any) => b.title === title,
    );
  try {
    expect(
      (
        await request.post("/api/books", {
          headers,
          data: [
            { ...example, title },
            { ...example, title, volume: "2" },
          ],
        })
      ).ok(),
    ).toBe(true);
    await page.goto("/");
    await page.locator(".series").filter({ hasText: title }).click();
    await page.getByRole("button", { name: "Organize" }).click();
    await page.getByLabel("Genre", { exact: true }).fill("Adventure");
    await page
      .getByRole("combobox", { name: "Age rating", exact: true })
      .selectOption("18+");
    await page.getByRole("button", { name: "Apply to 2 volumes" }).click();
    await expect(page.getByText("Collection updated")).toBeVisible();
    await page.reload();
    await expect(
      page.locator(".series").filter({ hasText: title }),
    ).toContainText("18+");
    for (const b of await mine())
      expect(b).toMatchObject({ genre: "Adventure", rating: "18+" });
    const exported = await (
      await request.get("/api/export?format=json")
    ).json();
    expect(exported.find((b: any) => b.title === title)).toMatchObject({
      rating: "18+",
      genre: "Adventure",
    });
  } finally {
    for (const b of await mine())
      await request.delete("/api/books/" + b.id, { headers });
  }
});
