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
    await expect(page.locator(".piece-detail .piece-art img")).toHaveJSProperty(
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

const officialArt =
  "https://www.goodsmile.com/gsc-webrevo-sdk-storage-prd/product/image/56111/demo.jpg";
async function products(page: import("@playwright/test").Page) {
  const calls: string[] = [];
  await page.route("**/api/collectibles/art?*", (r) =>
    r.fulfill({ path: "tests/oshi.png" }),
  );
  await page.route("**/api/collectibles/search?*", (r) =>
    r.fulfill({ json: [] }),
  );
  await page.route("**/api/collectibles/research", (r) => {
    const { name, kind } = r.request().postDataJSON();
    calls.push(name);
    const source = "https://store.example/figure";
    return r.fulfill({
      json: {
        matches: [
          {
            name,
            kind,
            source,
            art: officialArt,
            estimate: {
              amount: "25.50",
              currency: "EUR",
              date: "2026-01-02",
              source,
            },
          },
        ],
      },
    });
  });
  return calls;
}

test("group photo saves only checked figures, with separate images and estimates", async ({
  page,
  request,
}) => {
  const tag = randomUUID();
  const calls = await products(page);
  const pieces = ["One", "Two", "Three", "One"].map((n, i) => ({
    name: n + " " + tag,
    kind: "Figure",
    uncertain: i === 2,
    question: i === 2 ? "Which outfit?" : "",
    bounds: { left: i * 250, right: (i + 1) * 250, top: 0, bottom: 1000 },
  }));
  await page.route("**/api/scan?target=collectible", (r) =>
    r.fulfill({ json: { pieces } }),
  );
  const read = async () =>
    (await (await request.get("/api/collectibles")).json()).filter(
      (item: any) => item.details.name.endsWith(tag),
    );
  try {
    await page.goto("/#collectibles");
    await page.getByLabel("Add from photo").setInputFiles("tests/oshi.png");
    await page.getByRole("button", { name: "Identify with AI" }).click();
    const modal = page.locator(".piece-review");
    const rows = modal.locator(".review-row");
    await expect(rows).toHaveCount(4);
    await expect(modal.locator(".review-save")).toContainText(
      "2/4 selected · 2 priced",
    );
    expect(calls).toEqual(pieces.slice(0, 2).map((p) => p.name));
    await expect(modal.getByText("Possible duplicate")).toBeVisible();
    await expect(modal.getByText("Which outfit?")).toBeVisible();
    await expect(modal.locator(".review-row-head :checked")).toHaveCount(2);
    await rows
      .first()
      .getByRole("button", { name: "Official photo", exact: true })
      .click();
    await expect(
      rows.first().getByText("Your search photo won’t be saved."),
    ).toBeVisible();
    await expect(
      rows.nth(1).getByRole("button", { name: "My photo" }),
    ).toHaveAttribute("aria-pressed", "true");
    expect(
      await modal.evaluate((e) => e.scrollWidth - e.clientWidth),
    ).toBeLessThanOrEqual(1);
    const save = page.waitForRequest("**/api/collectibles/batch");
    await modal.getByRole("button", { name: /Add selected/ }).click();
    const payload = (await save).postDataJSON().pieces;
    expect(payload).toHaveLength(2);
    expect(payload[0].photo).toBeUndefined();
    expect(payload[1].photo).toMatch(/^\/9j/);
    await expect(modal).toHaveCount(0);
    const saved = await read();
    expect(saved).toHaveLength(2);
    expect(
      saved.find((i: any) => i.details.name === pieces[0].name),
    ).toMatchObject({
      hasPhoto: false,
      details: { catalogArt: officialArt, estimate: { amount: "25.50" } },
    });
    expect(
      saved.find((i: any) => i.details.name === pieces[1].name),
    ).toMatchObject({
      hasPhoto: true,
      details: { estimate: { amount: "25.50" } },
    });
  } finally {
    for (const i of await read())
      await request.delete(
        "/api/collectibles/" + i.id + "?revision=" + i.revision,
        { headers },
      );
  }
});

test("single photo can switch between scan and official display without saving the scan", async ({
  page,
}) => {
  await products(page);
  await page.route("**/api/scan?target=collectible", (r) =>
    r.fulfill({ json: { kind: "Figure", name: "Nendoroid" } }),
  );
  await page.goto("/#collectibles");
  await page.getByLabel("Add from photo").setInputFiles("tests/oshi.png");
  await page.getByRole("button", { name: "Identify with AI" }).click();
  await page.locator(".piece-results button").first().click();
  const official = page.getByRole("button", {
    name: "Official photo",
    exact: true,
  });
  await official.click();
  await page.getByRole("button", { name: "My photo", exact: true }).click();
  await expect(official).toHaveAttribute("aria-pressed", "false");
  await official.click();
  await page.route("**/api/collectibles", (r) =>
    r.fulfill({
      json: {
        id: 99,
        revision: 1,
        details: r.request().postDataJSON().details,
        hasPhoto: false,
      },
    }),
  );
  const save = page.waitForRequest("**/api/collectibles");
  await page.getByRole("button", { name: "Save collectible" }).click();
  const body = (await save).postDataJSON();
  expect(body.photo).toBeUndefined();
  expect(body.details.catalogArt).toBe(officialArt);
});

test("estimate all preserves existing valuations and rolls back a stale batch", async ({
  page,
  request,
}) => {
  const tag = randomUUID();
  const read = async () =>
    (await (await request.get("/api/collectibles")).json()).filter(
      (item: any) => item.details.name.endsWith(tag),
    );
  const estimate = { amount: "39", currency: "EUR" };
  try {
    const pieces = ["New", "Existing"].map((n, i) => ({
      details: {
        name: n + " " + tag,
        kind: "Figure",
        status: "Owned",
        currency: "EUR",
        price: "21",
        estimate: i ? estimate : undefined,
      },
    }));
    expect(
      (
        await request.post("/api/collectibles/batch", {
          headers,
          data: { pieces },
        })
      ).ok(),
    ).toBeTruthy();
    const [a, b] = await read();
    const stale = await request.post("/api/collectibles/batch", {
      headers,
      data: {
        estimates: [a, b].map((r, i) => ({
          id: r.id,
          revision: r.revision + i,
          estimate: { ...estimate, amount: "99" },
        })),
      },
    });
    expect(stale.status()).toBe(409);
    expect(await read()).toEqual([a, b]);
    const calls = await products(page);
    await page.route("**/api/collectibles", async (r) =>
      r.fulfill({ json: await read() }),
    );
    await page.goto("/#collectibles");
    await page.getByRole("button", { name: "Estimate all" }).click();
    const modal = page.locator(".piece-review");
    await modal.getByRole("button", { name: /Find photos & prices/ }).click();
    await expect(modal.locator(".review-save")).toContainText(
      "2/2 selected · 2 priced",
    );
    expect(calls).toHaveLength(2);
    await modal.getByRole("button", { name: /Save estimates · 1/ }).click();
    await expect(modal).toHaveCount(0);
    const updated = await read();
    expect(
      updated.find((r: any) => r.details.name.startsWith("New")),
    ).toMatchObject({
      revision: 2,
      details: { estimate: { amount: "25.50" }, price: "21" },
    });
    expect(
      updated.find((r: any) => r.details.name.startsWith("Existing")),
    ).toMatchObject({ revision: 1, details: { estimate, price: "21" } });
  } finally {
    for (const i of await read())
      await request.delete(
        "/api/collectibles/" + i.id + "?revision=" + i.revision,
        { headers },
      );
  }
});

test("group searches can be deferred and ambiguous listings need a choice", async ({
  page,
}) => {
  const calls = await products(page);
  const pieces = [
    { name: "Sample", kind: "Statue" },
    { name: "Another", kind: "Figure" },
  ];
  await page.route("**/api/scan?target=collectible", (r) =>
    r.fulfill({ json: { pieces } }),
  );
  await page.route("**/api/collectibles/research", (r) => {
    const { name, kind } = r.request().postDataJSON();
    calls.push(name);
    return r.fulfill({
      json: {
        matches: ["40", "55"].map((amount) => {
          const source = "https://store.example/listing/" + amount;
          return {
            name,
            kind,
            source,
            art: "https://i.ebayimg.com/images/g/test/s-l500.jpg",
            estimate: { source, amount, currency: "EUR", date: "2026-01-03" },
          };
        }),
      },
    });
  });
  await page.goto("/#collectibles");
  await page.getByLabel("Add from photo").setInputFiles("tests/oshi.png");
  await page.getByLabel(/Find prices for each/).uncheck();
  await page.getByRole("button", { name: "Identify with AI" }).click();
  const review = page.locator(".piece-review");
  const row = review.locator(".review-row").first();
  const search = row.getByRole("button", { name: "Search", exact: true });
  await expect(search).toBeEnabled();
  expect(calls).toEqual([]);
  await row.getByText("Edit details").click();
  await row.getByLabel("Height (cm)").fill("25");
  const lookup = page.waitForRequest("**/api/collectibles/research");
  await search.click();
  expect((await lookup).postDataJSON().heightCm).toBe("25");
  await expect(
    row.getByText("Review matches to choose a price."),
  ).toBeVisible();
  expect(calls).toEqual(["Sample"]);
  await expect(row.getByRole("button", { name: "Catalog photo" })).toHaveCount(
    1,
  );
  await expect(row.getByRole("button", { name: "Official photo" })).toHaveCount(
    0,
  );
  await expect(row.getByLabel("Estimated value")).toHaveValue("");
  await row.locator(".review-offers summary").click();
  await row.getByRole("button", { name: "Use estimate" }).last().click();
  await expect(row.getByLabel("Estimated value")).toHaveValue("55");
  await expect(review.locator(".review-save")).toContainText(
    "2/2 selected · 1 priced",
  );
  await review.getByRole("button", { name: "Cancel" }).click();
  await expect(review).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Identify with AI" }),
  ).toBeEnabled();
});

