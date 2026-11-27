# Dynamic QR

A free, self-hosted dynamic QR code generator. Print the QR once, then change its destination, **pause / play** it, and **track scans** whenever you like.

## How it works

The QR image encodes a short link on your server: `https://your-domain/r/<code>`.
When someone scans it, the server logs the scan and redirects (HTTP 302) to the current destination.
Because the printed QR never changes, you can edit everything behind it.

## Features

- Create unlimited QR codes (free, no accounts, no limits)
- **Play / Pause** – paused codes show a friendly "paused" page and are not counted
- **Scan tracking** – total scans, unique visitors, last 30 days chart, device breakdown (Android, iOS, Windows, Mac, Linux)
- Edit destination URL and name at any time
- Download QR as PNG
- Zero npm dependencies (Node 18+). Data is stored in a JSON file

Visitor IPs are never stored – only a salted hash is used to count unique visitors.

## Run locally

```bash
git clone <your-repo-url> dynamic-qr
cd dynamic-qr
npm start
# open http://localhost:3000
```

## Configuration (environment variables)

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3000` | Server port |
| `ADMIN_TOKEN` | *(empty)* | If set, the dashboard asks for this token. **Set this in production.** |
| `HASH_SALT` | `change-me` | Salt for visitor hashing. Set a random string. |
| `DB_FILE` | `data/db.json` | Where data is stored. Point to a persistent disk. |

## Deploy

QR codes only work while the server is online, and the URL inside them is permanent, so:

1. Use a stable domain (e.g. `qr.yourdomain.com`) before you print anything.
2. Host anywhere that runs Node: Render, Railway, Fly.io, a VPS, etc. Attach a **persistent disk/volume** and set `DB_FILE` to a path on it, otherwise scans are lost on redeploy.

## API

All `/api` routes need the header `x-admin-token` if `ADMIN_TOKEN` is set.

| Method | Route | Body | Description |
|---|---|---|---|
| GET | `/api/codes` | – | List codes with scan totals |
| POST | `/api/codes` | `{name, url}` | Create a code |
| PATCH | `/api/codes/:id` | `{name?, url?, active?}` | Edit, pause (`active:false`) or play (`active:true`) |
| GET | `/api/codes/:id/stats` | – | Daily counts, devices, recent scans |
| DELETE | `/api/codes/:id` | – | Delete |
| GET | `/r/:id` | – | Public scan endpoint (logs + redirect) |

## Roadmap ideas

- Country/city via GeoIP
- Scan limits and schedule (auto play/pause by date)
- Custom colors and logo in the QR
- SQLite / Postgres storage

## License

MIT
