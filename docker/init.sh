#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
umask 077
set -C
db=$(openssl rand -hex 32)
app=$(openssl rand -base64 32)
sed -e "s/^DB_PASSWORD=$/DB_PASSWORD=$db/" -e "s|^APP_KEY=$|APP_KEY=base64:$app|" .env.example > .env
echo "Created .env. Keep it private and back it up with your database."
