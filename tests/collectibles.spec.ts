import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";

test.use({
  baseURL: "http://127.0.0.1:7480",
  viewport: { width: 390, height: 844 },
});
const headers = { "X-Shelf": "1" };
test("unboxed statues, shared box codes, photos and separate wishlists", async ({
  page,
  request,
}) => {
  const tag = randomUUID();
  const collection = async () =>
    (await (await request.get("/api/collectibles")).json()).filter(
      (i: any) => i.details.location === tag,
    );
  const bookCount = async () =>
    (await (await request.get("/api/books")).json()).length;
  const count = await bookCount();
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  const field = (name: string) => page.getByLabel(name, { exact: true });
  const card = (name: string) =>
    page.locator(".piece-card").filter({ hasText: name });
  try {
    await page.goto("/");
    await page.getByRole("link", { name: "Collectibles" }).click();
    await click("Add collectible");
    await field("Piece name").fill("Expedition 33");
    await page.locator(".piece-results button").first().click();
    await expect(
      page.getByRole("combobox", { name: "Type", exact: true }),
    ).toHaveValue("Statue");
    await expect(field("Piece name")).toHaveValue(
      "Monolith Music Box Statuette",
    );
    await field("Display location").fill(tag);
    await field("Add photo").setInputFiles("tests/oshi.png");
    await expect(
      field("Identify with AI").or(page.getByText("Identify with AI")),
    ).toBeVisible();
    await click("Save collectible");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await field("Search collectibles").fill(tag);
    await card("Monolith").click();
    await expect(page.locator(".piece-detail img")).toHaveJSProperty(
      "complete",
      true,
    );
    const [first] = await collection();
    expect(first.hasPhoto).toBe(true);
    expect(first.details.barcode).toBe("");
    await click("Edit");
    await field("Barcode").fill("4580590178877");
    await expect(
      page.getByRole("button", { name: "Save collectible" }),
    ).toBeDisabled();
    await field("Barcode").fill("4580590178878");
    await click("Save collectible");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(
      (
        await request.delete(
          "/api/collectibles/" + first.id + "?revision=" + first.revision,
          { headers },
        )
      ).status(),
    ).toBe(409);
    const photo = await request.get("/api/collectibles/" + first.id + "/photo");
    expect(photo.headers()["content-type"]).toBe("image/jpeg");
    await field("Search collectibles").fill(tag);
    await card("Monolith").click();
    await click("Add another piece from set");
    await expect(field("Barcode")).toHaveValue("4580590178878");
    await expect(field("Edition / set")).toHaveValue("Collector's Edition");
    await page
      .getByRole("combobox", { name: "Type", exact: true })
      .selectOption("SteelBook");
    await page
      .getByRole("combobox", { name: "Status", exact: true })
      .selectOption("Wishlist");
    await field("Piece name").fill("Travel case");
    await click("Save collectible");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.reload();
    await field("Search collectibles").fill(tag);
    await expect(page.locator(".piece-card")).toHaveCount(2);
    await page
      .locator(".piece-status")
      .getByRole("button", { name: /Wishlist/ })
      .click();
    await expect(page.locator(".piece-card")).toHaveCount(1);
    await card("Travel case").click();
    await click("Remove collectible");
    await click("Remove piece");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(await collection()).toHaveLength(1);
    expect(await bookCount()).toBe(count);
  } finally {
    for (const i of await collection())
      await request.delete(
        "/api/collectibles/" + i.id + "?revision=" + i.revision,
        { headers },
      );
  }
});

test("barcode and photo suggestions require review and never create books", async ({
  page,
}) => {
  await page.route("**/api/collectibles/search?barcode=4580590178878", (r) =>
    r.fulfill({
      json: [
        {
          name: "Frieren Nendoroid",
          barcode: "4580590178878",
          manufacturer: "Good Smile Company",
        },
      ],
    }),
  );
  await page.route("**/api/collectibles/search?q=*", (r) =>
    r.fulfill({ json: [] }),
  );
  await page.route("**/api/collectibles/research", (r) =>
    r.fulfill({
      json: { matches: [], question: "What height is printed on the box?" },
    }),
  );
  await page.route("**/api/scan?target=collectible", (r) =>
    r.fulfill({
      json: {
        name: "Stalker Figurine",
        franchise: "S.T.A.L.K.E.R. 2",
        kind: "Statue",
      },
    }),
  );
  await page.goto("/#collectibles");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Add collectible").click();
  await button("Scan barcode").click();
  const scanner = page.getByRole("dialog", { name: "Scan barcode" });
  await scanner.getByLabel("Barcode", { exact: true }).fill("4580590178878");
  await button("Use code").click();
  await page.locator(".piece-results button").first().click();
  await expect(page.getByLabel("Manufacturer")).toHaveValue(
    "Good Smile Company",
  );
  await page.getByLabel("Add photo").setInputFiles("tests/oshi.png");
  await page.getByLabel("Identification clues").fill("Painted base");
  const search = page.waitForRequest("**/api/collectibles/research");
  await button("Identify with AI").click();
  expect((await search).postDataJSON()).toMatchObject({
    name: "Stalker Figurine",
    clues: "Painted base",
  });
  await expect(
    page.getByText("What height is printed on the box?"),
  ).toBeVisible();
  await expect(page.getByLabel("Piece name")).toHaveValue("Frieren Nendoroid");
  await page.locator(".piece-results button").first().click();
  await expect(
    page.getByRole("combobox", { name: "Type", exact: true }),
  ).toHaveValue("Statue");
  await button("Cancel").click();
  await page.getByRole("link", { name: "Books", exact: true }).click();
  await page.getByText("Scan barcode", { exact: true }).click();
  await page.getByLabel("ISBN", { exact: true }).fill("4580590178878");
  await expect(button("Look up")).toBeDisabled();
});

