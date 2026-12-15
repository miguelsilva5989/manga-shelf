import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";

test.use({
  baseURL: "http://127.0.0.1:7480",
  viewport: { width: 390, height: 844 },
});

test("volume progress, personal reviews and loans persist independently", async ({
  page,
  request,
}) => {
  const title = "Tracking " + randomUUID();
  const headers = { "X-Shelf": "1" };
  const created = await request.post("/api/books", {
    headers,
    data: [{ title, volume: "1", edition: "", isbn: "" }],
  });
  expect(created.ok()).toBe(true);
  const books = async () => (await request.get("/api/books")).json();
  const { id } = (await books()).find(
    (b: { title: string }) => b.title === title,
  );
  const path = "/api/books/" + id;
  const entry = async () => {
    const response = await request.get("/api/tracking");
    expect(response.headers()["cache-control"]).toContain("no-store");
    return (await response.json()).find((r: { id: number }) => r.id === id);
  };
  try {
    await page.goto("/");
    const card = page.locator(".collection-card").filter({ hasText: title });
    await card.locator(".series-toggle").click();
    const series = page.getByRole("dialog", { name: title });
    await series.getByRole("button", { name: "View volume 1 details" }).click();
    const modal = page.getByRole("dialog");
    await modal
      .getByRole("combobox", { name: "Reading status" })
      .selectOption("reading");
    await modal.getByLabel("Current page").fill("42");
    await modal.getByRole("button", { name: "4 stars" }).click();
    await modal
      .locator("summary")
      .filter({ hasText: "Private review" })
      .click();
    await modal.getByLabel("Private review").fill("Private impression");
    await modal.getByText("Lend this book").click();
    await modal.getByLabel("Borrower").fill("Example reader");
    await modal.getByLabel("Lent on").fill("2024-02-29");
    await modal.getByRole("button", { name: "Save changes" }).click();
    await expect(
      modal.getByRole("button", { name: "Mark returned" }),
    ).toBeVisible();
    await expect(modal.getByLabel("Current page")).toHaveValue("42");
    await page.keyboard.press("Escape");
    await expect(series).toContainText("On loan");
    await expect(series).not.toContainText("Example reader");
    const original = {
      id,
      status: "reading",
      page: 42,
      borrower: "Example reader",
      lentOn: "2024-02-29",
      stars: 4,
      review: "Private impression",
    };
    expect(await entry()).toEqual(original);
    const publicBooks = JSON.stringify(await books());
    expect(publicBooks).not.toContain("Private impression");
    expect(publicBooks).not.toContain("Example reader");

    await page.reload();
    await page.getByRole("button", { name: "Reading & loans" }).click();
    const row = modal.locator(".tracking-item").filter({ hasText: title });
    await expect(row).toContainText("Page 42");
    const filter = (name: RegExp) =>
      modal.locator(".tracking-filters button").filter({ hasText: name });
    await filter(/Rated/).click();
    await expect(row).toContainText("Private impression");
    await filter(/On loan/).click();
    await modal.getByLabel("Search books or borrowers").fill("Example reader");
    await row.locator("strong").click();
    await modal.getByRole("button", { name: "Mark returned" }).click();
    await expect(row).toHaveCount(0);
    expect(await entry()).toEqual({ ...original, borrower: "", lentOn: "" });
    await filter(/Reading/).click();
    await row.locator("strong").click();
    await modal
      .getByRole("combobox", { name: "Reading status" })
      .selectOption("completed");
    await row.getByRole("button", { name: "Save changes" }).click();
    await expect(row).toHaveCount(0);
    await filter(/Read$/).click();
    await expect(row).toContainText("Private impression");
    expect(await entry()).toEqual({
      ...original,
      status: "completed",
      page: 0,
      borrower: "",
      lentOn: "",
    });
    expect(
      await modal.evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBeLessThanOrEqual(1);
  } finally {
    await request.delete(path, { headers });
  }
  expect(await entry()).toBeUndefined();
  expect(
    (
      await request.put(path + "/tracking", {
        headers,
        data: { stars: 5, review: "" },
      })
    ).status(),
  ).toBe(404);
});
