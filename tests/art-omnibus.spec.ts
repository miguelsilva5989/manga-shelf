import { test, expect } from "@playwright/test";
test.use({
  baseURL: "http://127.0.0.1:7480",
  viewport: { width: 390, height: 844 },
});
test("art books preserve game numbers and use standalone defaults", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByText("Add manually", { exact: true }).click();
  await page.getByPlaceholder("Series title").fill("the art of stalker 2");
  await page.getByRole("button", { name: /The Art of S.*Art book/ }).click();
  await expect(
    page.getByRole("combobox", { name: "Type", exact: true }),
  ).toHaveValue("Art book");
  await expect(page.getByLabel("Volume", { exact: true })).toBeDisabled();
  await expect(page.getByLabel("ISBN-13", { exact: true })).toHaveValue(
    "9781506739601",
  );
  await expect(
    page.getByRole("button", { name: "Add to shelf" }),
  ).toBeEnabled();
});
test("omnibus editions list and add paired ranges, never invented singles", async ({
  page,
}) => {
  const report = {
    checked: "2026-01-01",
    source: "Seven Seas",
    url: "https://sevenseasentertainment.com/series/darling-in-the-franxx/",
    releases: [
      "9781638581437",
      "9781638582977",
      "9781638586746",
      "9781638588528",
    ].map((isbn, i) => ({
      number: i * 2 + 1,
      volume: i * 2 + 1 + "-" + (i * 2 + 2),
      isbn,
      date: "2022-01-01",
      url: "https://example.org/",
    })),
  };
  await page.route("**/api/books", (route) =>
    route.fulfill({
      json: [
        {
          title: "Darling in the Franxx",
          volume: "1–2",
          edition: "Ghost Ship",
          kind: "Manga",
          language: "en",
          isbn: "",
          id: 880,
          report,
        },
      ],
    }),
  );
  await page.goto("/");
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.locator(".series")).toContainText(
    "Missing · 3-4, 5-6, 7-8",
  );
  await page.locator(".series-toggle").click();
  await expect(page.locator(".wanted button")).toHaveCount(3);
  await expect(
    page.locator(".shop-edition").getByRole("link", { name: /on Libristo/ }),
  ).toHaveAttribute(
    "href",
    "https://www.google.com/search?q=Libristo+Darling+in+the+Franxx+vol+3-4",
  );
  await expect(page.locator(".owned-book")).toContainText("9781638581437");
  await page.getByRole("button", { name: "Add volume 3-4" }).click();
  await expect(page.getByLabel("Volume", { exact: true })).toHaveValue("3-4");
  await expect(page.getByLabel("ISBN-13", { exact: true })).toHaveValue(
    "9781638582977",
  );
});