test("existing measurements, artwork, scale, owned estimates and inclusive ranges", async ({
  page,
}) => {
  const samples = [
    {
      name: "Monolith Music Box Statuette",
      franchise: "Clair Obscur: Expedition 33",
      kind: "Statue",
      scale: "20.3 cm",
      estimate: { amount: "80", currency: "EUR" },
    },
    {
      name: "Tall",
      kind: "Statue",
      heightCm: "30",
      scale: "1/7",
      estimate: { amount: "50", currency: "JPY" },
    },
    {
      name: "Mini",
      kind: "Figure",
      heightCm: "10",
      status: "Wishlist",
      estimate: { amount: "110", currency: "EUR" },
    },
    { name: "Unknown", kind: "Figure", scale: "1/7" },
  ];
  await page.route("**/api/collectibles", (r) =>
    r.fulfill({
      json: samples.map((p, id) => ({
        id: id + 1,
        revision: 1,
        details: { status: "Owned", scale: "", ...p },
      })),
    }),
  );
  await page.route("**/api/collectibles/art?src=monolith", (r) =>
    r.fulfill({ path: "tests/oshi.png" }),
  );
  await page.goto("/#collectibles");
  const cards = page.locator(".piece-card");
  await expect(cards).toHaveCount(4);
  await expect(cards.first().locator("img")).toHaveAttribute(
    "src",
    "/api/collectibles/art?src=monolith",
  );
  await expect(page.locator(".piece-totals")).toContainText("80.00 EUR");
  await expect(page.locator(".piece-totals")).toContainText("50 JPY");
  await expect(page.locator(".piece-totals")).toContainText(
    "Without estimate · 1",
  );
  await page.getByLabel("Filter by type").selectOption("Statue");
  await expect(cards).toHaveCount(2);
  await page.getByLabel("Minimum height").fill("20.3");
  await page.getByLabel("Maximum height").fill("20.3");
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toContainText("Monolith");
  await page.getByLabel("Maximum height").fill("10");
  await expect(page.getByRole("alert")).toBeVisible();
  await page.getByRole("button", { name: "Clear filters" }).click();
  await page.getByLabel("Filter by scale").selectOption("1/7");
  await expect(cards).toHaveCount(2);
  await page.getByLabel("Minimum height").fill("1");
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toContainText("Tall");
});

test("online estimate preserves purchase price and links to the dated listing", async ({
  page,
}) => {
  const source = "https://store.example/figure";
  await page.route("**/api/collectibles/research", (r) =>
    r.fulfill({
      json: {
        matches: [
          {
            name: "Sample",
            source,
            kind: "Figure",
            estimate: {
              amount: "65.50",
              currency: "EUR",
              date: "2026-01-01",
              source,
            },
          },
        ],
      },
    }),
  );
  await page.route("**/api/collectibles/search?q=*", (r) =>
    r.fulfill({ json: [] }),
  );
  await page.goto("/#collectibles");
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  await click("Add collectible");
  await page.getByLabel("Piece name").fill("Sample");
  await page.getByLabel("Purchase price").fill("21");
  await click("Find photos & prices");
  await click("Use estimate");
  await expect(
    page.getByRole("spinbutton", { name: "Estimated value" }),
  ).toHaveValue("65.50");
  await expect(page.getByLabel("Purchase price")).toHaveValue("21");
  await expect(page.locator(".piece-form .piece-value a")).toHaveAttribute(
    "href",
    source,
  );
  await click("Cancel");
});

test("photo-first entry waits for consent and shows follow-up questions", async ({
  page,
}) => {
  let calls = 0;
  await page.route("**/api/scan?target=collectible", async (r) => {
    calls++;
    await r.fulfill({
      json: {
        name: "",
        kind: "Other",
        question: "Is there a code under the base?",
      },
    });
  });
  await page.goto("/#collectibles");
  await page.getByLabel("Add from photo").setInputFiles("tests/oshi.png");
  const identify = page.getByRole("button", { name: "Identify with AI" });
  await expect(identify).toBeVisible();
  expect(calls).toBe(0);
  await identify.click();
  await expect(page.getByText("Is there a code under the base?")).toBeVisible();
  expect(calls).toBe(1);
  await expect(
    page.getByRole("button", { name: "Save collectible" }),
  ).toBeDisabled();
});
