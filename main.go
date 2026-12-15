package main

import (
	"context"
	"embed"
	"errors"
	"io/fs"
	"log"
	"os"

	"app/internal/mcpserver"
	"app/internal/server"
)

//go:embed resources/views
var pages embed.FS

func main() {
	if err := run(); err != nil {
		log.Fatal(err)
	}
}

func run() error {
	args := os.Args[1:]
	dsn := os.Getenv("SHELF_DB")
	if len(args) == 1 && args[0] == "mcp" {
		return mcpserver.Run(context.Background(), dsn)
	}
	if len(args) != 0 && (len(args) != 2 || args[0] != "set-password") {
		return errors.New("usage: manga-shelf [mcp | set-password USERNAME]")
	}
	db, err := server.OpenDatabase(dsn)
	if err != nil {
		return err
	}
	defer db.Close()
	if len(args) > 0 {
		return server.SetPassword(db, args[1], os.Stdin)
	}
	views, err := fs.Sub(pages, "resources/views")
	if err != nil {
		return err
	}
	return server.Run(db, views)
}
