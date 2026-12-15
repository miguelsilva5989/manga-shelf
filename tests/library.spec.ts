import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";

test.use({
  baseURL: "http://127.0.0.1:7480",
  viewport: { width: 390, height: 844 },
});
test("mobile photo barcode → catalog → duplicate → remove", async ({
  page,
  request,
}) => {
  const name = "ISBN test " + randomUUID();
  const existing = await (await request.get("/api/books")).json();
  test.skip(
    existing.some((b: any) => b.isbn === "9781421536255"),
    "Test ISBN is already in this collection",
  );
  await page.route("**/api/isbn/9781421536255", (route) =>
    route.fulfill({
      json: { title: name, volume: "1", isbn: "9781421536255", edition: "VIZ" },
    }),
  );
  await page.goto("/");
  const scan = async () => {
    await page.getByText("Scan barcode", { exact: true }).click();
    await page.locator("input[type=file]").setInputFiles("tests/isbn.png");
    await expect(page.getByLabel("Series", { exact: true })).toHaveValue(name);
  };
  try {
    await scan();
    await page.getByRole("button", { name: "Add to shelf" }).click();
    await expect(
      page.locator(".series").filter({ hasText: name }),
    ).toBeVisible();
    await page.reload();
    await scan();
    await expect(page.getByText(/Already on your shelf/)).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Add to shelf" }),
    ).toBeDisabled();
    await page.getByLabel("Close", { exact: true }).click();
    await page.locator(".series").filter({ hasText: name }).click();
    await page.getByLabel("Remove volume 1").click();
    await page.getByRole("button", { name: "Remove", exact: true }).click();
    await expect(page.locator(".series").filter({ hasText: name })).toHaveCount(
      0,
    );
  } finally {
    await cleanup(request, name);
  }
});
async function cleanup(request: any, name: string) {
  for (const b of await (await request.get("/api/books")).json())
    if (b.title === name)
      await request.delete("/api/books/" + b.id, {
        headers: { "X-Shelf": "1" },
      });
}
test("shelf review, manual correction, gaps, skipping uncertain items, key override", async ({
  page,
  request,
}) => {
  const name = "Review " + randomUUID();
  await page.goto("/");
  await page.route("**/api/scan", async (route) => {
    expect(route.request().headers()["x-openai-key"]).toBe("test-only");
    expect(
      route.request().postDataBuffer()?.subarray(0, 2).toString("hex"),
    ).toBe("ffd8");
    await route.fulfill({
      json: ["1", "4", "7"].map((volume) => ({
        volume,
        title: name,
        edition: "VIZ",
        isbn: "",
        uncertain: volume === "7",
      })),
    });
  });
  await page.getByRole("button", { name: /Scan bookshelf/ }).click();
  const details = page.locator("dialog summary");
  if (await details.count()) await details.click();
  await page.getByLabel(/OpenAI API key/).fill("test-only");
  await page.locator("input[type=file]").last().setInputFiles("public/512.png");
  await page.getByRole("button", { name: "Analyze photo" }).click();
  await expect(page.getByRole("checkbox").nth(2)).not.toBeChecked();
  await page.getByLabel("Volume", { exact: true }).nth(1).fill("3");
  try {
    await page.getByRole("button", { name: "Add 2 volumes" }).click();
    const card = page.locator(".series").filter({ hasText: name });
    await expect(card).toContainText("Possible gaps · 2");
    await expect(card).toContainText("2 volumes");
    await page.reload();
    await expect(card).toBeVisible();
    await page.getByLabel("Scan settings").click();
    await expect(page.getByLabel(/OpenAI API key/)).toHaveValue("");
  } finally {
    await cleanup(request, name);
  }
});
test("live scanner decodes a simulated camera stream and releases the camera", async ({
  page,
}) => {
  await page.route("**/api/isbn/9781421536255", (route) =>
    route.fulfill({
      json: {
        title: "One Piece",
        volume: "1",
        isbn: "9781421536255",
        edition: "VIZ",
      },
    }),
  );
  await page.route("**/frame.png", (route) =>
    route.fulfill({ path: "tests/isbn.png", contentType: "image/png" }),
  );
  await page.goto("/");
  await page.evaluate(async () => {
    const canvas = document.createElement("canvas"),
      frame = new Image();
    frame.src = "/frame.png";
    await frame.decode();
    canvas.width = 1280;
    canvas.height = 720;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, 1280, 720);
    const stream = canvas.captureStream(10);
    const render = () => {
      ctx.drawImage(frame, (1280 - frame.width) / 2, (720 - frame.height) / 2);
      if (stream.active) requestAnimationFrame(render);
    };
    render();
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
      value: async () => stream,
    });
    (window as any).fakeStream = stream;
  });
  await page.getByText("Scan barcode", { exact: true }).click();
  await expect(page.getByLabel("ISBN-13")).toHaveValue("9781421536255");
  expect(await page.evaluate(() => (window as any).fakeStream.active)).toBe(
    false,
  );
});
test("manually add a missed spine, then fix its volume number", async ({
  page,
  request,
}) => {
  const name = "Manual " + randomUUID();
  await page.goto("/");
  await page.route("**/api/scan", (route) =>
    route.fulfill({
      json: [{ title: name, volume: "1", isbn: "", edition: "" }],
    }),
  );
  await page.getByRole("button", { name: /Scan bookshelf/ }).click();
  if (await page.locator("dialog summary").count())
    await page.locator("dialog summary").click();
  await page.getByLabel(/OpenAI API key/).fill("test-only");
  await page.locator("input[type=file]").last().setInputFiles("public/192.png");
  await page.getByRole("button", { name: "Analyze photo" }).click();
  await page.getByRole("button", { name: "Add a missed spine" }).click();
  await page.getByLabel("Series", { exact: true }).last().fill(name);
  await page.getByLabel("Volume", { exact: true }).last().fill("4");
  try {
    await page.getByRole("button", { name: "Add 2 volumes" }).click();
    const card = page.locator(".series").filter({ hasText: name });
    await card.click();
    await page.getByLabel("Edit volume 4").click();
    await page.getByLabel("Volume", { exact: true }).fill("2");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("Volume updated")).toBeVisible();
    await expect(page.locator(".toast:popover-open")).toBeInViewport();
    await expect(card).not.toContainText("Missing");
    await expect(page.getByRole("dialog", { name })).toBeVisible();
    await expect(page.getByLabel("Edit volume 2")).toBeVisible();
  } finally {
    await cleanup(request, name);
  }
});

