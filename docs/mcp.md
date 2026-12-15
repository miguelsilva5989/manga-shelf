# Connect an assistant to Manga Shelf

Manga Shelf uses the [official Go MCP SDK](https://github.com/modelcontextprotocol/go-sdk). A local MCP client starts the `manga-shelf mcp` process and exchanges JSON over standard input and output. Each call reads the current library. There is no HTTP endpoint, additional listening port or Manga Shelf AI key to configure.

Only connect clients you trust with your book titles, editions, ISBNs, wishlist and saved release data. A client may send results to its own model provider. MCP uses the database connection directly, so anyone who can run the command with those credentials can read this library without a web login.

The built-in [Ask Shelf](../README.md#ask-shelf) panel uses the same queries directly in the web app. It works independently of this stdio setup.

## Local development

Run [Manga Shelf locally](../README.md#run-locally) once to build the binary and initialize the schema. PostgreSQL must stay running. The web app can be closed. If you stopped the development database, run `./run.sh db` before connecting.

Use the absolute path to the checkout's `run.sh` as the command and pass `mcp` as its only argument. For a client that accepts an `mcpServers` object, replace the example path below.

```json
{
  "mcpServers": {
    "manga-shelf": {
      "command": "/absolute/path/to/manga-shelf/run.sh",
      "args": ["mcp"]
    }
  }
}
```

The launcher uses `SHELF_DB` from the process environment, then the trusted local settings file, then the private development socket. To rebuild only the Go binary after an update, run `go build -o .local/manga-shelf .` and reconnect the client.

## Docker Compose

Rebuild and start the app using your usual [Compose setup](self-hosting.md). On the Docker host, use `docker` as the command with these arguments, replacing the project path.

```json
["compose", "--project-directory", "/absolute/path/to/manga-shelf", "exec", "-T", "app", "/app/manga-shelf", "mcp"]
```

Use the same Compose project name and files as the running service if you customized them. The `-T` flag keeps the protocol off a pseudo-terminal. The command uses the container's existing database configuration. Keep Docker access limited to trusted users.

## Direct binary

Run `/absolute/path/to/manga-shelf mcp` with `SHELF_DB` supplied through the process environment. Keep credentials out of arguments and version control. A dedicated PostgreSQL login with schema usage and SELECT on `volumes`, `collections` and `wishlist` is sufficient. The MCP process sets PostgreSQL transactions to read-only by default and skips migrations, background jobs, provider initialization and online lookups.

## Try it

Ask “Which English editions of this series do I own, and which published volumes am I missing?” or “Show my wishlist for this publisher.” Start with `get_series` to see which editions have catalog coverage.

| Tool | Result |
| --- | --- |
| `get_collection_stats` | Total books and editions, report coverage, conflicts, verified missing and upcoming counts |
| `search_books` | Owned copies by title or exact ISBN-13, with inferred editions marked |
| `get_series` | One row per edition, language and book type, including unverified gap counts |
| `get_missing_volumes` | Unowned volumes confirmed as released at the last catalog check |
| `get_upcoming_releases` | Unowned volumes scheduled after the saved check date |
| `get_release_report` | All saved listings for matching editions with status, source, check date and partial flag |
| `get_wishlist` | Saved series, volumes and standalone wishes by title or exact ISBN-13 |

All list tools accept optional `query` (title substring), `language`, `edition`, `kind`, `limit` (1–100, default 25) and `offset` (default 0). Pass the returned `nextOffset` as `offset` for the next page. For example, call `get_missing_volumes` with `{"query":"One Piece","language":"en","limit":10}`.

Reports reflect the saved `checked` date. Look for partial, unavailable or conflicting reports before concluding that a collection is complete. An ISBN conflict suppresses that edition's release results until you refresh it with **Check releases** in the app. Numeric gaps alone never count as verified missing volumes.

Tools cannot modify the shelf. Results exclude personal reviews, reading and loan records, physical locations, custom shelf labels, photos and credentials.
