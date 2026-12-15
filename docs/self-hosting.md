# Self-host Manga Shelf

Manga Shelf serves one shared library with a single sign-in. These examples use Docker Compose v2, PostgreSQL 17 and a non-root app container. You can scan barcodes, add books manually, download covers and check releases without an AI account.

## Start with local HTTPS

Install Docker with the Compose plugin, Git and OpenSSL. Run these commands in Bash.

```bash
git clone https://github.com/miguelsilva5989/manga-shelf.git
cd manga-shelf
./docker/init.sh
docker compose -f compose.yaml -f compose.https.yaml up -d --build --wait
```

The initialization script creates a private `.env` with random database and application secrets. It refuses to overwrite an existing file. Keep this file when you upgrade. If you prefer to set the values yourself, copy [.env.example](../.env.example) to `.env` and follow the comments. Use a URL-safe database password. PostgreSQL uses it when creating a fresh volume.

Create your account before opening the site. Replace `reader` with your username. Choose at least 12 characters and at most 72 bytes. The password goes to the app through standard input.

```bash
read -rs -p 'Manga Shelf password: ' shelf_password
printf '\n'
printf '%s' "$shelf_password" | docker compose exec -T app /app/manga-shelf set-password reader
unset shelf_password
```

Open [https://localhost](https://localhost) on the Docker host. Caddy uses a private certificate authority. Export its **public root certificate** and trust it on your own devices before signing in. Check the SHA-256 fingerprint against the one printed on the server if you transfer the file to a phone.

```bash
docker compose -f compose.yaml -f compose.https.yaml cp proxy:/data/caddy/pki/authorities/local/root.crt ./shelf-root.crt
openssl x509 -in shelf-root.crt -noout -fingerprint -sha256
```

Keep the certificate volume private. A trusted root can sign certificates for other sites. For an existing trusted HTTPS setup, use the proxy example below.

## Open on a phone

The default configuration listens only on this computer. For private LAN access, point a local DNS name at the Docker host and put the following settings in `.env`. Replace both example values with the actual name and private address. Restrict port 443 to trusted networks.

```dotenv
SHELF_HOST=shelf.home.arpa
HTTPS_BIND=192.0.2.10
```

Apply changes with `docker compose -f compose.yaml -f compose.https.yaml up -d --wait`. Open the new HTTPS name from the phone after installing the public certificate. Use **Open on phone** on the desktop to display the address as a QR code. The browser needs trusted HTTPS and camera permission for live scanning.

## Use your own reverse proxy

Set `SHELF_HOST` to the bare hostname in `.env` and run the base [Compose file](../compose.yaml) alone. If switching from the example above, stop its proxy with `docker compose -f compose.yaml -f compose.https.yaml stop proxy` first.

```bash
docker compose up -d --build --wait
```

The app listens on the host's loopback interface on port 7480. Change `SHELF_PORT` if that port is occupied. Forward HTTPS requests to the app, preserve the original Host header and allow at least 6 MiB per photo and 120 seconds for analysis. For example, a Caddy instance running directly on the same host could use this block with a configured trusted certificate.

```caddyfile
shelf.example.org {
    reverse_proxy 127.0.0.1:7480
}
```

Use the same account setup command as above. The app requires secure cookies, so sign in through the HTTPS URL. If your proxy is another container, join it to the app network and forward to `app:7480`. Keep the database on its private network.

## Configure image recognition

Choose a provider and model in [AI settings](../README.md#ai-settings). For server defaults, edit the corresponding variables in `.env` and recreate the app with `docker compose up -d --no-deps --force-recreate app`. Leave unused keys empty. A key configured on the server can incur charges from anyone who signs into the shared account. [Ask Shelf](../README.md#ask-shelf) shares photo settings by default. To use a dedicated model, configure `ASK_SHELF_URL`, `ASK_SHELF_MODEL` and optionally `ASK_SHELF_API_KEY` before recreating the app. If you use your own reverse proxy, allow streaming responses on `/api/assistant` and a request timeout above 100 seconds.

## Manage and update

The commands below assume the bundled proxy. Omit `-f compose.https.yaml` for the base configuration.

```bash
docker compose -f compose.yaml -f compose.https.yaml ps
docker compose -f compose.yaml -f compose.https.yaml logs --tail 60 app
# Stop and start without removing data
docker compose -f compose.yaml -f compose.https.yaml stop
docker compose -f compose.yaml -f compose.https.yaml start
```

Back up before updating. Password hashes, cached covers, custom artwork and release data are in PostgreSQL. Save the private `.env` separately. Store backups outside the checkout.

```bash
umask 077
docker compose exec -T db pg_dump -U shelf -Fc shelf > "$HOME/manga-shelf-$(date +%Y%m%d-%H%M%S).dump"
git pull --ff-only
docker compose -f compose.yaml -f compose.https.yaml up -d --build --wait
```

To restore into a **fresh, empty deployment** before starting the app, copy the saved settings into place and run the following. Substitute the actual backup path. Starting the app before the restore creates tables that can conflict with the dump.

```bash
docker compose up -d --wait db
docker compose exec -T db pg_restore -U shelf -d shelf --no-owner --exit-on-error < "$HOME/your-backup.dump"
docker compose -f compose.yaml -f compose.https.yaml up -d --build --wait
```

Use **Account → Change password** when signed in. If you lose the password, repeat the initial password command on the host. This replaces the shared login and revokes existing sessions. Avoid `docker compose down -v` on a real library because it deletes the volumes.