test("saved editions show official alternatives while keeping the personal photo until save", async ({
  page,
}) => {
  const pieces = [
    {
      name: "Marin Kitagawa: Swimsuit Ver.",
      manufacturer: "Good Smile Company",
      scale: "1:7",
      heightCm: "24",
      kind: "Figure",
    },
    {
      name: "Square Enix Masterline NieR:Automata 1/4 Scale - 2B",
      model: "SEM-02",
      scale: "1:4",
      heightCm: "52.2",
      kind: "Statue",
    },
    {
      name: "Marin Kitagawa: Swimsuit Ver.",
      manufacturer: "FREEing",
      scale: "1/4",
      heightCm: "40",
      kind: "Figure",
    },
  ];
  await page.route("**/api/collectibles", (r) =>
    r.fulfill({
      json: pieces.map((piece, i) => ({
        id: i + 1,
        revision: 1,
        hasPhoto: true,
        details: { barcode: "", status: "Owned", currency: "EUR", ...piece },
      })),
    }),
  );
  await page.route("**/api/collectibles/*/photo?*", (r) =>
    r.fulfill({ path: "tests/oshi.png" }),
  );
  await page.route("**/api/collectibles/art?*", (r) =>
    r.fulfill({ path: "tests/isbn.png" }),
  );
  await page.goto("/#collectibles");
  const modal = page.getByRole("dialog");
  for (const [i, key] of ["marin-12232", "sem-02"].entries()) {
    await page.locator(".piece-card").nth(i).click();
    const image = modal.locator(".piece-art img");
    await expect(image).toHaveAttribute(
      "src",
      "/api/collectibles/" + (i + 1) + "/photo?v=1",
    );
    await expect(
      modal.getByRole("button", { name: /^Official photo/ }),
    ).toHaveCount(3);
    await modal.getByRole("button", { name: "Official photo 2" }).click();
    await expect(image).toHaveAttribute(
      "src",
      "/api/collectibles/art?src=" + key + "-2",
    );
    await modal.getByRole("button", { name: "Use official photo" }).click();
    await expect(modal.locator(".piece-art img")).toHaveAttribute(
      "src",
      "/api/collectibles/art?src=" + key + "-2",
    );
    await modal.getByRole("button", { name: "Cancel" }).click();
    await expect(
      page.locator(".piece-card").nth(i).locator("img"),
    ).toHaveAttribute("src", "/api/collectibles/" + (i + 1) + "/photo?v=1");
  }
  await page.locator(".piece-card").nth(2).click();
  await expect(
    modal.getByRole("button", { name: /^Official photo/ }),
  ).toHaveCount(0);
});

