// Package mcpserver exposes a local, read-only view of an existing Manga Shelf library.
package mcpserver

import (
	"context"
	"errors"
	"strings"
	"time"

	"app/internal/library"
	"app/internal/tools"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/stdlib"
	"github.com/modelcontextprotocol/go-sdk/mcp"
)

// Run is independent of the web server. Never bootstrap a database, start
// workers or write diagnostics to the stdio transport.
func Run(ctx context.Context, dsn string) error {
	if strings.TrimSpace(dsn) == "" {
		return errors.New("set SHELF_DB to an existing Manga Shelf database")
	}
	cfg, err := pgx.ParseConfig(dsn)
	if err != nil {
		return errors.New("invalid SHELF_DB configuration")
	}
	cfg.RuntimeParams["default_transaction_read_only"] = "on"
	cfg.ConnectTimeout = 5 * time.Second
	db := stdlib.OpenDB(*cfg)
	defer db.Close()
	db.SetMaxOpenConns(2)
	check, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	if err := db.PingContext(check); err != nil {
		return errors.New("cannot connect to Manga Shelf. Check SHELF_DB and start PostgreSQL")
	}
	return newServer(library.Store{DB: db}).Run(ctx, &mcp.StdioTransport{})
}

func newServer(store tools.Reader) *mcp.Server {
	s := mcp.NewServer(&mcp.Implementation{Name: "manga-shelf", Version: "1.0.0"}, &mcp.ServerOptions{
		Instructions: "Read-only Manga Shelf library. Use get_series to check catalog coverage. Missing and upcoming volumes refer to saved reports as of their checked dates. An empty result does not prove a series is complete.",
	})
	add(s, "get_collection_stats", "Count owned books, editions, catalog coverage, and unowned releases across the library.", tools.Summary(store))
	add(s, "search_books", "Search owned copies by title or ISBN, newest first. An inferred edition is marked separately.", tools.BookList(store.Books))
	add(s, "get_wishlist", "Search saved wishes by title or ISBN. A blank volume with standalone=false is a whole-series wish.", tools.BookList(store.Wishlist))
	add(s, "get_series", "List owned series by edition with catalog coverage, release counts and unverified gap counts. Filter by title.", tools.SeriesList(store))
	add(s, "get_missing_volumes", "List unowned volumes confirmed released as of the saved catalog check. Excludes unverified gaps.", tools.ReleaseList(store, "missing"))
	add(s, "get_upcoming_releases", "List unowned volumes scheduled after the saved catalog check. Check dates before calling a listing upcoming today.", tools.ReleaseList(store, "upcoming"))
	add(s, "get_release_report", "List saved catalog entries with ownership, source, check date and partial status. Filter by title. No online refresh.", tools.ReleaseList(store, ""))
	return s
}

func add[In, Out any](s *mcp.Server, name, description string, run func(context.Context, In) (Out, error)) {
	tool := &mcp.Tool{Name: name, Description: description, Annotations: &mcp.ToolAnnotations{
		ReadOnlyHint: true, OpenWorldHint: new(false),
	}}
	mcp.AddTool(s, tool, func(ctx context.Context, _ *mcp.CallToolRequest, in In) (*mcp.CallToolResult, Out, error) {
		out, err := run(ctx, in)
		return nil, out, err
	})
}