test("night scene follows system preference and the switch persists across loads", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  await page.goto("/");
  const toggle = page.getByRole("switch", { name: "Dark mode" });
  const landscape = page.locator(".landscape");
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await expect(landscape).toHaveCSS("background-image", /night\.webp/);
  await expect(page.locator(".sky-night use").first()).toHaveCSS(
    "animation-name",
    "none",
  );
  await toggle.click();
  await page.reload();
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  await expect(landscape).toHaveCSS("background-image", /day\.webp/);
  await toggle.click();
  await page.reload();
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  for (const width of [320, 375, 430, 541, 690, 760, 768, 990, 1200, 1440]) {
    await page.setViewportSize({ width, height: 820 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    expect(
      await page
        .locator(".method")
        .evaluateAll((nodes) =>
          nodes.every((n) => n.scrollWidth <= n.clientWidth + 1),
        ),
    ).toBe(true);
  }
});
test("shelf previews highlight missing volumes and respond to filters", async ({
  page,
}) => {
  const sample = [1, 3].map((n) => ({
    title: "Moon Garden",
    volume: String(n),
    edition: "Moon",
    id: n,
    isbn: "",
  }));
  sample.push({
    title: "Paper Boat",
    edition: "Paper",
    id: 9,
    volume: "1",
    isbn: "",
  });
  await page.route("**/api/books", (route) => route.fulfill({ json: sample }));
  await page.goto("/");
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.locator(".series")).toHaveCount(2);
  await page.getByLabel("Detailed cards").click();
  await expect(page.locator(".absent")).toBeVisible();
  await expect(page.locator(".absent")).toHaveText("·2");
  await page.getByRole("button", { name: "Missing volumes" }).click();
  await expect(page.locator(".series")).toHaveCount(1);
  await page.getByRole("searchbox").fill("paper");
  await expect(page.getByText("No matching series.")).toBeVisible();
  await page.getByText("Clear filters").click();
  await expect(page.locator(".series")).toHaveCount(2);
});
test("translations, grouping, cover upload and collection edits survive reload", async ({
  page,
  request,
}) => {
  const name = "Collection " + randomUUID();
  const seed = {
    title: name,
    edition: "Publisher",
    volume: "1",
    isbn: "",
    language: "en",
  };
  try {
    const saved = await request.post("/api/books", {
      headers: { "X-Shelf": "1" },
      data: [seed, { ...seed, volume: "2" }, { ...seed, language: "es" }],
    });
    expect(await saved.json()).toEqual({ added: 3 });
    await page.goto("/");
    await page.getByRole("button", { name: "Group by Language" }).click();
    const card = page
      .locator(".series")
      .filter({ hasText: name })
      .filter({ hasText: "English" });
    await expect(card).toContainText("2 volumes");
    await expect(page.locator(".series").filter({ hasText: name })).toHaveCount(
      2,
    );
    await card.click();
    await expect(page.locator(".owned-book")).toHaveCount(2);
    await page.getByRole("button", { name: "Close", exact: true }).click();
    await expect(page.locator(".owned-book")).toHaveCount(0);
    await card.click();
    await page
      .getByLabel("Choose cover for volume 2")
      .setInputFiles("public/192.png");
    await expect(card.locator("img")).toHaveAttribute("src", /\/cover\?v=/);
    await page.getByRole("button", { name: "Organize" }).click();
    await page
      .getByRole("combobox", { name: "Type", exact: true })
      .selectOption("Light novel");
    await page
      .getByRole("combobox", { name: "Custom shelf", exact: true })
      .fill("My favorites");
    await page.getByRole("button", { name: "Apply to 2 volumes" }).click();
    await expect(page.getByText("Collection updated")).toBeVisible();
    await page.getByRole("button", { name: "Group by Custom shelf" }).click();
    await page.reload();
    await expect(
      page.getByRole("button", { name: "Group by Custom shelf" }),
    ).toHaveAttribute("aria-pressed", "true");
    await expect(
      page.getByRole("heading", { name: /My favorites/ }),
    ).toBeVisible();
    await expect(card).toContainText("2 volumes");
    await expect
      .poll(() =>
        card
          .locator("img")
          .evaluate((img: HTMLImageElement) => img.naturalWidth),
      )
      .toBe(192);
    await card.click();
    await page.getByRole("button", { name: "Reset cover" }).click();
    await expect(card.locator("img")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Group by Type" }).click();
    await expect(
      page.getByRole("heading", { name: /Light novel/ }),
    ).toBeVisible();
  } finally {
    await cleanup(request, name);
  }
});
test("release reports separate languages, upcoming volumes, gaps and ISBN-prefilled additions", async ({
  page,
}) => {
  const first = {
    id: 1,
    title: "Orchard",
    edition: "Publisher",
    volume: "2",
    language: "en",
    isbn: "",
  };
  const v = (number: number, date: string) => ({
    number,
    date,
    isbn: number === 3 ? "9781974769148" : "",
    url: "https://example.com",
  });
  const report = {
    checked: "2026-03-01",
    source: "VIZ",
    url: "https://example.com",
    partial: false,
    releases: [v(2, "2025-01-01"), v(3, "2026-03-01"), v(4, "2026-03-02")],
  };
  let checked = false;
  await page.route("**/api/books", (route) =>
    route.fulfill({
      json: [
        { ...first, report: checked ? report : undefined },
        { ...first, id: 2, language: "es" },
      ],
    }),
  );
  await page.route("**/api/books/1/check", (route) => {
    checked = true;
    return route.fulfill({ json: report });
  });
  await page.goto("/");
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  const card = page.locator(".series").filter({ hasText: "English" });
  await card.click();
  await page.getByRole("button", { name: "Check releases" }).click();
  await expect(card).toContainText("Missing · 3");
  await expect(page.getByText(/^Upcoming ·/)).toContainText("Vol. 4");
  await expect(page.getByText("Unverified gaps · 1")).toBeVisible();
  await expect(
    page.locator(".series").filter({ hasText: "Spanish" }),
  ).toContainText("Possible gaps · 1");
  await expect(page.getByRole("button", { name: "Add volume 4" })).toHaveCount(
    0,
  );
  await page.getByRole("button", { name: "Add volume 3" }).click();
  await expect(page.getByLabel("ISBN-13")).toHaveValue("9781974769148");
  await expect(
    page.getByRole("combobox", { name: "Language", exact: true }),
  ).toHaveValue("en");
});
test("gallery, shelf collapse and saved sort order", async ({ page }) => {
  const books = ["Aster", "Bento", "Bento"].map((title, i) => ({
    title,
    volume: String(i || 1),
    isbn: "",
    edition: "",
    id: i + 1,
    language: "en",
    artwork: true,
  }));
  await page.route("**/api/books", (route) => route.fulfill({ json: books }));
  await page.route("**/api/books/*/cover*", (route) =>
    route.fulfill({ path: "public/192.png" }),
  );
  await page.goto("/");
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  const heading = page.getByRole("button", { name: /Manga 2 series/ });
  await expect(
    page.getByRole("button", { name: "Cover gallery" }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".series").first()).toContainText("Aster");
  await expect(page.locator(".series img")).toHaveCount(2);
  await heading.click();
  await expect(page.locator(".series").first()).not.toBeVisible();
  await heading.click();
  await page.getByRole("button", { name: "Sort by Most volumes" }).click();
  await expect(page.locator(".series").first()).toContainText("Bento");
  await page.getByRole("button", { name: "Detailed cards" }).click();
  await page.reload();
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(
    page.getByRole("button", { name: "Detailed cards" }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".series").first()).toContainText("Bento");
});
test("compact overview and small covers persist, including volume controls", async ({
  page,
}) => {
  const books = Array.from({ length: 13 }, (_, i) => ({
    id: i + 1,
    title: "Orchard",
    volume: String(i + 1),
    edition: "Publisher",
    language: "en",
    isbn: "",
  }));
  await page.route("**/api/books", (route) => route.fulfill({ json: books }));
  await page.goto("/");
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  const overview = page.locator(".overview");
  expect((await overview.boundingBox())!.height).toBeLessThan(160);
  await page.getByRole("button", { name: "Expand overview" }).click();
  expect((await overview.boundingBox())!.height).toBeGreaterThan(300);
  await page.getByRole("button", { name: "Smaller cards" }).click();
  await page.getByRole("button", { name: "Smaller cards" }).click();
  await page.reload();
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await page.getByRole("button", { name: "Collapse overview" }).click();
  await expect(page.getByRole("slider", { name: "Card size" })).toHaveValue(
    "0",
  );
  await page.locator(".series").click();
  expect(
    (await page.locator(".owned-book .jacket").first().boundingBox())!.width,
  ).toBeLessThan(65);
  await page.getByRole("button", { name: "Volume 2 options" }).click();
  await expect(page.getByLabel("Edit volume 2")).toBeVisible();
  for (const width of [320, 365, 393, 540, 721, 768, 1024, 1130, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
  }
});
test("incomplete barcode results explain the disabled add action", async ({
  page,
}) => {
  await page.route("**/api/isbn/*", (route) =>
    route.fulfill({
      json: {
        title: "Title only",
        volume: "",
        isbn: "9781975363178",
        edition: "Publisher",
      },
    }),
  );
  await page.goto("/");
  await page.getByText("Scan barcode", { exact: true }).click();
  await page.locator("dialog input[type=file]").setInputFiles("tests/oshi.png");
  await expect(page.getByText("Add the volume number above.")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Add to shelf" }),
  ).toBeDisabled();
  await page.getByLabel("Volume", { exact: true }).fill("1");
  await expect(
    page.getByRole("button", { name: "Add to shelf" }),
  ).toBeEnabled();
});

test("card size changes whole rows in both layouts", async ({ page }) => {
  const books = Array.from({ length: 18 }, (_, i) => ({
    id: i + 1,
    title: "Shelf " + i,
    volume: "1",
    edition: "Publisher",
    language: "en",
    isbn: "",
  }));
  await page.route("**/api/books", (route) => route.fulfill({ json: books }));
  await page.goto("/");
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  for (const layout of ["Detailed cards", "Cover gallery"]) {
    await page.getByLabel(layout).click();
    for (const width of [1350, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await page.getByRole("slider", { name: "Card size" }).focus();
      let previous = { width: Infinity, height: Infinity };
      for (const key of ["End", "ArrowLeft", "ArrowLeft", "ArrowLeft"]) {
        await page.keyboard.press(key);
        const box = (await page
          .locator(".collection-card")
          .first()
          .boundingBox())!;
        if (width === 1350 || layout === "Cover gallery")
          expect(box.width).toBeLessThan(previous.width);
        expect(box.height).toBeLessThan(previous.height);
        previous = box;
      }
      expect(previous.width).toBeLessThan(width / 2);
    }
  }
});
test("add all previous previews and skips owned volumes, upcoming releases and later gaps", async ({
  page,
}) => {
  const book = {
    id: 1,
    title: "Orchard",
    volume: "5",
    edition: "Publisher",
    language: "en",
    kind: "Manga",
    isbn: "",
  };
  const report = {
    checked: "2026-03-01",
    source: "VIZ",
    url: "https://example.com",
    partial: true,
    releases: [1, 2, 4, 5, 6].map((number) => ({
      number,
      date: number === 4 ? "2027-01-01" : "2025-01-01",
      url: "https://example.com",
      isbn: number === 1 ? "9781975363178" : "",
    })),
  };
  const items = [
    { ...book, report },
    { ...book, id: 2, volume: "2" },
    { ...book, id: 3, volume: "1", language: "es" },
  ];
  let submitted: any[] = [];
  await page.route("**/api/books", (route) => {
    if (route.request().method() === "POST") {
      submitted = route.request().postDataJSON();
      items.push(...submitted.map((b, i) => ({ ...b, id: i + 4 })));
      return route.fulfill({ json: { added: submitted.length } });
    }
    return route.fulfill({ json: items });
  });
  await page.goto("/");
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  const series = page.locator(".series").filter({ hasText: "English" });
  await series.click();
  const previous = page.getByRole("button", { name: /Add all previous/ });
  await previous.click();
  await expect(page.getByText(/Unverified numbers/)).toContainText("1, 3");
  await page.getByRole("button", { name: "Cancel" }).click();
  expect(submitted).toEqual([]);
  await previous.click();
  await page.getByRole("button", { name: "Add 2 volumes" }).click();
  await expect(previous).toHaveCount(0);
  await expect(series).toContainText("Missing · 6");
  const { id, ...fields } = book;
  expect(submitted).toEqual([
    { ...fields, volume: "1", isbn: "9781975363178" },
    { ...fields, volume: "3" },
  ]);
});
test("edit ISBN by barcode or AI preserves the book and other edits", async ({
  page,
  request,
}) => {
  const name = "Edit ISBN " + randomUUID();
  const headers = { "X-Shelf": "1" };
  const data = [{ title: name, volume: "9", edition: "Original", isbn: "" }];
  test.skip(
    (await (await request.get("/api/books")).json()).some(
      (b: any) => b.isbn === "9781975363178",
    ),
    "Fixture barcode already in use",
  );
  try {
    await request.post("/api/books", { headers, data });
    await page.goto("/");
    await page.locator(".series").filter({ hasText: name }).click();
    await page.getByLabel("Edit volume 9").click();
    await page.getByLabel("Edition or publisher").fill("Revised");
    const scan = page.getByRole("button", { name: "Scan ISBN" });
    await scan.click();
    await page
      .getByRole("dialog", { name: "Scan ISBN", exact: true })
      .getByLabel("Close", { exact: true })
      .click();
    await expect(page.getByLabel("Edition or publisher")).toHaveValue(
      "Revised",
    );
    await scan.click();
    await page
      .getByRole("dialog", { name: "Scan ISBN", exact: true })
      .locator("input[type=file]")
      .setInputFiles("tests/oshi.png");
    await expect(page.getByLabel("ISBN-13")).toHaveValue("9781975363178");
    await expect(page.getByLabel("Series", { exact: true })).toHaveValue(name);
    await expect(page.getByLabel("Volume", { exact: true })).toHaveValue("9");
    await expect(page.getByLabel("Edition or publisher")).toHaveValue(
      "Revised",
    );
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("Volume updated")).toBeVisible();
    await page.reload();
    await page.locator(".series").filter({ hasText: name }).click();
    await page.getByLabel("Edit volume 9").click();
    await expect(page.getByLabel("ISBN-13")).toHaveValue("9781975363178");
    await page.route("**/api/scan?target=isbn", (route) =>
      route.fulfill({ json: { isbn: "9781421536255" } }),
    );
    await scan.click();
    await page.getByRole("button", { name: /Read printed ISBN/ }).click();
    await page
      .getByRole("dialog", { name: "Read printed ISBN", exact: true })
      .getByRole("button", { name: "Choose photo" })
      .setInputFiles("tests/isbn.png");
    if (await page.getByLabel(/OpenAI API key/).isVisible())
      await page.getByLabel(/OpenAI API key/).fill("test");
    await page.getByRole("button", { name: /Analyze photo/ }).click();
    await expect(page.getByLabel("ISBN-13")).toHaveValue("9781421536255");
    await page
      .getByRole("dialog", { name: "Edit volume", exact: true })
      .getByLabel("Close", { exact: true })
      .click();
    const saved = (await (await request.get("/api/books")).json()).filter(
      (b: any) => b.title === name,
    );
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({
      isbn: "9781975363178",
      edition: "Revised",
      volume: "9",
    });
  } finally {
    await cleanup(request, name);
  }
});

test("individual spines and series dialog jackets open the correct volume", async ({
  page,
}) => {
  const books = Array.from({ length: 13 }, (_, i) => ({
    id: i + 1,
    title: "Orchard",
    volume: String(i + 1),
    edition: "Publisher",
    language: "en",
    isbn: i === 3 ? "9781975363178" : "",
  }));
  await page.route("**/api/books", (route) => route.fulfill({ json: books }));
  await page.goto("/");
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await page.getByLabel("Detailed cards").click();
  const spines = page.locator(".spine");
  const more = page.getByRole("button", { name: "Show all 13 volumes" });
  await expect(spines.nth(3)).toBeVisible();
  const count = await spines.count();
  await expect(more).toHaveText("+" + (13 - count));
  await spines.nth(3).hover();
  await expect(spines.nth(3).locator(".binding")).not.toHaveCSS(
    "transform",
    "none",
  );
  await expect(spines.first().locator(".binding")).toHaveCSS(
    "transform",
    "none",
  );
  await spines.nth(3).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toHaveAccessibleName("Volume 4");
  await expect(dialog).toContainText("9781975363178");
  await dialog.getByLabel("Next owned volume").click();
  await expect(dialog).toHaveAccessibleName("Volume 5");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(spines.nth(3)).toBeFocused();
  await more.click();
  await expect(dialog).toHaveAccessibleName("Orchard");
  await expect(page.locator(".volume-cover")).toHaveCount(13);
  const covers = page.locator(".volume-cover");
  await expect(covers.first()).toBeFocused();
  await covers.last().hover();
  await expect(covers.last().locator(".jacket")).not.toHaveCSS(
    "transform",
    "none",
  );
  await covers.last().click();
  const volume = page.getByRole("dialog", { name: "Volume 13" });
  await expect(volume.getByLabel("Next owned volume")).toBeDisabled();
  await volume.getByRole("button", { name: "Edit volume" }).click();
  await expect(page.getByLabel("Volume", { exact: true })).toHaveValue("13");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveAccessibleName("Orchard");
  await page.keyboard.press("Escape");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.getByLabel("Smaller cards").click();
  await page.locator(".series-toggle").click();
  await covers.nth(2).hover();
  await expect(covers.nth(2).locator(".jacket")).toHaveCSS("transform", "none");
  await covers.nth(2).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "Volume 3" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(covers.nth(2)).toBeFocused();
});

test("photo review reconciles a verified subtitle and imprint without crossing languages", async ({
  page,
}) => {
  const series = {
    id: 1,
    title: "Orchard: A Journey",
    volume: "14",
    edition: "Shonen Sunday",
    language: "en",
    isbn: "",
    report: {
      source: "VIZ",
      checked: "2026-03-01",
      partial: true,
      url: "https://example.com",
      releases: [
        {
          number: 13,
          date: "2025-03-01",
          isbn: "",
          url: "https://example.com",
        },
      ],
    },
  };
  await page.route("**/api/books", (route) =>
    route.fulfill({ json: [series] }),
  );
  await page.route("**/api/scan", (route) =>
    route.fulfill({
      json: ["en", "es"].map((language) => ({
        title: "Orchard",
        volume: "13",
        edition: "VIZ",
        isbn: "",
        language,
      })),
    }),
  );
  await page.goto("/");
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.locator(".series")).toContainText(series.title);
  await page.getByRole("button", { name: /Scan bookshelf/ }).click();
  if (await page.locator("dialog summary").count())
    await page.locator("dialog summary").click();
  await page.getByLabel(/OpenAI API key/).fill("test-only");
  await page
    .locator("dialog input[type=file]")
    .last()
    .setInputFiles("public/192.png");
  await page.getByRole("button", { name: "Analyze photo" }).click();
  const fields = page.getByLabel("Series", { exact: true });
  await expect(fields.first()).toHaveValue(series.title);
  await expect(page.getByLabel("Edition or publisher").first()).toHaveValue(
    series.edition,
  );
  await expect(fields.last()).toHaveValue("Orchard");
  await expect(page.getByText(/Matched an existing series/)).toHaveCount(1);
});

test("changing provider clears prior key and model, and sends the selected configuration", async ({
  page,
}) => {
  await page.route("**/api/scan", (route) => {
    const headers = route.request().headers();
    expect(headers["x-scan-provider"]).toBe("openrouter");
    expect(headers["x-scan-key"]).toBe("test-router");
    expect(headers["x-scan-model"]).toBe("vendor/vision");
    expect(headers["x-openai-key"]).toBeUndefined();
    return route.fulfill({
      json: [
        {
          title: "Orchard Deluxe",
          volume: "1",
          edition: "Print",
          language: "en",
          binding: "Deluxe hardcover",
          evidence: "Rigid boards and foil lettering",
          isbn: "",
        },
      ],
    });
  });
  await page.goto("/");
  await page.getByLabel("Scan settings").click();
  await page.getByLabel(/OpenAI API key/).fill("test-only");
  await page.getByLabel("Model ID").fill("model-a");
  await page.getByLabel("AI provider").selectOption("openrouter");
  await expect(page.getByLabel("Model ID")).toHaveValue("");
  await expect(page.getByLabel(/OpenRouter API key/)).toHaveValue("");
  await page.getByLabel(/OpenRouter API key/).fill("test-router");
  await page.getByLabel("Model ID").fill("vendor/vision");
  await page.getByRole("button", { name: "Done" }).click();
  await page.getByRole("button", { name: /Scan bookshelf/ }).click();
  await page
    .locator("dialog input[type=file]")
    .last()
    .setInputFiles("public/192.png");
  await page.getByRole("button", { name: "Analyze photo" }).click();
  await expect(page.getByLabel("Book format")).toHaveValue("Deluxe hardcover");
  await expect(page.getByText(/Rigid boards/)).toBeVisible();
  await page.getByLabel("Book format").selectOption("Paperback");
  await expect(page.getByLabel("Series", { exact: true })).toHaveValue(
    "Orchard",
  );
});

test("release shopping uses titles for Libristo and preserves the edition on Amazon", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date("2026-03-01T12:00:00Z"));
  const book = (
    id: number,
    language: string,
    volume: string,
    number: number,
    date: string,
    isbn: string,
  ) => ({
    id,
    title: "Golden Kamuy",
    kind: "Manga",
    language,
    volume,
    isbn: "",
    edition: "Publisher",
    report: {
      source: "Publisher",
      url: "https://example.org",
      checked: "2026-03-01",
      partial: true,
      releases: [
        { date, number, isbn, url: "https://example.org/" + id },
        {
          number: 8,
          date: "2026-10-01",
          isbn: "",
          url: "https://example.org/later",
        },
      ],
    },
  });
  const books = [
    book(1, "en", "1", 2, "2026-04-04", "9781421594897"),
    book(2, "es", "1", 2, "2026-03-12", "9788467984484"),
    book(3, "it", "2", 2, "2026-03-14", "9781421536255"),
  ];
  let region = "es";
  await page.route("**/api/marketplace", (route) => {
    if (route.request().method() === "PUT")
      region = route.request().postDataJSON().region;
    return route.fulfill({ json: { region } });
  });
  await page.route("**/api/books", (route) => route.fulfill({ json: books }));
  await page.goto("/");
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  const tray = page.getByRole("region", { name: "Release calendar" });
  const releases = tray.getByRole("article");
  await expect(releases).toHaveCount(2);
  await expect(releases.first()).toContainText("Spanish");
  await expect(releases.last()).toContainText("English");
  const spanish = tray.getByRole("link", { name: /in Spanish on Amazon/ });
  const english = tray.getByRole("link", { name: /in English on Amazon/ });
  await expect(spanish).toHaveAttribute(
    "href",
    "https://www.amazon.es/s?k=9788467984484",
  );
  await expect(english).toHaveAttribute(
    "href",
    "https://www.amazon.es/s?k=9781421594897",
  );
  await page.getByLabel("Account", { exact: true }).click();
  await page.getByLabel("Amazon marketplace").selectOption("co.jp");
  await page.getByRole("button", { name: "Save marketplace" }).click();
  await expect(english).toHaveAttribute(
    "href",
    "https://www.amazon.co.jp/s?k=9781421594897",
  );
  await expect(spanish).toHaveAttribute(
    "href",
    "https://www.amazon.co.jp/s?k=9788467984484",
  );
  await tray.getByRole("button", { name: /All dates/ }).click();
  await expect(releases).toHaveCount(5);
  await expect(tray.locator(".order-link")).toHaveCount(10);
  await expect(
    releases.first().getByRole("link", { name: /in Spanish on Libristo/ }),
  ).toHaveAttribute(
    "href",
    "https://www.google.com/search?q=Libristo+Golden+Kamuy+vol+2+Spanish",
  );
  await expect(
    releases
      .last()
      .getByRole("link", { name: /Golden Kamuy/ })
      .first(),
  ).toHaveAttribute("href", "https://example.org/later");
  await tray.getByRole("button", { name: /Upcoming releases/ }).click();
  await expect(releases.first()).toBeHidden();
  await page.locator(".series").filter({ hasText: "English" }).click();
  await expect(
    page.locator(".shop-edition").getByRole("link", { name: /on Amazon/ }),
  ).toHaveAttribute("href", "https://www.amazon.co.jp/s?k=9781421594897");
  await expect(
    page.locator(".shop-edition").getByRole("link", { name: /on Libristo/ }),
  ).toHaveAttribute(
    "href",
    "https://www.google.com/search?q=Libristo+Golden+Kamuy+vol+2",
  );
  await page.getByLabel("Volume to find in stores").selectOption("8");
  const shop = page.locator(".shop-edition");
  await expect(shop.getByRole("link", { name: /on Libristo/ })).toHaveAttribute(
    "href",
    "https://www.google.com/search?q=Libristo+Golden+Kamuy+vol+8",
  );
  await expect(shop.getByRole("link", { name: /on Amazon/ })).toHaveAttribute(
    "href",
    "https://www.amazon.co.jp/s?k=Golden+Kamuy+Vol.+8+English+Publisher",
  );
  await expect(shop).not.toContainText("ISBN");
  await page.reload();
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(
    tray.getByRole("button", { name: /Releasing soon/ }),
  ).toHaveAttribute("aria-expanded", "false");
});