test("photo matches show gallery previews next to Use details before and after applying a match", async ({
  page,
}) => {
  await page.route("**/api/scan?target=collectible", (r) =>
    r.fulfill({
      json: {
        pieces: [
          { name: "2B", kind: "Statue" },
          { name: "Marin Kitagawa", kind: "Figure" },
        ],
      },
    }),
  );
  await page.route("**/api/collectibles/search?*", (r) =>
    r.fulfill({ json: [] }),
  );
  await page.route("**/api/collectibles/research", (r) =>
    r.fulfill({ json: { matches: [] } }),
  );
  await page.route("**/api/collectibles/art?*", (r) =>
    r.fulfill({ path: "tests/isbn.png" }),
  );
  await page.goto("/#collectibles");
  await page.getByLabel("Add from photo").setInputFiles("tests/oshi.png");
  await page.getByRole("button", { name: "Identify with AI" }).click();
  for (const [i, key] of ["proof-2b", "marin-12232"].entries()) {
    const row = page.locator(".review-row").nth(i);
    await row.locator(".review-offers summary").click();
    await expect(row.locator(".match-photos img")).toHaveCount(i === 0 ? 6 : 3);
    const match = row.locator(".piece-hit").first();
    await match.getByRole("button", { name: "Use official photo 3" }).click();
    await match.getByRole("button", { name: "Use details" }).click();
    await expect(row.locator(".piece-art img")).toHaveAttribute(
      "src",
      "/api/collectibles/art?src=" + key + "-3",
    );
    await expect(
      row.getByRole("button", { name: "Official photo 3", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
  }
});

test("other devices receive individual and group changes without losing a draft", async ({
  page,
  browser,
  request,
  baseURL,
}) => {
  const tag = randomUUID();
  const other = await browser.newPage({ baseURL });
  const read = async () =>
    (await (await request.get("/api/collectibles")).json()).filter(
      (item: any) => item.details.name.endsWith(tag),
    );
  try {
    await Promise.all([
      page.goto("/#collectibles"),
      other.goto("/#collectibles"),
    ]);
    await other
      .getByRole("button", { name: "Add collectible", exact: true })
      .click();
    await other.getByLabel("Piece name").fill("Draft");
    await page
      .getByRole("button", { name: "Add collectible", exact: true })
      .click();
    await page.getByLabel("Piece name").fill("First " + tag);
    await page.getByRole("button", { name: "Save collectible" }).click();
    const cards = other.locator(".piece-card").filter({ hasText: tag });
    await expect(cards).toHaveCount(1);
    await expect(other.getByLabel("Piece name")).toHaveValue("Draft");
    await other.getByRole("button", { name: "Cancel", exact: true }).click();
    await cards.first().click();
    const [first] = await read();
    const url = "/api/collectibles/" + first.id + "?revision=" + first.revision;
    expect(
      (
        await request.put(url, {
          headers,
          data: { details: { ...first.details, name: "Updated " + tag } },
        })
      ).ok(),
    ).toBeTruthy();
    await expect(other.getByRole("dialog")).toHaveAccessibleName(
      "Updated " + tag,
    );
    const pieces = ["Second ", "Third "].map((n) => ({
      details: {
        name: n + tag,
        kind: "Figure",
        status: "Owned",
        currency: "EUR",
      },
    }));
    expect(
      (
        await request.post("/api/collectibles/batch", {
          headers,
          data: { pieces },
        })
      ).ok(),
    ).toBeTruthy();
    await expect(cards).toHaveCount(3);
    expect(
      (
        await request.delete("/api/collectibles/" + first.id + "?revision=2", {
          headers,
        })
      ).ok(),
    ).toBeTruthy();
    await expect(other.getByRole("dialog")).toHaveCount(0);
    await expect(cards).toHaveCount(2);
  } finally {
    await other.close();
    for (const i of await read())
      await request.delete(
        "/api/collectibles/" + i.id + "?revision=" + i.revision,
        { headers },
      );
  }
});

test("conflicting 2B model and scale suggest Exploration without changing the saved record", async ({
  page,
}) => {
  const details = {
    name: "Square Enix Masterline NieR:Automata 1/4 Scale - 2B",
    model: "SEM-02",
    scale: "1:7",
    kind: "Statue",
    barcode: "",
    manufacturer: "Prime 1 Studio",
    status: "Owned",
    currency: "EUR",
  };
  await page.route("**/api/collectibles", (r) =>
    r.fulfill({ json: [{ id: 1, revision: 1, hasPhoto: true, details }] }),
  );
  await page.route("**/api/collectibles/*/photo?*", (r) =>
    r.fulfill({ path: "tests/oshi.png" }),
  );
  await page.route("**/api/collectibles/art?*", (r) =>
    r.fulfill({ path: "tests/isbn.png" }),
  );
  await page.goto("/#collectibles");
  await page.locator(".piece-card").click();
  const modal = page.getByRole("dialog");
  await expect(modal.getByText(/model and scale disagree/)).toBeVisible();
  await expect(modal.locator("img[src*='sem-02']")).toHaveCount(0);
  await modal.getByRole("button", { name: "Official photo 1" }).click();
  await expect(modal.locator(".piece-art img")).toHaveAttribute(
    "src",
    "/api/collectibles/art?src=proof-2b",
  );
  await modal.getByRole("button", { name: "Use details" }).click();
  await expect(modal.getByLabel("Product ID", { exact: true })).toHaveValue("");
  await expect(modal.getByLabel("Manufacturer")).toHaveValue("PROOF");
  await expect(modal.getByLabel("Barcode", { exact: true })).toHaveValue(
    "4582666820582",
  );
  await expect(modal.getByLabel("Height (cm)")).toHaveValue("31");
  await modal.getByRole("button", { name: "Cancel" }).click();
  await expect(page.locator(".piece-card img")).toHaveAttribute(
    "src",
    "/api/collectibles/1/photo?v=1",
  );
});
