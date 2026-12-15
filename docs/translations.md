# Translating Manga Shelf

The hosted library uses English as its fallback. Choose **Interface language** on the sign-in page or under **Account**. The choice is saved locally in the browser or embedded web view. It is independent of the language printed on each book, its release catalog and the Amazon marketplace.

Spanish is the first partial translation. The main shelf, help, inventory, location, and lending controls use the translation catalog. Some secondary workflows, server messages and the native Expo interface still use English. Publisher descriptions stay in the edition’s original language.

## Add a language

1. Copy the Spanish catalog in [packages/core/es.ts](../packages/core/es.ts) to a file named for the language code. Keep the English keys. Translate the values, preserving placeholders such as `{count}`. Start with a subset if needed.
2. Import it and register its language code, native display name and messages in [src/i18n.tsx](../src/i18n.tsx). The language picker reads that registry.
3. For new UI text use `t("Save location")` or `t("Apply to {books}", { books })`. For counts use `quantity(n, "{count} book", "{count} books")`. Keep stored enum values, titles, user labels and API fields unchanged.
4. Run `bun run build` and check sign-in, library controls and open dialogs at phone and desktop widths. The browser tests in [tests/help.spec.ts](../tests/help.spec.ts) cover persistence and the loan shortcut.
