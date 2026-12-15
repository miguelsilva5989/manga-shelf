import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
test.use({
  baseURL: "http://127.0.0.1:7480",
  viewport: { width: 390, height: 844 },
});
const headers = { "X-Shelf": "1" };
test("mature romantic comedy uses tone, not just age or fantasy", async ({
  page,
}) => {
  const seed = {
    title: "Please Put Them On, Takamine-san",
    language: "en",
    edition: "Yen Press",
    kind: "Manga",
    volume: "1",
    id: 557,
    isbn: "",
  };
  await page.route("**/api/books", (route) => route.fulfill({ json: [seed] }));
  await page.route("**/api/wishlist", (route) =>
    route.fulfill({
      json:
        route.request().method() === "POST"
          ? [{ ...route.request().postDataJSON(), id: 992 }]
          : [],
    }),
  );
  await page.goto("/");
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await page.locator(".series-toggle").click();
  await page.getByRole("button", { name: "More like this" }).click();
  const dialog = page.getByRole("dialog");
  const select = dialog.getByLabel("Recommendation age filter");
  await expect(select).toHaveValue("Mature");
  await expect(dialog.getByRole("article").first()).toContainText("Sex comedy");
  await expect(dialog).not.toContainText("Dorohedoro");
  await expect(dialog).not.toContainText("Hell’s Paradise");
  await expect(dialog).not.toContainText("Kaguya-sama");
  await dialog
    .getByRole("button", { name: /Add to wishlist/ })
    .first()
    .click();
  await expect(
    dialog.getByRole("button", { name: /On wishlist/ }),
  ).toBeVisible();
  await select.focus();
  expect(
    await select.evaluate((el) =>
      parseFloat(getComputedStyle(el).outlineOffset),
    ),
  ).toBeLessThanOrEqual(0);
  await select.selectOption("");
  await expect(dialog.getByRole("article").first()).toContainText("Sex comedy");
  await expect(dialog).not.toContainText("Dorohedoro");
  await select.selectOption("Teen");
  await expect(dialog).not.toContainText("Sex comedy");
  await expect(dialog).toContainText("Kaguya-sama");
  await page.keyboard.press("Escape");
  await page.getByLabel("Search title or ISBN").fill("A new series");
  await page.getByRole("button", { name: "Search catalog" }).click();
  await expect(page.getByPlaceholder("Series title")).toHaveValue(
    "A new series",
  );
  await expect(
    page.getByRole("button", { name: /Add to wishlist · A new series/ }),
  ).toBeVisible();
});
test("search result can be wished, reviewed and owned without a duplicate or premature shelf count", async ({
  page,
  request,
}) => {
  const title = "Wish test " + randomUUID();
  const get = async (path: string) =>
    (await (await request.get("/api/" + path)).json()).filter(
      (b: any) => b.title === title,
    );
  const book = {
    title,
    volume: "1",
    edition: "Test Books",
    kind: "Book",
    language: "en",
    standalone: false,
    isbn: "",
  };
  try {
    await page.route("**/api/suggest?*", (route) =>
      route.fulfill({ json: [book] }),
    );
    await page.goto("/");
    await page.getByText("Add manually", { exact: true }).click();
    await page.getByPlaceholder("Series title").fill(title);
    await page.locator(".suggest-row .wish-button").click();
    await expect(page.locator(".suggest-row .wish-button")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(await get("books")).toHaveLength(0);
    await request.post("/api/wishlist", { headers, data: book });
    expect(await get("wishlist")).toHaveLength(1);
    await page.reload();
    await page.getByRole("button", { name: /^Wishlist/ }).click();
    const row = page.locator(".wish-list article").filter({ hasText: title });
    await row.getByRole("button", { name: "Review & add" }).click();
    await expect(page.getByPlaceholder("Series title")).toHaveValue(title);
    await page.getByRole("button", { name: "Add to shelf" }).click();
    await expect(
      page.locator(".series").filter({ hasText: title }),
    ).toBeVisible();
    expect(await get("books")).toHaveLength(1);
    expect(await get("wishlist")).toHaveLength(0);
  } finally {
    for (const path of ["books", "wishlist"])
      for (const b of await get(path))
        await request.delete("/api/" + path + "/" + b.id, { headers });
  }
});
