# Kijuki Finance · Coolify

This app stores finance records in SQLite on the deployment server and synchronizes them across devices after login. It requires a persistent volume and an application password.

## Deploy in Coolify

Create an Application in the `kijuki finance` project and `production` environment using the public repository `https://github.com/kkinganije/kijuki-finance` on branch `main`.

- Build strategy: Dockerfile
- Base directory: `/`
- Dockerfile location: `/Dockerfile`
- Container port: `80`
- Domain: `https://finance.automationtz.com`

### Persistent storage

Before deploying this server-backed version, open the app's **Persistent Storage** page and add a **Volume Mount** with destination `/data` (for example, name it `finance-data`). The server writes both its SQLite database and session signing key under `/data`. Keep this volume when redeploying. If you delete the Coolify application, do not select the option to permanently delete its associated volumes unless you have an external backup and intend to erase the records.

### Login

In **Environment Variables**, set `APP_PASSWORD` to a strong password. `APP_USERNAME` is optional and defaults to `owner`. These variables are read at runtime; do not add them to the public repository. Leave Coolify's separate HTTP Basic Authentication set to None to avoid a second login prompt; the app login protects the data API.

### Cloudflare DNS and HTTPS

In the `automationtz.com` Cloudflare zone, the `finance` A record must point to the public IPv4 address of the server hosting this application. During the first certificate issuance, set the record to **DNS only** (gray cloud). Make sure TCP ports `80` and `443` are open to the server. Add `https://finance.automationtz.com` in the Coolify app's Domains; target container port `80` and leave Path empty. Redeploy after changes. Once the certificate is valid, Cloudflare proxy can be enabled for this record if desired; use Full (strict) SSL/TLS mode.

### Backups

The `/data` volume survives ordinary container redeployments and replacements, but not volume deletion, server loss, or disk failure. Configure scheduled Coolify storage backups and keep at least one copy outside the deployment server. JSON backups can also be downloaded from Settings.

## Existing local records

On first login, records already in this browser are merged into the server database. If records are on another origin or device, export the JSON backup from that old app, open this deployment, sign in, then restore the backup from Settings. After that, the server is the shared source for this account across devices.
