# Kijuki Finance · Coolify

This is a static web app. It stores finance records in IndexedDB in each browser; it does not send transactions to a server or synchronize across devices.

## Coolify deployment

Use a private Git repository containing these files, then create an application in the existing Coolify project:

- Build strategy: Dockerfile
- Base directory: `/`
- Dockerfile location: `Dockerfile`
- Exposed port: `80`
- Domain: `https://finance.automationtz.com`
- Enable Coolify's HTTP Basic Authentication and set a password privately in Coolify for personal-use access.

Coolify will build the Nginx image from the Dockerfile and route the configured domain to port 80. In Cloudflare DNS, make sure an `A` record named `finance` points to the Contabo server's public IPv4 address. The Contabo server must accept inbound TCP ports `80` and `443` for proxy routing and HTTPS certificate issuance. Then deploy and check the site and its HTTPS certificate.

## Existing local records

IndexedDB data is scoped to the browser origin. Records made at localhost will not automatically appear at `finance.automationtz.com`. Export a JSON backup on the old origin, open the same app at the new domain, then restore the JSON backup there.
