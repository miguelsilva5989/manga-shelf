import { test, expect } from "bun:test";
import { serverOrigin, linkType, Transfer } from "../src/connection";

test("only keep a server's HTTPS origin, never a pairing token or password", () => {
  expect(serverOrigin(" shelf.example.org:8443/ ")).toBe(
    "https://shelf.example.org:8443",
  );
  expect(serverOrigin("https://Shelf.Example.org/")).toBe(
    "https://shelf.example.org",
  );
  for (const bad of [
    "http://shelf.example.org",
    "https://shelf.test/#key",
    "https://user:pass@shelf.test",
    "shelf.example.org/other",
    "shelf.example.org?token=private",
    "https://shelf.test\\@other.test",
    "file:///test",
    "",
  ])
    expect(serverOrigin(bad)).toBeNull();
});
test("only the chosen library page may use the bridge", () => {
  const origin = "https://shelf.example.org";
  expect(linkType(origin + "/", origin)).toBe("library");
  expect(linkType(origin + "/#notifications", origin)).toBe("library");
  expect(linkType(origin + ".evil.example/", origin)).toBe("external");
  expect(linkType("https://shop.example.org/book", origin)).toBe("external");
  for (const url of [
    "https://user@shelf.example.org",
    origin + "/api/books",
    "data:,html",
    "http://shelf.example.org",
    "file:///tmp/test",
    "javascript:alert(1)",
  ])
    expect(linkType(url, origin)).toBe("blocked");
});
test("only the complete current transfer is saved", () => {
  const transfer = new Transfer(3);
  const book = {
    title: "The Fable",
    volume: "1",
    edition: "Kodansha",
    isbn: "",
  };
  const page = { type: "page", list: "books", items: [book], request: 3 };
  transfer.receive({ ...page, request: 2 });
  transfer.receive(page);
  const finish = { type: "saved", request: 3, books: 1, wishlist: 1 };
  expect(() => transfer.receive(finish)).toThrow();
  transfer.receive({ ...page, list: "wishlist" });
  expect(transfer.receive(finish)).toMatchObject({
    books: [book],
    wishlist: [book],
  });
});
