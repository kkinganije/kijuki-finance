# Kijuki Finance

**Track income and expenses.**

A lightweight English-language finance tracker for personal and business use.

## Features

- Income and expense records with editable history and filters
- Live totals and spending totals by category
- Customer list and customer-linked income
- Reports, CSV export, and JSON backup/restore
- Tanzanian shillings (TSh), with dates formatted for East Africa
- Password-protected access and server-side storage shared across devices

## Data and privacy

Transactions are stored in a SQLite database on the deployment server. The browser keeps a local cache and synchronizes changes with the server after login. A device's existing IndexedDB records are merged into the server database on the first login when those records are not already present. Use Settings to download or restore a JSON backup.

Set `APP_PASSWORD` in Coolify before deployment. The default username is `owner`; optionally set `APP_USERNAME`. Do not put credentials in Git or send them in chat. Coolify's Persistent Storage must mount a volume at `/data`; without that mount, the database can disappear when the container is replaced. A persistent volume is not a backup, so configure backups outside the deployment server too.

## Run locally

Install Node.js 22 or newer and the dependencies, then start the server with an `APP_PASSWORD` set. The server listens on port 8765 by default and stores the database under `./data`.

## Deploy with Coolify

See [COOLIFY_DEPLOY.md](COOLIFY_DEPLOY.md).
