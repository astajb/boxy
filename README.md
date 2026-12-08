# Boxy

**Scan a tote. See what's inside.**

Totes, bins, shelf bins, boxes, containers and assets, each with a QR label.

Boxy is a dead-simple, self-hosted inventory for storage totes and bins. Every tote gets a short code and a QR label. Scan the label with your phone and you land on that tote's page: a clean list of what's in it, with who added each item and when.

No accounts, no passwords, no categories, no custom fields. If you've bounced off heavier home inventory apps, this is the opposite.

![Boxy screenshots](docs/screenshots.png)

## Features

- **Short codes**: each tote gets a 4-character code like `RVT2`. Codes skip I, L, O and U so they're easy to read off a label. Each tote lives at `/t/RVT2`.
- **QR labels**: print one big label per letter page, or a sheet of 6. They print from any normal printer.
- **Storage types**: totes, bins, shelf bins, boxes and containers hold a list of items. Filter the Storage screen by type.
- **Assets**: laptops, radios, tools. Each asset gets brand, model and serial number fields, plus a timestamped notes log ("new battery", "lent to a neighbor").
- **Things inside things**: put an asset in a tote, or shelf bins in a container. Move something by scanning the label of where it's going. Locations follow the container, and every move is logged.
- **Add several at once**: make 24 shelf bins in one go, numbered 1 to 24, and go straight to printing their labels.
- **Locations**: group everything by where it lives (Basement, Garage, Attic).
- **Item log**: every item is stamped with the date, time and who added it.
- **Search**: find which tote the tree skirt is in.
- **Scan button**: scan labels with a tablet or laptop camera (rear camera preferred). Shows up in Boxy.exe, on `localhost`, or when Boxy is served over HTTPS. Phones can just use their camera app.
- **Name-only users**: tap your name and start adding. Scanning a label works for anyone, no name needed to look.
- **Backup & data**: download a full backup, restore one, or purge everything, all from the app. Boxy saves a safety copy before any restore or purge.
- **One container, one SQLite file**: easy to run and easy to back up.

## Install (Docker)

Create a `docker-compose.yml`:

```yaml
services:
  boxy:
    image: ghcr.io/astajb/boxy:latest
    container_name: boxy
    restart: unless-stopped
    ports:
      - "8892:3000"
    environment:
      - BASE_URL=http://192.168.1.50:8892   # the address your phone uses to reach Boxy
      - TZ=America/New_York                 # time zone for item timestamps
    volumes:
      - boxy-data:/data

volumes:
  boxy-data:
```

Then run:

```sh
docker compose up -d
```

Open `http://<your-server>:8892`, add your name, and make your first tote.

Using Portainer? Go to **Stacks → Add stack**, paste the compose file above into the web editor, and deploy.

### Settings

| Variable   | Default        | What it does |
|------------|----------------|--------------|
| `BASE_URL` | request host   | The address QR codes point to. **Set this**, or labels may point to the wrong place. Change it before printing labels. |
| `TZ`       | UTC            | Time zone used to show when items were added. |
| `PORT`     | `3000`         | Port inside the container. |
| `DATA_DIR` | `/data`        | Where the SQLite database lives. |

### Updating

```sh
docker compose pull && docker compose up -d
```

Your data lives in the `boxy-data` volume and is kept across updates.

### Backups

On the Totes screen, tap **Backup & data** to download a backup file, restore from one, or purge all data. Before any restore or purge, Boxy keeps a safety copy in `/data/backups` (the newest 10 are kept).

Everything lives in one file, `boxy.db`, inside the volume. You can also copy it out from the server:

```sh
docker cp boxy:/data/boxy.db ./boxy-backup.db
```

## Windows app

`Boxy.exe` works two ways. Download it from the [Boxy for Windows release](https://github.com/astajb/boxy/releases/tag/desktop-latest) and double-click it, then pick one:

- **Connect to my Boxy server**: opens a Boxy you already run (for example in Docker) in its own app window.
- **Run Boxy on this PC**: runs the whole Boxy server on that computer, no Docker needed. Data is saved in a `boxy-data` folder next to `Boxy.exe`. When Windows asks about network access, allow it so phones on your Wi-Fi can scan labels. Keep the Boxy console window open while you use it.

Run `Boxy.exe --setup` to switch. Windows SmartScreen will warn the first time because the app isn't code-signed: click **More info → Run anyway**.

## Android app

There's a small Android app with a **Scan label** button that jumps straight to a tote.

1. On your phone, download `boxy.apk` from the [Boxy for Android release](https://github.com/astajb/boxy/releases/tag/android-latest).
2. Open it and allow your browser to install unknown apps when Android asks.
3. Enter your Boxy address, the same one you use in the browser.

Long-press **Scan label** to change the server. Printing from the app goes through Android's print menu. Because the app isn't from the Play Store, Android shows a warning the first time you install it.

## A note on security

Boxy has no passwords by design. It's meant for your home network. If you expose it to the internet, put it behind something that handles sign-in, such as Cloudflare Access, Authelia, or a VPN like Tailscale or WireGuard.

## Running without Docker

Requires Node.js 20 or newer.

```sh
npm install
BASE_URL=http://localhost:3000 npm start
```

## Roadmap

- Label printer support (Zebra, Dymo) through CUPS
- Photos on items
- Move items between totes
- CSV export

## License

MIT
