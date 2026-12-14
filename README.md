# Was kochen wir? 🍽️

A self-hosted meal planner for households: collect your recipes, let the app pick
"what do we cook today?", plan meals in a shared calendar and keep shared shopping lists.
The interface is in German and English.

*Ein selbst gehosteter Menüplaner für Familien und WGs: Rezepte, Zufallsvorschläge,
gemeinsamer Kalender und Einkaufslisten. Oberfläche auf Deutsch und Englisch.*

## Features

- **Recipes** with ingredients, cooking time, effort, notes and the cookbook source (book
  and page). Amounts scale automatically for 4, 6, 8 or any number of people, and you can
  type exact amounts by hand.
- **Recipe photos**: up to four photos of the cookbook pages (zoomable, so the original is
  always one tap away) and one photo of the finished dish, which then shows behind the
  recipe on the plan screen, in the recipe list and in the calendar. A full-screen recipe
  view opens from the recipe list, the plan screen and the 📖 next to a planned meal,
  scaled to the number of people of that meal.
- **Random picks** filtered by time and effort, and by who is eating (everyone can mark
  dishes they don't like).
- **Calendar** per household for lunch and dinner, shopping trips and notes, with a
  searchable recipe picker and a printable PDF for one week, two weeks or a month.
- **Shopping lists**: one shared list per household, plus personal lists you can share.
  Add a recipe's ingredients with one tap, adjust single amounts with +/− before adding
  them, and tap 🏠 on what you already have at home. "Update shopping list" in the calendar
  adds every planned meal of a date range you pick (from today on, past meals are skipped), and each meal only once: pressing it
  again, or after the items were checked off and cleared, adds nothing twice, and it never
  changes items already on the list. Long-press an item to change its count, add a note
  ("the big pack") or take a front and back photo ("which deodorant exactly"). Photos are
  remembered per item name in the household and come back whenever the item is added again.
- **Sorted like your store**: tag items with a category (vegetables, fruit, meat,
  cheese & dairy, bread, drinks, or your own) and the list groups them in the order you walk through
  the store. Save a different order per store, filter by category, and pin items to
  the top. Each item name remembers its category, and you can set it right in the
  recipe, so ingredients arrive on the list already sorted.
- **Basics and barcode scanner**: each household keeps a list of things it buys
  regularly (milk, bread, coffee…). Add one to the open shopping list with a tap, or scan
  the product's barcode right in the list. The first scan of a new product saves it as a
  Basic (name filled in from [Open Food Facts](https://world.openfoodfacts.org/) when
  known); later scans just ask "how many?". Adding a Basic that's still on the list
  raises its count ("2× Milch"). Edit a Basic (✏️) to change it or add its front and back
  photo without putting it on a list first. The camera needs HTTPS (or `localhost`); you can always
  type the code instead. The server looks up unknown barcodes at Open Food Facts, so that
  needs internet access; everything else works without it.
- **Installable** on phones as an app (PWA), with your own colors.
- **Simple accounts**: no sign-up. An admin creates users and households.

## Install with Docker

You need [Docker](https://docs.docker.com/get-docker/) with Docker Compose.

```bash
git clone https://github.com/arirolf/menue-planer.git
cd menue-planer
docker compose up -d --build
docker compose logs menu-app
```

On the first start the logs show the login for the admin account:

```
First start: created admin "admin"
Password: Xy7…
```

Open the app, log in, and use the **Admin** tab to:

1. create users (each gets a generated password to pass on),
2. create a household and add its members (this also creates its shared shopping list),
3. create a calendar for the household.

All data is stored in `./data`: the SQLite database `menu.db` and the photos in `uploads/`.

### Opening the app

By default the app only listens on the machine itself, at `http://127.0.0.1:4100`.
This is meant for a reverse proxy in front of it. Choose one of these:

- **From your home network:** in `docker-compose.yml`, change the port line to
  `"4100:4100"`, run `docker compose up -d`, and open `http://<server-ip>:4100`.
- **From the internet (recommended way):** put a reverse proxy with HTTPS in front,
  for example [Caddy](https://caddyserver.com/), Nginx Proxy Manager or a Cloudflare
  Tunnel, and point it to `127.0.0.1:4100`. Proxies on the same machine or Docker
  network are trusted automatically, so login cookies are marked secure over HTTPS.

Don't open port 4100 directly to the internet without HTTPS: passwords would be sent
unencrypted.

## Configuration

Set these under `environment:` in `docker-compose.yml`:

| Variable | Default | What it does |
| --- | --- | --- |
| `ADMIN_USERNAME` | `admin` | Name of the admin created on the very first start |
| `ADMIN_PASSWORD` | random | Password for that admin (otherwise one is generated and printed in the logs) |
| `PORT` | `4100` | Port inside the container |
| `UPLOAD_DIR` | `/data/uploads` | Where photos are stored (`./uploads` outside Docker). Photos are resized on the phone before uploading |
| `RECIPE_CHECKS` | off | `1` flags recipes nobody has checked yet ⚠️ (set it in a `.env` file next to `docker-compose.yml`) |
| `TZ` | `Europe/Zurich` | Time zone the server uses for "today" (e.g. past meals aren't added to the shopping list). Set it in a `.env` file next to `docker-compose.yml` |
| `TRUST_PROXY` | private networks | Which reverse proxies to trust, in [Express format](https://expressjs.com/en/guide/behind-proxies.html) |

`ADMIN_USERNAME` and `ADMIN_PASSWORD` are only used while the database has no users yet.

## Everyday tasks

```bash
# Update to the latest version
git pull
docker compose up -d --build

# Backup: copy the database and the photos (best while the app is stopped)
docker compose stop
tar czf menu-backup-$(date +%F).tar.gz data/menu.db data/uploads
docker compose start

# Forgot the admin password? Set a new one:
docker compose exec -u node menu-app node create-user.js admin --reset

# Create a user from the command line
docker compose exec -u node menu-app node create-user.js <name> [--admin]
```

Admins can also reset passwords and delete users in the Admin tab.

## Development

Requires Node.js 24 or newer (the app uses the built-in `node:sqlite`).

```bash
npm install
PORT=4102 node server.js        # API on :4102, creates ./menu.db on first start

cd web
npm install
npm run dev                     # app on http://localhost:4101, proxies /api to :4102
```

`npm run build` in `web/` creates `web/dist`, which `server.js` serves directly.
`npm test` in the repo root runs the tests for amount scaling.
See [`CLAUDE.md`](CLAUDE.md) for how the code is organized.

## Status and AI notice

🚧 **Work in progress.** This app is far from finished: features are still missing, things may change or break, and the database layout can still change between versions.

🤖 **Built with AI.** This app was created with the help of AI (Claude by Anthropic).
