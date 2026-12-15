# Manga Shelf on iPhone and Android

The Expo app uses one hosted Manga Shelf library. Connect over HTTPS when your phone can reach your server. Keep a read-only snapshot for shopping away from home.

## Try it with Expo Go

1. Update your [self-hosted server](self-hosting.md). Open its HTTPS address in your phone browser and check that the phone trusts the certificate. The app expects the library at the root of the hostname. It uses the hosted login. Temporary desktop pairing URLs expire and cannot be used here.
2. Install [Expo Go](https://expo.dev/go) for Expo SDK 58. Connect the phone and development computer to a trusted LAN. Allow local network access if prompted.
3. From the repository root, with Node.js and npm installed, run the following commands.

   ```sh
   npm ci --prefix apps/mobile
   npm --prefix apps/mobile start
   ```

   You can also use `bun run mobile` after installing the mobile dependencies. This starts the Expo development server on the LAN. Keep it running during testing. Use Ctrl+C to stop it. Do not expose its port to the internet.
4. Scan the **terminal QR** with the iPhone camera or Expo Go on Android. This loads the app from the development computer. If the LAN connection is blocked, check Wi-Fi client isolation and local firewall rules.
5. On the app's welcome screen enter your server address, such as `https://shelf.example.org`. Or choose **Scan server QR code** and scan **Open on phone** on the signed-in desktop library. This second code contains the server address. Check the hostname, tap **Connect to library**, then sign in using your existing account.

Expo Go is a development preview. A cold start can require the development computer even with a saved shelf. To test offline, open the app first, save the shelf, then switch to airplane mode. A standalone native build is needed for reliable offline launches away from the computer.

## Using the app

- **Library** opens the hosted interface in a WebView. Changes to books, tracking, shelf locations, recommendations and settings use the existing server. A native barcode scan opens the same review form. External store and publisher links open in the system browser. JSON and CSV exports use the system share sheet. Release alerts are visible in the inbox. Use the existing web push setup in your browser for device notifications.
- **Store mode** → **Save offline copy** fetches owned volumes, available cover thumbnails, verified release lists and wishes. Refresh it before shopping. Check its timestamp. Failed transfers leave the previous copy intact. Large collections can have some missing thumbnails. Check a barcode across all three lists, or search by title, edition and language. A catalog ISBN is a possible match when the owned copy lacks a confirmed barcode. Share the wishlist as plain text with the system share sheet.
- **Server** lets you reload, refresh or remove the offline copy, or disconnect to choose another server. The library stores one login per server. The app remembers the server origin using SecureStore. The live view uses a private browser session, so you may need to sign in again after closing the app. It does not copy session cookies, API keys, reviews or borrower details into the snapshot.
- The optional SQLite copy is readable by anyone who can open the app on the phone. Sign out in the app, remove the copy or disconnect to clear it. A remote password reset cannot wipe an offline phone.

## Project layout and checks

The Go service and Bun web client remain at the repository root and in `src/`. The standalone Expo project in `apps/mobile/` uses its own npm lockfile. Both clients import edition matching, grouping, release calculations and ISBN validation from `packages/core/books.ts`. Docker builds use the shared code without installing React Native.

```sh
cd apps/mobile
npm ci
npm run check
bun test tests
npx expo export --platform ios --platform android
```

The last command checks both JavaScript bundles. It does not produce signed app packages. Choose your own bundle identifiers in `app.json` before distributing a standalone build. Never add server credentials, private hostnames or AI keys to the mobile project.
