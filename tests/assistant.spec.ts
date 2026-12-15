import { test, expect } from "@playwright/test";
test.use({
  baseURL: "http://127.0.0.1:7480",
  viewport: { width: 375, height: 720 },
});

test("Ask Shelf shortcuts, recent chats and shopping run without a provider", async ({
  page,
}) => {
  await page.goto("/");
  await page.locator(".tools .ask-launch").click();
  const panel = page.getByRole("dialog", { name: "Ask Shelf" });
  await expect(panel).toBeVisible();
  expect(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  const response = page.waitForRequest("**/api/assistant");
  await panel.getByText("Summarize my shelf").click();
  const request = await response;
  expect(request.headers()["x-openai-key"]).toBeUndefined();
  expect(request.postDataJSON().quick).toBe("get_collection_stats");
  await expect(panel.locator(".ask-summary dd")).toHaveCount(4);
  await expect(panel.locator(".ask-answer")).toContainText(
    /Catalog coverage|Add your first book/,
  );
  await page.reload();
  await page.locator(".tools .ask-launch").click();
  await panel.getByLabel("Recent chats").click();
  await panel.getByText("Summarize my shelf").click();
  await expect(panel.locator(".ask-answer")).toBeVisible();
  await panel.getByLabel("New chat").click();
  await panel.getByText("Plan a shopping trip").click();
  await panel.getByLabel("Budget").fill("25");
  await panel.getByLabel("Skip books on my wishlist").check();
  await panel.getByText("Build shopping list").click();
  await expect(panel.locator(".ask-answer")).toContainText(
    /Estimated cost|No verified/,
  );
  await panel.getByLabel("Recent chats").click();
  await panel
    .getByLabel(/Delete chat/)
    .first()
    .click();
  await expect(panel.locator(".ask-recent")).toHaveCount(1);
});

test("series questions carry the selected ID, show evidence, follow up and stop", async ({
  page,
}) => {
  const book = {
    id: 812,
    title: "Mock series",
    language: "en",
    kind: "Manga",
    volume: "1",
    edition: "Example",
    isbn: "",
    label: "PRIVATE",
  };
  await page.route("**/api/books", (route) => route.fulfill({ json: [book] }));
  await page.route("**/api/books/*/description", (route) =>
    route.fulfill({ json: {} }),
  );
  let calls = 0;
  const requests: any[] = [];
  await page.route("**/api/assistant", async (route) => {
    requests.push(route.request().postDataJSON());
    if (++calls === 3) {
      await new Promise((r) => setTimeout(r, 350));
      await route.abort().catch(() => {});
      return;
    }
    await route.fulfill({
      contentType: "application/x-ndjson",
      body: [
        {
          source: {
            tool: "get_series",
            result: {
              total: 1,
              items: [
                {
                  ...book,
                  label: undefined,
                  owned: 1,
                  verifiedMissing: 0,
                  catalog: "unavailable",
                },
              ],
            },
          },
        },
        { text: "First " },
        { text: "answer." },
        { done: true },
      ]
        .map((x) => JSON.stringify(x) + "\n")
        .join(""),
    });
  });
  await page.goto("/");
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await page
    .getByRole("button", { name: /^Mock series/ })
    .first()
    .click();
  await page.locator(".shelf-toolbar .ask-launch").click();
  const panel = page.locator(".ask-panel");
  await expect(panel.locator(".ask-scope")).toContainText("Mock series");
  await panel.getByLabel("Assistant settings").click();
  await panel.getByLabel(/OpenAI API key/).fill("browser-test-only");
  await panel.getByLabel("Collecting preferences").fill("Prefer print.");
  await panel.getByText("Done", { exact: true }).click();
  const field = panel.getByLabel("Ask a question");
  await field.fill("Do I own this?");
  await field.press("Enter");
  await expect(panel.locator(".ask-answer")).toHaveText("First answer.");
  expect(requests[0]).toMatchObject({
    bookId: 812,
    volume: false,
    preferences: "Prefer print.",
  });
  expect(JSON.stringify(requests)).not.toContain("PRIVATE");
  await expect(panel.locator(".ask-record")).toContainText("Mock series");
  await field.fill("Which edition?");
  await field.press("Enter");
  await expect(panel.locator(".ask-answer")).toHaveCount(2);
  expect(requests[1].history).toEqual([
    { question: "Do I own this?", answer: "First answer." },
  ]);
  await field.fill("Cancel me");
  await field.press("Enter");
  await panel.getByLabel("Stop reply").click();
  await expect(field).toHaveValue("Cancel me");
  expect(
    await page.evaluate(() => sessionStorage.getItem("ask-shelf-recent")),
  ).not.toContain("browser-test-only");
  await page.keyboard.press("Escape");
  await expect(page.locator(".series-dialog")).toBeVisible();
});

test("saved summaries group shelf figures and safely render older formatted answers", async ({
  page,
}) => {
  await page.addInitScript(() => {
    sessionStorage.setItem(
      "ask-shelf-recent",
      JSON.stringify([
        {
          id: "summary",
          turns: [
            {
              question: "summarize again",
              via: "OpenAI",
              quick: false,
              answer:
                "📚 **Your manga shelf summary**\n\n- **Total books:** 96\n- **Catalog coverage:** 1 of 31 (3.2%)\n- **Verified missing:** 13\n\n**Collection status:** One report.\n\n💡 **Next step:** Check another series.\n\n[Untrusted](javascript:alert(1)) ![image](https://example.org/pixel) <img src=x onerror=alert(1)>",
              sources: [
                {
                  tool: "get_collection_stats",
                  result: {
                    books: 96,
                    editions: 31,
                    editionsWithReport: 1,
                    partialReports: 0,
                    isbnConflicts: 0,
                    verifiedMissing: 13,
                    upcoming: 0,
                  },
                },
              ],
            },
          ],
        },
      ]),
    );
  });
  await page.goto("/");
  await page.locator(".tools .ask-launch").click();
  const panel = page.locator(".ask-panel");
  await panel.getByLabel("Recent chats").click();
  await panel.getByText("summarize again").click();
  await expect(panel.locator(".ask-summary dd")).toHaveText([
    "96",
    "31",
    "13",
    "0",
  ]);
  await expect(panel.getByRole("progressbar")).toHaveAttribute("max", "31");
  await expect(panel.locator(".ask-coverage")).toContainText("3.2%");
  await expect(panel.locator(".ask-answer")).not.toContainText("**");
  await expect(panel.locator(".ask-prose aside strong")).toHaveText(
    "Next step:",
  );
  await expect(panel.locator(".ask-prose a, .ask-prose img")).toHaveCount(0);
  await panel.getByText("Detailed figures").click();
  await expect(panel.locator(".ask-prose dd")).toHaveText([
    "96",
    "1 of 31 (3.2%)",
    "13",
  ]);
  const request = page.waitForRequest("**/api/assistant");
  await panel.getByText("See missing volumes").click();
  expect((await request).postDataJSON().quick).toBe("get_missing_volumes");
});

test("price cards group by edition, show the estimate basis and link each exact ISBN", async ({
  page,
}) => {
  const book = {
    title: "My Dress-Up Darling",
    kind: "Manga",
    language: "en",
    edition: "Seinen Manga",
    source: "Publisher",
    checked: "2026-03-01",
  };
  const items = ["9781646094325", "9781646094998"].map((isbn, j) => ({
    ...book,
    isbn,
    volume: String(j + 14),
    status: "missing",
    priceBasis: "default",
    costCents: 1200,
  }));
  await page.route("**/api/assistant", (route) =>
    route.fulfill({
      contentType: "application/x-ndjson",
      body: [
        {
          source: {
            tool: "get_series",
            result: {
              total: 1,
              items: [
                {
                  ...book,
                  owned: 13,
                  verifiedMissing: 2,
                  catalog: "available",
                },
              ],
            },
          },
        },
        {
          source: {
            tool: "get_missing_volumes",
            result: { total: 2, items, currency: "EUR", pageCostCents: 2400 },
          },
        },
        { text: "Estimate **€24" },
        { text: " for both**.\n\n- **Volume 14**\n- **Volume 15**" },
        { done: true },
      ]
        .map((frame) => JSON.stringify(frame) + "\n")
        .join(""),
    }),
  );
  await page.goto("/");
  await page.locator(".tools .ask-launch").click();
  const panel = page.locator(".ask-panel");
  await panel.getByLabel("Assistant settings").click();
  await panel.getByLabel(/OpenAI API key/).fill("browser-test-only");
  await panel.getByText("Done", { exact: true }).click();
  await panel
    .getByLabel("Ask a question")
    .fill("current price on my dress up darling missing books");
  await panel.getByLabel("Send question").click();
  await expect(panel.locator(".ask-prose li strong")).toHaveText([
    "Volume 14",
    "Volume 15",
  ]);
  const result = panel.locator(".ask-sources details[open]");
  await expect(result.locator(".ask-total")).toContainText("€24.00");
  await expect(result.locator(".ask-edition-head strong")).toHaveText([
    book.title,
  ]);
  for (const [i, row] of items.entries()) {
    const record = result.locator(".ask-record").nth(i);
    await expect(record).toContainText("Default format estimate");
    await expect(record).toContainText("€12.00");
    const link = record.locator(".ask-shops a").first();
    expect(
      new URL((await link.getAttribute("href"))!).searchParams.get("k"),
    ).toBe(row.isbn);
  }
  await page.setViewportSize({ width: 320, height: 680 });
  expect(
    await panel
      .locator(".ask-log")
      .evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).toBe(true);
});
