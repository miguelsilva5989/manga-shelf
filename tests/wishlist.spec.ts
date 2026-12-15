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
  const dialog = page.getByRole("dialog", { name: "More like this" });
  const select = dialog.getByLabel("Recommendation age filter");
  await expect(select).toHaveValue("Mature");
  await expect(dialog.getByRole("article").first()).toContainText("Sex comedy");
  await expect(dialog).not.toContainText("Dorohedoro");
  const pick = dialog.getByRole("article").first();
  await expect(pick.getByRole("link", { name: /on Amazon/ })).toHaveAttribute(
    "href",
    /^https:\/\/www\.amazon\.[a-z.]+\/s\?k=9781648277856$/,
  );
  await expect(pick.getByRole("link", { name: /on Libristo/ })).toHaveAttribute(
    "href",
    "https://www.google.com/search?q=Libristo+The+Witches+of+Adamas+vol+1",
  );
  await expect(pick.getByRole("link", { name: /Publisher/ })).toBeVisible();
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
  await expect(page.getByRole("dialog", { name: seed.title })).toBeVisible();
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

test("wishlist art and shopping follow the saved edition and marketplace", async ({
  page,
}) => {
  const entries = [
    {
      id: 502,
      title: "I Don’t Know, Yoshida",
      volume: "1",
      edition: "Ghost Ship",
      language: "en",
      isbn: "9798897655687",
      kind: "Manga",
    },
    {
      id: 503,
      title: "Pluma & tinta",
      volume: "3",
      edition: "Editorial",
      language: "es",
      binding: "Hardcover",
      isbn: "",
      kind: "Manga",
    },
    {
      id: 504,
      title: "A series",
      volume: "",
      edition: "",
      language: "",
      isbn: "",
      kind: "Book",
    },
  ];
  await page.route("**/api/wishlist", (route) =>
    route.fulfill({ json: entries }),
  );
  await page.route("**/api/marketplace", (route) =>
    route.fulfill({ json: { region: "co.uk" } }),
  );
  await page.route("**/api/wishlist/*/cover", (route) =>
    route.request().url().endsWith("/502/cover")
      ? route.fulfill({
          contentType: "image/svg+xml",
          body: '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="150"></svg>',
        })
      : route.fulfill({ status: 404 }),
  );
  await page.goto("/");
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await page.getByRole("button", { name: /^Wishlist/ }).click();
  const dialog = page.getByRole("dialog"),
    rows = dialog.getByRole("article");
  const cover = rows.first().getByRole("img", { name: /Yoshida cover/ });
  await expect(cover).toHaveAttribute("src", "/api/wishlist/502/cover");
  await expect
    .poll(() => cover.evaluate((img) => (img as HTMLImageElement).naturalWidth))
    .toBe(100);
  await expect(rows.nth(1).getByLabel("Cover unavailable")).toBeVisible();
  for (const [i, [search, titleSearch]] of [
    ["9798897655687", "Libristo I Don’t Know, Yoshida vol 1"],
    [
      "Pluma & tinta Vol. 3 Spanish Editorial Hardcover",
      "Libristo Pluma & tinta vol 3 Spanish",
    ],
    ["A series", "Libristo A series"],
  ].entries()) {
    const amazon = rows.nth(i).getByRole("link", { name: /on Amazon.co.uk/ });
    const libristo = rows.nth(i).getByRole("link", { name: /on Libristo/ });
    await expect(amazon).toHaveAttribute(
      "href",
      "https://www.amazon.co.uk/s?" + new URLSearchParams({ k: search }),
    );
    await expect(libristo).toHaveAttribute(
      "href",
      "https://www.google.com/search?" +
        new URLSearchParams({ q: titleSearch }),
    );
    for (const link of [amazon, libristo])
      await expect(link).toHaveAttribute("target", "_blank");
  }
  for (const width of [320, 390, 768, 1300]) {
    await page.setViewportSize({ width, height: 844 });
    expect(
      await dialog.evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBeLessThanOrEqual(1);
  }
  await page.getByLabel("Filter wishlist").fill("Yoshida");
  await expect(rows).toHaveCount(1);
  await expect(cover).toBeVisible();
});
