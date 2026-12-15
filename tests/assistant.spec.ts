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
  await expect(panel.locator(".ask-answer")).toContainText("Catalog coverage");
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
