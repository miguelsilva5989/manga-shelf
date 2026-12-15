import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";

test.use({
  baseURL: "http://127.0.0.1:7480",
  viewport: { width: 390, height: 844 },
});

test("a stale move rolls back the whole batch and clearing is explicit", async ({
  request,
}) => {
  const headers = { "X-Shelf": "1" };
  const title = "Audit " + randomUUID();
  const mine = async () =>
    (await (await request.get("/api/books")).json()).filter(
      (b: { title: string }) => b.title === title,
    );
  const move = (books: { id: number; location: string }[], location?: string) =>
    request.put("/api/inventory", { headers, data: { books, location } });
  const locations = async () => (await request.get("/api/inventory")).json();
  try {
    expect(
      (
        await request.post("/api/books", {
          headers,
          data: ["1", "2"].map((volume) => ({
            volume,
            title,
            edition: "Test",
            isbn: "",
          })),
        })
      ).ok(),
    ).toBe(true);
    const books = (await mine()).map(({ id }: { id: number }) => ({
      id,
      location: "",
    }));
    expect(books).toHaveLength(2);
    const [a, b] = books;
    expect((await move([a], "  Case   A ")).ok()).toBe(true);
    expect((await move([a, b], "Case B")).status()).toBe(409);
    const after = await locations();
    expect(after[a.id]).toBe("Case A");
    expect(after[b.id]).toBeUndefined();
    a.location = "Case A";
    expect((await move([a, b])).status()).toBe(400);
    expect((await move([a, b], "Case B")).ok()).toBe(true);
    expect(await locations()).toMatchObject({
      [a.id]: "Case B",
      [b.id]: "Case B",
    });
    expect((await move([{ ...a, location: "Case B" }], "")).ok()).toBe(true);
    const cleared = await locations();
    expect(cleared[a.id]).toBeUndefined();
    expect(cleared[b.id]).toBe("Case B");
  } finally {
    for (const { id } of await mine())
      await request.delete("/api/books/" + id, { headers });
  }
});

test("mobile audit scans a barcode and moves only checked books in this search", async ({
  page,
}) => {
  const books = ["Golden Kamuy", "Witch Hat Atelier", "Witch Hat Atelier"].map(
    (title, i) => ({
      id: 1001 + i,
      title,
      edition: "Print",
      volume: i === 2 ? "2" : "1",
      isbn: i === 0 ? "9781421536255" : "",
      language: "en",
      kind: "Manga",
    }),
  );
  const places: Record<number, string> = { 1002: "Desk" };
  const moves: unknown[] = [];
  await page.route("**/api/books", (route) => route.fulfill({ json: books }));
  await page.route("**/api/inventory", (route) => {
    if (route.request().method() === "GET")
      return route.fulfill({ json: places });
    const body = route.request().postDataJSON();
    moves.push(body);
    for (const { id } of body.books) places[id] = body.location;
    return route.fulfill({
      json: { updated: body.books.length, location: body.location },
    });
  });
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  await page.goto("/");
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(
    page.locator(".series").filter({ hasText: "Golden Kamuy" }),
  ).toBeVisible();
  await click("Shelf audit");
  await click("Scan");
  await page.locator("dialog input[type=file]").setInputFiles("tests/isbn.png");
  await expect(page.getByText("1 of 3 checked")).toBeVisible();
  await click("Scan");
  await page.getByLabel("ISBN", { exact: true }).fill("9781975363178");
  await click("Check ISBN");
  await expect(page.getByText(/No unique match/)).toBeVisible();
  await click("Not checked");
  await expect(page.locator(".audit-row")).toHaveCount(2);
  await click("All");
  await page.getByLabel("Search audit").fill("Witch Hat");
  await click("Check all shown");
  await click("Review move · 2 books");
  await page.getByLabel("New physical location").fill("Bookcase B");
  expect(moves).toHaveLength(0);
  await click("Move 2 books");
  await expect(page.getByText("Moved 2 books to Bookcase B.")).toBeVisible();
  expect(moves).toEqual([
    {
      books: [
        { id: 1002, location: "Desk" },
        { id: 1003, location: "" },
      ],
      location: "Bookcase B",
    },
  ]);
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Close", exact: true })
    .click();
  await click("Shelf audit");
  await expect(page.getByText("3 of 3 checked")).toBeVisible();
  await page
    .getByLabel("Physical location")
    .selectOption({ label: "Bookcase B" });
  await expect(page.getByText("2 of 2 checked")).toBeVisible();
  await page.setViewportSize({ width: 320, height: 680 });
  expect(
    await page
      .getByRole("dialog")
      .evaluate((node) => node.scrollWidth <= node.clientWidth),
  ).toBe(true);
});
