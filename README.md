# Manga Shelf

Track your manga by series, edition and language. Scan a barcode with your phone, photograph a bookshelf, or enter a volume by hand. Manga Shelf checks publisher catalogs to show which released books you still need.

[Try the iOS and Android app](docs/mobile.md) · [Self-host with Docker](docs/self-hosting.md) · [Run locally](#run-locally) · [Collectibles](#collectibles) · [Ask Shelf](#ask-shelf) · [Connect an MCP client](docs/mcp.md) · [Configure AI](#ai-settings)

![Dark mode gallery with the illustrated overview, Manga pinned and six series on the shelf](docs/screenshots/library.png)

## Start with Docker

From a fresh checkout, use Bash with Docker Compose v2 and OpenSSL installed.

```bash
./docker/init.sh
docker compose -f compose.yaml -f compose.https.yaml up -d --build --wait
read -rs -p 'Choose a password with at least 12 characters: ' shelf_password
printf '\n'
printf '%s' "$shelf_password" | docker compose exec -T app /app/manga-shelf set-password reader
unset shelf_password
```

[Trust the local HTTPS certificate](docs/self-hosting.md#start-with-local-https) and open [https://localhost](https://localhost). Sign in as `reader`. The [self-hosting guide](docs/self-hosting.md) covers LAN access, your own reverse proxy, changing the password, upgrades and backups. An AI key is optional.

## Your library

- Open **Reading & loans** to resume a page, mark a book read, record a loan or return, or find books you’ve rated. Each volume can have a short review. Anyone signed into this library can see these details.
- Use **Shelf audit** to scan or check off physical copies. Search for unchecked books and review a batch before assigning its physical location. Checkmarks stay in the current tab. Locations sync across devices and leave custom shelf labels intact.
- Use the [Expo phone app](docs/mobile.md) for a live connection to the hosted library. Save a read-only copy in **Store mode** to check barcodes, missing volumes and your wishlist without reaching your home server.

- Tap the pin beside a group heading to move it to the top. Tap it again to unpin. Each grouping remembers its own pins across devices, with the most recent first. In **Type**, Manga starts pinned and Art book sorts last unless you pin it.
- Tap a series to open its collection in a centered window. Close it with **×**, click outside, or press **Escape** to return to the same spot on the shelf. Select a numbered spine or cover for volume details. Use the arrows to browse owned books. **+N** reveals the full list.
- Switch between gallery and detailed cards. Adjust **Card size** to fit more books per row. In compact layouts, tap the volume number to reveal its controls.
- Group by type, language, publisher, genre or custom shelf. Use **Organize** to change the language, type or shelf for an edition.
- The compact header expands to a day or night illustration. Theme, layout and size preferences stay in your browser.

![Light mode with a compact overview, detailed cards and numbered book spines](docs/screenshots/cards.png)

<p align="center">
  <img src="docs/screenshots/phone.png" width="32%" alt="Mobile gallery with shelf filters and a pinned Manga group">
  <img src="docs/screenshots/series.png" width="32%" alt="Expanded One Piece collection with individual covers and ISBNs">
  <img src="docs/screenshots/volume.png" width="32%" alt="One Piece volume 4 with edition details and navigation between volumes">
</p>

The screenshots use sample data. Cover art shown in the demo comes from the [VIZ catalog](https://www.viz.com/manga-books) and belongs to the respective rights holders.

## Run locally

Built with Laravel Go, Inertia, React, TypeScript, PostgreSQL and ZXing WebAssembly. The development server keeps its own database under `.local/postgres` and uses a private Unix socket.

Requires Go 1.27.5+, Bun, OpenSSL and PostgreSQL tools (initdb and pg_ctl). From this directory as a regular user, run

```sh
bun install --frozen-lockfile
bun dev
```

Open [Manga Shelf](http://127.0.0.1:7480/). The desktop listener only accepts local connections. Restart it with `bun dev` after rebuilding or changing server settings. Stop the local database with `pg_ctl -D "$PWD/.local/postgres" stop` after stopping the app. To use an existing dedicated PostgreSQL database instead, set `SHELF_DB` to its pgx connection string before startup. The app creates its volumes table and unique indexes at startup.

## Ask Shelf

Open **Ask Shelf** next to **On my shelf**, inside a series, or on a volume. Opening it from a book limits every query to that edition. Choose **Whole library** to start a broader conversation.

- Use the shortcuts without an AI key to see your collection summary, missing volumes, upcoming releases or wishlist. **Suggest manga** opens the built-in recommendations.
- **Plan a shopping trip** estimates up to 12 published, missing volumes using your saved currency and price settings. It prioritizes complete reports and shorter gaps. You can skip wishlist entries. Check the source cards for catalog dates, partial reports and ISBNs before buying. Prices are estimates.
- Ask “What would my missing volumes of My Dress-Up Darling cost?” to see the estimate for the volumes shown. Each card identifies the price source and offers store searches. Amazon uses your selected marketplace and the exact ISBN when available. Check the listing for current prices and stock.
- For free-form questions, open **Assistant settings** and choose a [provider](#ai-settings) and model with tool calling and streaming. Try “What can I finish for €40?” or “Which of these are on my wishlist?” Stop a reply at any time. The model has read-only access. You can open a volume or save an individual release yourself with the heart on its card.

Each typed question can make two provider calls, one to choose queries and one to write the answer. These can include your question, up to four recent exchanges, collecting preferences, selected edition or volume, currency and matching shelf data. The queries omit shelf labels, physical locations, loan and reading records, reviews, credentials and photos. Anything you type can be shared with the provider. The ten most recent conversations are kept in this tab’s session storage, with up to 12 exchanges each. Delete chats from **Recent chats**. Preferences stay in this browser until you clear them.

## Connect an MCP client

Ask an external assistant which editions you own, what is missing or which wishlist entries match a title. The optional [MCP server](docs/mcp.md) uses the official Go SDK and runs over stdio. The seven tools read the existing database without starting the web app. No Manga Shelf AI key is required.

## Hosting without Docker

A hosted instance uses one shared library and one account. Supply a dedicated PostgreSQL connection string in `SHELF_DB`, a stable application key in `APP_KEY` (a `base64:` prefix followed by 32 random bytes encoded in base64), and the hostname in `SHELF_HOST`. Build with `bun run build` and `go build -o manga-shelf .`. Set the initial password by running `./manga-shelf set-password USERNAME` with the password supplied on standard input. Run `./manga-shelf` from the directory containing `public/`.

Setting `SHELF_HOST` enables sign-in and binds HTTP to all interfaces on port 7480. Place it behind a trusted HTTPS proxy preserving the host header and restrict direct access to the private network. Use **Account → Change password** to update your password. **Open on phone** displays the HTTPS address as a QR code. Keep database backups and environment files private.

## Scan a book

- **Scan barcode** reads EAN-13 in the browser from the live camera or a photo. You can type the ISBN too. The scanner checks your shelf and saved release listings first. If needed, it sends only the ISBN to Open Library and optionally Google Books. When a matching book has no ISBN, choose **Add ISBN to existing book** to fill it without changing your other details. For a possible edition mismatch, choose **Review match** before confirming, or add a separate edition. An existing ISBN is never overwritten by this shortcut. Catalog data can be incomplete. Confirm or correct the series, volume and edition.
- **Edit volume → Scan ISBN** fills just the ISBN from a camera or a barcode photo. For printed digits, choose **Read printed ISBN from photo with AI** and then **Analyze photo**. This sends the photo to your selected provider using the same settings as a bookshelf scan. Check the number before tapping **Save changes**.
- **Scan bookshelf** accepts a camera picture or file. Take a straight-on, well-lit photo of a short row with readable numbers. The browser resizes the image and re-encodes it as JPEG. Only **Analyze photo** submits the image to the Go app and the selected provider. The app does not persist scan photos. The model uses visible clues such as spine height, thickness, lettering and binding to suggest the book format. Check its suggestion against the book, particularly when standard and Deluxe editions both have hard covers. Check every suggestion, add missed spines and save the selected rows. Uncertain matches start unchecked.
- **Add manually** suggests series from your shelf first. After three characters and a short pause, the server checks the selected language (English by default). English searches use a cached VIZ title list first. For other languages or when there is no strong match, the server sends the title and language to Open Library. If Open Library is slow or finds nothing, the server automatically tries Google Books, then Apple Books using the corresponding storefront. Apple Books suggestions are title hints only. Confirm the printed edition and language before adding. If the catalogs are unavailable, **Try again** keeps your entries. Suggestions include novels, general books and art books. For **The Art of S.T.A.L.K.E.R. 2**, choose **Art book** and **Standalone**. The game number stays in the title. Pick a suggestion to fill editable details. A specific print result can fill the volume and ISBN. For example, search for **Lord of Mysteries** or **The Clown Part 1**. The prefilled ISBN clears if you edit the volume or edition. You can also finish the form without a catalog or AI key. Choose **One-shot** or **Standalone** for an unnumbered book, including during scan review. Open a series to edit or remove a saved volume. Each ISBN is unique. The series title, edition, language, type and volume number together must also be unique. Keep the same edition label across a translation.

## Collectibles

Open **Collectibles → Add collectible** to catalog a figure, statue, whole collector’s edition or an individual piece from a set. A name is enough. Select **Start from an example** for editable suggestions, or type part of a name such as `Expedition 33` or `Stalker 2`. Nothing is added until you save.

![Sample gallery with collectible photos, estimated value and height filters](docs/screenshots/collectibles.png)

The demo uses sample values. The photos come from [Expedition 33](https://www.expedition33.com/collectors-edition), [PLAION](https://hftr-support.plaion.com/en/games/stalker2/article/282-Physical-Game-Editions-and-Bonuses/) and [Alliance Entertainment](https://mediacdn.aent-m.com/prod-img/500/52/4293652-3102616.jpg). Matching examples show product images automatically. The live Frieren example uses [Good Smile’s product photo](https://www.goodsmile.com/en/product/56111/Nendoroid%2BFrieren).

| Example | What to record |
| --- | --- |
| [Clair Obscur: Expedition 33](https://www.expedition33.com/collectors-edition) | Monolith Music Box Statuette, 20.3 cm. Pick your actual edition, including the Monolith Set if applicable. |
| [S.T.A.L.K.E.R. 2](https://support.stalker2.com/en-US/kb/article/10/ultimate-habar-pack---physical-edition) | Stalker Figurine. Edit the set name to match your box. |
| [Frieren](https://myfigurecollection.net/item/2059185) | Nendoroid #2367, original JAN `4580590178878`. Reissues can use different barcodes. |
| [Marin Kitagawa, Swimsuit Ver.](https://www.goodsmile.com/en/product/12232/Marin%2BKitagawa%2BSwimsuit%2BVer.) | Good Smile Company, 1/7 scale, 24 cm. Check the scale because other figures share this name. |
| [2B Exploration](https://www.proof-toy.com/2024/07/04/4582666820582/) | PROOF, 1/7 scale, about 31 cm, JAN `4582666820582`. Look for the steps, railing and Pod 042. |
| [NieR:Automata 2B](https://www.prime1studio.com/niera-1-4-scale-2b-yorha-no-2-type-b/SEM-02.html) | Prime 1 Studio and Square Enix, model SEM-02, 1/4 scale, 52.2 cm. |

- For a bundle, tick **Shared box barcode**. Open the saved piece and choose **Add another piece from set** to reuse the game, edition, location, status and shared code. Each piece keeps its own photo, condition and price.
- **Scan barcode** accepts a camera scan, photo or typed JAN/EAN-13 or UPC-A. Scans and **Look up** send the barcode to UPCitemdb. **Search by name** sends the piece name, which can include a character or product number. Check results before applying them. Selected listings can load a product photo from a supported image host. Coverage varies and [free searches have limits](https://www.upcitemdb.com/wp/docs/main/development/plan/).
- **Add from photo → Identify with AI** sends a picture of up to 20 pieces and any clues to the provider in Scan settings. For a single piece, choose a suggested match. For a group, review the individual crops. Possible duplicates and uncertain matches start unchecked. Use **Edit details** to correct a name or add a height, or **Add missed piece** for anything the scanner missed. Choose **Add selected** to save the checked pieces together.
- In **Review matches**, check the photos beside **Use details**. Supported Good Smile and Prime 1 listings can offer several angles. On a saved piece, **Preview photos** lets you compare the available images without changing your display photo. Choose **Use official photo** and save the edit to switch.
- Under **Display photo**, choose **My photo** for your own picture or individual crop, **Official photo** for supported manufacturer or publisher images, or **Catalog photo** for other supported listings. Availability depends on the match. Choosing an online photo saves a reference to it and discards the uploaded photo for that piece when you save. The full group picture is never added to your collection.
- **Find photos & prices** sends search keywords or a barcode to UPCitemdb. With OpenAI configured, web search also sends product details and clues to OpenAI. Each piece gets a separate search and may incur fees. Turn off automatic group price lookups before scanning to search later. Other providers use the product catalog after identification. Manual entry, barcode and basic name searches work without AI.
- **Estimate all** starts with the entire collection selected, including wishlists and preorders. Choose **Select unpriced** to narrow it down, then **Find photos & prices**. Exact matches can suggest a price for an unpriced piece. Use **Review matches** to compare listings and **Use estimate** to choose a price. Check the listing, date, currency, condition and edition. A dated asking price can differ from a resale value. You can enter a value manually. **Save estimates** only updates changed estimates on selected pieces. Purchase prices stay separate.
- The review total covers checked pieces. The gallery total covers owned items. Both group amounts by currency and skip unknown prices. For example, with two statues and a figure in one photo you can keep a personal crop for one statue, choose official images for the others and save all three even if only two have prices. Avoid counting both a full set and its contents.
- Combine type and scale filters with minimum and maximum height in centimetres. Both endpoints are included. A height filter excludes pieces with unknown heights. A scale such as 1/7 does not imply a height.
- Filter by type, ownership, wishlist or preorder. Search by game, character, manufacturer, ID, barcode or location. Choose an existing title in **Game or series** to get a **View books** shortcut.
- The Collectibles gallery updates on other open devices after a save or deletion. A background tab catches up when you return to it. Unsaved drafts and active filters stay in place.
- Collectibles have their own wishlist and stay separate from book counts, release checks, book valuation, book exports and offline Store mode. A full PostgreSQL backup includes the pieces and photos.

## Library tools

Use the top navigation bar to open the value estimate, release inbox, achievement gallery and import/export tools. On phones these controls sit just under the logo.

- **Wishlist** saves books separately from your collection. Tap the heart beside a catalog result or recommendation, or select **Add to wishlist** while reviewing a book. Open **Wishlist** beside **Suggest manga** to browse covers, search, remove or review saved entries. The server caches jackets when you open the list. A series wish can show the first volume’s cover. Adding a matching volume to your shelf clears that wish. A wish for an entire series stays until you remove it. Wishes sync through the server and are excluded from counts, estimates and library exports.
- **Estimated value** starts with editable EUR replacement costs by format. Unknown bindings use the paperback rate. Adjust a price per series to override the defaults. USD can also use available print prices collected from VIZ and Yen Press listings. Each currency has its own rates. The estimate does not track exchange rates, resale prices or condition.
- **Release notifications** lists unowned books from the last 30 days through the next seven days. Read status stays on this browser. Enable optional device alerts over HTTPS for reminders seven days before release and on release day. On iPhone, add the app to your Home Screen and launch it there. The server checks every 30 minutes from 09:00 to 21:00 using the UTC offset at enrollment. Dates depend on saved catalog reports. Web Push sends encrypted alerts through the browser’s push service. Subscriptions and signing keys stay in PostgreSQL. Turn off alerts on each device before sharing it.
- **Collection achievements** tracks 40 badges across library size, series runs, special editions, languages and shelf care. Choose **Next up** to see your closest goals or **Unlocked** to browse earned badges. Progress reflects your current library. Consecutive runs start at volume 1 and stay within a single edition. The caught-up badges require a complete release report, at least two released volumes and no gaps.
- **Import / export** transfers book metadata and custom shelf labels, genres and ratings as CSV or JSON. Preview the changes, then confirm to add new books. Existing ISBNs and matching volumes are skipped. Imports accept up to 10,000 rows and 8 MiB. CSV needs `title` and `volume` headers. Other fields are `edition`, `language`, `kind`, `binding`, `isbn`, `label`, `genre` and `rating`. Use a blank volume for one-shots. JSON uses an array of objects with the same text fields. A full database backup also preserves uploaded photos, preferences, reading progress, personal reviews, loans, physical locations and account information.

## Reading suggestions and age ratings

Use **Suggest manga** for the whole library, or **More like this** inside a series. Each series contributes its genres once, with extra weight for the primary genre. The app ranks a built-in selection of English print editions and skips titles already on the shelf. For a mature series, **More like this** starts with a Mature filter unless you selected another age group. It distinguishes sexual humor and adult romance from action or horror. When a series has known themes but no matching titles, the app says so. **Review vol. 1** opens an editable form. Adding the book requires confirmation. Matching runs locally without AI. Cover images load from the publishers or Open Library.

Filter the shelf and release calendar by genre and age, group by primary genre or sort by age rating. **Organize** lets you set a genre or rating for an edition. Automatic labels use the linked English publisher or distributor reference, usually for volume 1. Ratings can vary by volume and region. Other titles are **Unrated** unless you set a custom rating. **Teen** includes 13+, **Older teen** includes Teen Plus, 16+ and 17+, and **Mature** includes 18+. **Hide mature & unrated** shows only titles with a known lower rating. These filters help browsing and do not restrict access to the library.

<p align="center">
  <img src="docs/screenshots/suggestions.png" width="49%" alt="Recommendations for One Piece with shared genres and wishlist buttons">
  <img src="docs/screenshots/wishlist.png" width="49%" alt="Wishlist with cover images and Amazon and Libristo searches for each edition">
</p>

## Covers and release checks

The server downloads jackets to PostgreSQL automatically, first using release listings or ISBNs. For photos without ISBNs it checks supported publisher or distributor pages and searches Open Library by title and language. Publisher lookups distinguish ranges, one-shots, Yen On novels and the English Solo Leveling comic edition. When a matching publisher cover becomes available, it replaces the cached Open Library image. Your uploaded covers take priority. Unspecified language uses an English artwork suggestion only. The cover status panel shows queued books, failures and the next retry. Expand it to retry immediately or add an ISBN. Automatic retries start after two minutes and then repeat every six hours. A missing publisher can be grouped with a single matching edition when the volume fits directly between two neighbors. This leaves saved publisher data unchanged. For missing or incorrect art, open a collection and use the photo button under a volume. The browser resizes the photo, and the server saves a JPEG in PostgreSQL. **Reset cover** deletes that photo. Custom cover uploads stay on your server.

The server automatically checks numbered series with a saved language, then refreshes successful reports daily. Partial reports retry after an hour and failed lookups after six hours. **Check releases** starts a background check or joins one already running for the same edition. You can close the series and reopen it to see progress. An incomplete check cannot erase previously verified published volumes. Sources include VIZ, Yen Press, Seven Seas (including Ghost Ship), Kodansha paperbacks and selected English series distributed by Penguin Random House, Norma Editorial and Ivrea Spain. Ivrea listings can confirm published volumes without individual release dates or ISBNs. Other editions can match Open Library by language, publisher, title and physical format. These requests send title and language to the catalog service. Use the exact title on the book and set its language. Limited catalogs, variant names, special editions and omnibus numbering may prevent a match. Long series may need another check to finish. The Dark Horse Deluxe lists for Berserk and Hellsing use individual publisher records and need a catalog update for any new releases.

For supported Seven Seas omnibus editions, enter the printed range, such as **1–2**. The release report counts each pair as one book and suggests the next pair, **3–4**.

The overview counts published volumes verified as of the last successful check. Tap a missing number to review the ISBN before adding it. Future listings stay separate. Possible gaps are unverified numbers below the highest owned volume, up to 2500. A partial catalog can also show unverified gaps below its latest confirmed release. These numbers stay separate from verified missing volumes and do not extend the range for **Add all previous**. The shelf filter includes these so you can investigate them. Reports are shared across devices. **Add all previous** previews the gaps below your highest owned number in this edition. Confirm only if you own them. It skips announced future volumes, fills known ISBNs and leaves unverified numbers without an ISBN.

## Release calendar and shopping

**Releasing soon** shows unowned books in your saved translations for the next 90 days. Tap **All dates** to see later announcements. When all known dates are farther away, the section shows **Upcoming releases**. Tap the heading to collapse it. Dates come from the latest catalog report, so changes may take a day to appear.

In **Account → Amazon marketplace**, choose your store and save it. The shared library defaults to Amazon Spain. Changing stores leaves the language and edition untouched. Check the listing’s language, binding and availability before ordering. The app does not place orders or check stock.

**Wishlist**, **Suggest manga** and **More like this** include shopping links. Open a series to choose a missing or upcoming volume in your saved language. You can also search from the release calendar.

- **Libristo** opens a Google search such as `Libristo Golden Kamuy vol 2` across regional storefronts. For editions in languages other than English, the search also includes the language.
- **Amazon** searches your selected marketplace by ISBN-13 when available. Otherwise it uses the title and any known volume, language, publisher and binding.

## AI settings

Barcode scanning, manual entry and catalog checks work without AI. For shelf photos and printed ISBN recognition, open **Scan settings**. Select a provider, type the model ID exactly as listed in your provider account, and supply a personal key if the server has none. Pick a model that supports **image input and structured JSON**.

Optional **AI-assisted release matching** is off by default. Set `AI_CATALOG_REPAIR=true` with a server key and a default provider to enable it. If regular catalog checks fail, the server may ask the configured model for an alternate title and imprint once per unresolved edition every seven days. This can incur API charges. The request includes the title, publisher, type, binding, language and printed volume number. The app checks suggestions against catalog records and shows a verified alias on the release report. Your saved details stay unchanged.

| Provider | `AI_PROVIDER` | Model setting | Key setting |
| --- | --- | --- | --- |
| [OpenAI Responses](https://platform.openai.com/docs/api-reference/responses) | `openai` | `OPENAI_MODEL` | `OPENAI_API_KEY` |
| [Google Gemini](https://ai.google.dev/gemini-api/docs/openai) | `gemini` | `GEMINI_MODEL` | `GEMINI_API_KEY` |
| [OpenRouter](https://openrouter.ai/docs/guides/features/structured-outputs) | `openrouter` | `OPENROUTER_MODEL` | `OPENROUTER_API_KEY` |

For example, to change the server default to OpenRouter, set the following in your private `.env`. Replace the placeholder with the full provider/model identifier. Leave the key blank for users to enter their own.

```dotenv
AI_PROVIDER=openrouter
OPENROUTER_MODEL=vendor/model-id
OPENROUTER_API_KEY=
```

Run `docker compose up -d --no-deps --force-recreate app` to apply the change. With `bun dev`, export the same variables in your shell or use a trusted owner-only `.local/settings` shell file and restart. For direct binary deployments, each provider also supports a `*_KEY_FILE` pointing to a dotenv file that defines that provider's key, such as `GEMINI_KEY_FILE` containing `GEMINI_API_KEY`.

OpenAI is the default, with `gpt-6.3-astra` and low reasoning effort. Override the ID if your account uses a different model. Gemini and OpenRouter require an explicit model ID. Overrides in the browser last for this tab until reload. Switching provider clears the previous override and key. Each provider has a separate server credential.

**Analyze photo** sends the selected image and optional key to the server. **Ask Shelf** shares the provider settings and sends your optional key with typed questions. Its shortcuts work without sending a key or calling a model. Provider fees and data policies apply. OpenAI requests set `store` to false. Never commit credentials.

To give Ask Shelf a separate model, set `ASK_SHELF_URL` to a full Chat Completions endpoint, such as `http://127.0.0.1:8080/v1/chat/completions`, and `ASK_SHELF_MODEL` to the model ID. Use `ASK_SHELF_API_KEY` if that endpoint requires one. The model must support required tool calls and streaming. This overrides the shared provider for chat only. Photo settings and browser keys stay separate. Use HTTPS for remote endpoints. In Docker, use an address reachable from the app container, where loopback refers to the container itself.

## Pair a phone with the local development server

On a trusted private network choose **Pair phone → Create pairing code** on the desktop and scan the QR code with the phone. The HTTPS server on the private IPv4 address and port 7481 opens only on request. The QR contains a one-use token valid for five minutes. Keep it private. The certificate is self-signed. Verify the address and SHA-256 fingerprint on the desktop before trusting it. If you cannot verify it, use a photo file on the desktop. Some mobile browsers restrict live video with self-signed certificates. No firewall rules are changed.

One paired phone can access the library and run billable scans and Ask Shelf questions for up to 12 hours. **Pair phone → Turn off**, creating a new code, or restarting the app revokes access. The phone needs a connection to the PC. This temporary browser pairing requires a live connection. For offline shopping use the [hosted library and Expo app](docs/mobile.md).

## Project layout

The root `main.go` embeds the Inertia view and selects the web server, password command or MCP server. Build from the repository root with `go build .`.

| Directory | Responsibility |
| --- | --- |
| `internal/library` | Book and release types, validation, edition grouping and shared PostgreSQL reads |
| `internal/catalog` | Publisher catalogs, ISBN lookups, title suggestions and cover matching |
| `internal/server` | HTTP routes, accounts, schema initialization, scanning and background workers |
| `internal/tools` | Shared read-only queries, filters and response fields |
| `internal/mcpserver` | Stdio transport and MCP tool registration |
| `internal/assistant` | Ask Shelf conversations, provider streaming and shopping plans |
| `src`, `packages/core`, `apps/mobile` | Web UI, shared TypeScript library logic and Expo app |

## Checks

```sh
go test ./...
go vet ./...
bun run build
# With the local server running and Playwright Chromium installed
bun run test
```

Set `CHROMIUM_PATH` to use an existing Chromium executable. Browser tests create randomly named temporary volume records and clean them up. They intercept paid API calls and use a real EAN-13 fixture for both file and simulated video decoding. The synthetic shelf in [tests/spines.svg](tests/spines.svg) is for manual testing. A live analysis should return One Piece 1, 2 and 4 and Naruto 3.

The [day illustration](public/shelf.png) and [night illustration](public/night.png) were generated with built-in imagegen using the [recorded prompts](docs/illustration.md).