test("series dialogs stay centered without moving the shelf in either layout", async ({
  page,
}) => {
  const books = [
    {
      id: 700,
      title: "Maple",
      volume: "1",
      edition: "A",
      kind: "Manga",
      language: "en",
      isbn: "",
    },
    {
      id: 701,
      title: "Pine",
      volume: "1",
      edition: "B",
      kind: "Novel",
      language: "es",
      isbn: "",
    },
    {
      id: 702,
      title: "Oak",
      volume: "3",
      edition: "C",
      kind: "Manga",
      language: "en",
      isbn: "",
    },
  ];
  books.push(
    ...Array.from({ length: 24 }, (_, i) => ({
      ...books[2],
      id: 703 + i,
      volume: String(i + 4),
    })),
  );
  await page.route("**/api/books", (route) => route.fulfill({ json: books }));
  await page.goto("/");
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  const trigger = (title: string) =>
    page.getByRole("button", { name: new RegExp("^" + title + " ·") });
  const dialog = page.getByRole("dialog");
  const cards = page.locator(".collection-card");
  const positions = () =>
    cards.evaluateAll((els) =>
      els.map((el) => el.getBoundingClientRect().toJSON()),
    );
  for (const width of [390, 1440]) {
    const height = width === 390 ? 844 : 960;
    await page.setViewportSize({ width, height });
    await page.getByLabel("Cover gallery").click();
    let bounds;
    for (const title of ["Maple", "Oak", "Pine"]) {
      const button = trigger(title);
      await button.scrollIntoViewIfNeeded();
      await expect(button).toHaveAttribute("aria-haspopup", "dialog");
      const before = await positions();
      await button.click();
      await expect(dialog).toHaveAccessibleName(title);
      const box = (await dialog.boundingBox())!;
      expect(box.x + box.width / 2).toBeCloseTo(width / 2, 0);
      expect(box.y + box.height / 2).toBeCloseTo(height / 2, 0);
      bounds ??= box;
      expect(box).toEqual(bounds);
      expect(await positions()).toEqual(before);
      const body = dialog.locator(".series-body");
      expect(await body.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(
        0,
      );
      await dialog.getByRole("heading", { name: title }).click();
      await expect(dialog).toBeVisible();
      if (title === "Oak") {
        await dialog.locator(".volume-cover").last().scrollIntoViewIfNeeded();
        expect(await body.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
        await expect(
          dialog.getByLabel("Close", { exact: true }),
        ).toBeInViewport();
        await dialog.getByLabel("Close", { exact: true }).click();
      } else if (title === "Pine") {
        await page.mouse.click(2, 400);
      } else {
        await page.keyboard.press("Escape");
      }
      await expect(dialog).toHaveCount(0);
      await expect(button).toBeFocused();
      expect(await positions()).toEqual(before);
    }
    await page.getByLabel("Detailed cards").click();
    await trigger("Pine").click();
    await expect(dialog).toHaveAccessibleName("Pine");
    expect(await dialog.boundingBox()).toEqual(bounds);
    await page.keyboard.press("Escape");
  }
});

test("partial releases show unverified gaps and a running check survives closing the series", async ({
  page,
}) => {
  let phase = "partial";
  let checks = 0;
  const title = "Demon Slayer: Kimetsu no Yaiba";
  await page.route("**/api/books", (route) => {
    const partial = phase !== "complete";
    const releases = Array.from({ length: 23 }, (_, i) => ({
      number: i + 1,
      date: "2021-08-03",
      isbn: "",
      url: "https://example.org/",
    })).filter((v) => !partial || v.number === 1 || v.number >= 7);
    return route.fulfill({
      json: [
        {
          id: 109,
          title,
          edition: "VIZ",
          volume: "1",
          language: "en",
          kind: "Manga",
          isbn: "",
          report: {
            checked: "2026-12-15",
            source: "VIZ",
            url: "https://example.org/",
            partial,
            releases,
          },
        },
      ],
    });
  });
  await page.route("**/api/books/109/check", (route) => {
    expect(route.request().headers().prefer).toBe("respond-async");
    checks++;
    phase = "checking";
    return route.fulfill({ status: 202, json: { checking: true } });
  });
  await page.route("**/api/books/109/check-status", (route) =>
    route.fulfill({
      json:
        phase === "checking"
          ? { checking: true, source: "VIZ", checked: 18, total: 23 }
          : { checking: false },
    }),
  );
  await page.goto("/");
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  const card = page.locator(".collection-card").filter({ hasText: title });
  await expect(card).toContainText("Unverified gaps 2–6");
  await card.locator(".series-toggle").click();
  const dialog = page.locator(".series-dialog");
  await expect(dialog.getByText("Unverified gaps · 2–6")).toBeVisible();
  await expect(dialog.getByLabel("Add volume 2", { exact: true })).toHaveCount(
    0,
  );
  await expect(dialog.getByText("Add all previous")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Check releases" }).click();
  await expect(dialog.getByText(/18 of 23 listings checked/)).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Organize" })).toBeEnabled();
  await page.keyboard.press("Escape");
  await card.locator(".series-toggle").click();
  await expect(dialog.getByText(/18 of 23 listings checked/)).toBeVisible();
  phase = "complete";
  await expect(
    dialog.getByLabel("Add volume 2", { exact: true }),
  ).toBeVisible();
  await expect(dialog.getByText("Released and missing · 22")).toBeVisible();
  await expect(card).toContainText("Missing · 2–23");
  await expect(card).not.toContainText("Unverified gaps");
  expect(checks).toBe(1);
});
