import { test, expect } from "@playwright/test";

test.use({
  baseURL: "http://127.0.0.1:7480",
  viewport: { width: 390, height: 844 },
});
const books = ["Art book", "Novel", "Manga", "Comic"].map((kind, i) => ({
  id: 450 + i,
  title: ["Art of Winter", "Spring", "Summer", "Autumn"][i],
  volume: kind === "Art book" ? "" : "1",
  kind,
  edition: "Print",
  language: i === 1 ? "es" : "en",
  isbn: "",
  label: i === 0 ? "Novel" : "Other",
}));

test("category pins persist across reloads, respect grouping and leave collapsed groups closed", async ({
  page,
  request,
}) => {
  const before = await (await request.get("/api/pins")).json();
  test.skip(
    JSON.stringify(before.kind) !== '["manga"]' ||
      before.language?.length > 0 ||
      before.label?.length > 0,
    "Existing shelf pins",
  );
  const save = (by: string, name: string, pinned: boolean) =>
    request.put("/api/pins", {
      headers: { "X-Shelf": "1" },
      data: { by, name, pinned },
    });
  await page.route("**/api/books", (route) => route.fulfill({ json: books }));
  const load = async () => {
    await page.goto("/");
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  };
  const names = page.locator(".bucket h3 strong");
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  try {
    await load();
    await expect(names).toHaveText(["Manga", "Comic", "Novel", "Art book"]);
    await click("Novel 1 series · 1 volume");
    await click("Pin Novel to top");
    await expect(names).toHaveText(["Novel", "Manga", "Comic", "Art book"]);
    await expect(
      page.locator(".bucket").first().locator(".series-grid"),
    ).toBeHidden();
    await click("Pin Art book to top");
    await expect(names.first()).toHaveText("Art book");
    await click("Unpin Art book");
    await expect(names.last()).toHaveText("Art book");
    await load();
    await expect(names).toHaveText(["Novel", "Manga", "Comic", "Art book"]);
    await click("Group by Custom shelf");
    await expect(
      page.getByRole("button", { name: "Pin Novel to top" }),
    ).toHaveAttribute("aria-pressed", "false");
    await click("Group by Language");
    await click("Pin Spanish to top");
    await expect(names.first()).toHaveText("Spanish");
    await click("Group by All series");
    await expect(page.locator(".group-pin")).toHaveCount(0);
    await click("Group by Type");
    await expect(names.first()).toHaveText("Novel");
    await page.getByLabel("Search title or ISBN").fill("Autumn");
    await click("Pin Comic to top");
    await expect(
      page.getByRole("button", { name: "Unpin Comic" }),
    ).toBeVisible();
    await page.getByLabel("Search title or ISBN").fill("");
    await expect(names).toHaveText(["Comic", "Novel", "Manga", "Art book"]);
    await click("Detailed cards");
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth,
        ),
      ).toBeLessThanOrEqual(1);
    }
    await save("kind", "comic", false);
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(names.first()).toHaveText("Novel");
    await click("Unpin Novel");
    await expect(names).toHaveText(["Manga", "Comic", "Novel", "Art book"]);
    expect((await save("all", "All series", true)).status()).toBe(400);
    expect((await save("label", " ", true)).status()).toBe(400);
  } finally {
    for (const name of ["comic", "novel", "art book"])
      await save("kind", name, false);
    await save("language", "spanish", false);
  }
});
