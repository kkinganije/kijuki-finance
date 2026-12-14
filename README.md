# Kijuki Finance

**Dhibiti Mapato na Matumizi.**

A lightweight Swahili-first finance tracker for personal and business use.

## Features

- Income and expense records with editable history and filters
- Live totals and spending totals by category
- Customer list and customer-linked income
- Reports, CSV export, and JSON backup/restore
- Tanzanian Shillings (Tsh), with dates formatted for East Africa

## Data and privacy

The app stores transactions in IndexedDB in the current browser. Records are not sent to the web server or synchronized between devices. Back up records from Settings before changing browsers or devices.

## Run locally

Serve this folder over HTTP, for example with `python -m http.server 8765`, then open `http://localhost:8765`.

## Deploy with Coolify

See [COOLIFY_DEPLOY.md](COOLIFY_DEPLOY.md). The supplied Dockerfile serves the static app with Nginx on port 80.
