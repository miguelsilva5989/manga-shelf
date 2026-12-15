import { test, expect } from "@playwright/test";

test.use({
  baseURL: "http://127.0.0.1:7480",
  viewport: { width: 390, height: 844 },
});

test("series and subtitle searches offer an editable print volume even if another volume is owned", async ({
  page,
}) => {
  const series = {
    title: "Lord of Mysteries",
    kind: "Novel",
    language: "en",
    binding: "Paperback",
    edition: "Yen On",
    standalone: false,
  };
  await page.route("**/api/books", (route) =>
    route.fulfill({
      json: [{ ...series, id: 505, volume: "2", isbn: "9798855414271" }],
    }),
  );
  await page.goto("/");
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.locator(".series")).toContainText(series.title);
  await page.getByText("Add manually", { exact: true }).click();
  const title = page.getByPlaceholder("Series title");
  await title.fill("lord of mysteries");
  const results = page.locator(".suggestions");
  await expect(
    results.getByText("The Clown, Part I", { exact: true }),
  ).toBeVisible();
  await expect(
    results.getByText("The Clown, Part II", { exact: true }),
  ).toBeVisible();
  await title.fill("The Clown part 1");
  await expect(results.locator(".choose-suggestion")).toHaveCount(1);
  await results.getByRole("button", { name: /The Clown, Part I/ }).click();
  await expect(title).toHaveValue(series.title);
  await expect(page.getByLabel("Edition or publisher")).toHaveValue("Yen On");
  await expect(
    page.getByRole("combobox", { name: "Type", exact: true }),
  ).toHaveValue("Novel");
  const code = page.getByLabel("ISBN-13", { exact: true });
  await expect(code).toHaveValue("9798855413779");
  await expect(code).toBeEditable();
  const volume = page.getByLabel("Volume", { exact: true });
  await expect(volume).toHaveValue("1");
  await expect(volume).toBeEditable();
  await expect(
    page.getByRole("button", { name: "Add to shelf" }),
  ).toBeEnabled();
  await volume.fill("3");
  await expect(code).toHaveValue("");
});

test("catalog outages allow a retry without losing the title or volume", async ({
  page,
}) => {
  let tries = 0;
  await page.route("**/api/suggest?*", (route) => {
    if (++tries === 1)
      return route.fulfill({ status: 503, json: { error: "Unavailable" } });
    return route.fulfill({
      json: [
        {
          title: "Demon Slayer: Kimetsu no Yaiba",
          kind: "Manga",
          language: "en",
          edition: "VIZ",
        },
      ],
    });
  });
  await page.goto("/");
  await page.getByText("Add manually", { exact: true }).click();
  const title = page.getByPlaceholder("Series title");
  const volume = page.getByLabel("Volume", { exact: true });
  await volume.fill("3");
  await title.fill("demon slayer");
  const results = page.locator(".suggestions");
  await results.getByRole("button", { name: "Try again" }).click();
  await results
    .getByRole("button", { name: /Demon Slayer: Kimetsu no Yaiba.*Catalog/ })
    .click();
  await expect(title).toHaveValue("Demon Slayer: Kimetsu no Yaiba");
  await expect(page.getByLabel("Edition or publisher")).toHaveValue("VIZ");
  await expect(volume).toHaveValue("3");
  await expect(
    page.getByRole("combobox", { name: "Language", exact: true }),
  ).toHaveValue("en");
});
