# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

A household meal planner ("Was kochen wir?"): recipes, random "what do we cook" picks, a shared meal/shopping calendar, and shopping lists. Express 5 + SQLite backend in the repo root, Svelte 5 + Vite SPA in `web/`. The UI is German and English.

## Commands

There is no linter or root build script. `npm test` (repo root) runs `node --test shared/` (amount scaling, name normalizing).

```bash
# Backend (repo root) — uses built-in node:sqlite, no ORM
npm install
node server.js                      # serves API + web/dist on PORT (default 4100)
PORT=4102 node server.js            # port the Vite dev proxy expects

# Frontend (web/)
cd web && npm install
npm run dev                         # Vite on :4101, proxies /api -> localhost:4102
npm run build                       # outputs web/dist, which server.js serves statically

# Users (no sign-up; admins create users)
node create-user.js <username> [--admin] [--reset]   # prints a generated password

# Production
docker compose up -d --build        # port 4100 on 127.0.0.1, DB at ./data/menu.db
# docker-entrypoint.sh starts as root, fixes /data ownership, then runs as "node" (su-exec).
# Use `docker compose exec -u node ...` for create-user.js so DB files stay owned by node.
```

For local dev run the backend with `PORT=4102` and the Vite dev server together; the default port 4100 won't match the proxy.

## Database and migrations

- DB file comes from `DB_PATH` (default `./menu.db`; `/data/menu.db` in Docker). Both `menu.db` and `data/` are gitignored.
- Photo files live in `UPLOAD_DIR` (default `./uploads`, gitignored; `/data/uploads` in Docker so backups of `./data` include them).
- `schema.sql` is the original base schema (users, recipes, ingredients, …). `db.js` applies it automatically when the DB has no `users` table yet (fresh install), then runs the migrations. Don't edit it for schema changes; add a migration instead.
- On the first start with no users, `server.js` creates an admin (`ADMIN_USERNAME`, default `admin`; `ADMIN_PASSWORD` or a generated password printed to the log).
- Every later schema change lives in `db.js` as idempotent startup migrations: `CREATE TABLE IF NOT EXISTS`, or `PRAGMA table_info` checks before `ALTER TABLE`. Add new migrations there in the same style, appended at the end. The `shopping_lists` rebuild refuses to run if the table already has data — don't write destructive migrations.
- Use `transaction(fn)` from `db.js` for multi-statement writes. Queries use synchronous `db.prepare(...).get/all/run`.
- SQLite booleans are stored as `0/1`; routes convert `is_admin` to a real boolean before sending JSON.

## Backend architecture

- `server.js`: app setup, login route, then `app.use('/api', requireAuth)` — **every `/api` route registered after that line requires a session**. Also holds recipe, user-admin and household-admin routes inline.
- `lists.js` and `calendars.js` are Express routers mounted at `/api/lists`, `/api/calendars`, and `/api/admin/calendars` (`adminRouter`, guarded by `requireAdmin`).
- `auth.js`: scrypt password hashes, session tokens stored as SHA-256 hashes in `sessions`, cookie `menu_session` (90 days), `requireAuth` (sets `req.user`) and `requireAdmin` middleware. The cookie is `secure` when `req.secure` (HTTPS, or `X-Forwarded-Proto` from a trusted proxy; `trust proxy` defaults to private networks, override with `TRUST_PROXY`), so plain http on a LAN still works.
- The public `README.md` documents install and configuration; keep it in sync when changing env vars, Docker setup or features.
- Access model:
  - **Households** group users. Creating a household also creates its shared shopping list (`shopping_lists.household_id`, renamed together). A list has either `owner_id` (personal) or `household_id`, never both.
  - **Lists**: visible if you own it, are a `list_members` row, or are in its household. `loadList` middleware checks this; owner-only actions use `requireOwner`.
  - **Calendars**: one per household; only household members can access (`loadCalendar`). Each `(calendar, date, slot)` holds up to 2 meals (slot `lunch|dinner`, `meal_plans.position` 0/1, unique together; the server picks the first free position, a move keeps it if date and slot stay the same); shopping trips can link to a list.
  - Recipes are global (any logged-in user can edit/delete). Every recipe is written for 4 people (`BASE_SERVINGS`). `ingredients.amount_6` / `amount_8` hold hand-typed amounts for 6/8 people; NULL means calculate from `amount`. Planned meals store their own `servings`; list items copied from a recipe carry `planned_date` and `servings` for display. Always go through `amountFor()` in `shared/scale.js`, which prefers the hand-typed value and otherwise scales the free-text amount ("300 g", "1,5 dl", "2-3"). Per-user dislikes in `recipe_dislikes` filter `/api/recipes/random` via `?eaters=`. `recipes.notes` is free text (the cookbook source has its own `book`/`page` fields); `recipes.checked` (0/1, sent as boolean) marks recipes someone went through (UI only when `RECIPE_CHECKS=1`; `/api/auth/me` sends `recipe_checks`, the web app keeps it in `lib/features.svelte.js`), set via `PUT /api/recipes/:id/checked` or the recipe save (omitted on PUT = unchanged, same for `notes`). `POST /api/lists/:id/from-recipe/:recipeId` takes optional `skip` (ingredient indexes already at home).
  - **Categories and stores** (`shop.js`, mounted at `/api`) are global like recipes. `item_categories` with a `key` are the defaults (name NULL = translated via `cat.<key>`). The category is remembered per item name in `item_tags` (key = `nameKey()`, trimmed + lowercased), not stored on `list_items`; `GET /api/lists/:id` adds `category_id` to each item. `stores` have their own order in `store_category_order` (missing categories go last); `shopping_lists.store_id` is the store a list sorts by (NULL = default order). `list_items.pinned` puts an item above all groups. Recipe ingredients use the same `item_tags`: `getIngredients()` adds `category_id`, and a recipe save with `category_id` on an ingredient calls `setTag()` (omitted = leave the remembered one alone). `GET /api/shop` also returns `tags` so forms can show the category while typing.
  - **Basics** (`basics.js`, mounted at `/api`) belong to a household; only its members can see or change them (`basicForUser()`, 404 otherwise). `GET /api/households` lists the user's households. `barcode` is digits only, unique per household (409). Basic create/edit take an optional `category_id` that goes through `setTag()` (remembered per name, omitted = leave alone, null = forget); `GET` adds the remembered `category_id`. `POST /api/lists/:id/items/from-basic/:basicId` lives in `lists.js` (uses `loadList`): an unchecked item with the same `list_items.basic_id` gets its `quantity` raised (max 99) instead of a second line; `quantity > 1` shows as "2×". `GET /api/barcode/:code` looks the product up at Open Food Facts (4 s timeout, cached in memory) and always answers 200, with nulls on failure.
  - **List items**: `PATCH /api/lists/:id/items/:itemId` takes any of `checked`, `pinned`, `quantity` (1–99), `note` (≤300, empty = NULL). The web app opens `ItemSheet` on long press (`lib/longpress.js` action, also right-click; swallows the following click).
  - **Recipe adds are tracked** in `list_recipe_adds` (`recipeAdds.js`): one row per time a recipe's ingredients went onto a list, `meal_plan_id` = the planned meal it covers (NULL = direct add not linked yet). Rows stay after items are cleared. `from-recipe` answers `{ added: 0, already: true }` if the recipe was added to that list in the last 14 days (unless `force: true`) and claims one meal (`planned_date`, else the next one within 14 days). `POST /api/calendars/:id/to-list` (and the read-only `GET .../to-list/preview`) share `planListUpdate()`: meals before today are left out entirely (server date; `TZ` in docker-compose, default `Europe/Zurich`), a meal is skipped if tracked with the same recipe, otherwise it claims an unlinked direct add of that recipe (created ≥ meal date − 14 days) or gets its ingredients added. Optional `meal_ids` limits which new meals get added (unpicked ones stay new; `ListUpdateSheet` pre-selects later days, not today). It never changes existing `list_items`. `list_recipe_adds.servings` remembers how many people an add was for (NULL for old rows); the preview sets `servings_changed` when an already added meal now has a different number, and the sheet only mentions it.
  - **Photos** (`uploads.js`): the phone resizes before uploading (`lib/photos.js`: 2000 px full + 480 px thumbnail, EXIF orientation applied) and sends one `application/octet-stream` body `[4-byte big-endian thumb length][thumb JPEG][full JPEG]`; `readPhotoPair()` checks the JPEG magic bytes of both. Files get random UUID names, are **never** served by `express.static` but by routes that check access, with `Cache-Control: private, immutable` (photo tables use `AUTOINCREMENT` so an id/URL never shows a different image). Delete the files (`removeFiles()`) whenever rows go away (replace, delete, recipe/household delete); `sweepOrphans()` on start removes unreferenced files. Web: `PhotoSlot` (add/replace/delete one photo), `PhotoViewer` (full screen, tap to zoom, swipe).
  - **Item photos** (`itemPhotos.js`, table `item_photos`): front/back per `(household, item_key)`, `item_key` = `normalizeItemName()` from `shared/names.js` (trim, collapse spaces, lowercase; not the same as `nameKey()` for categories). `GET /api/households/:id/item-photos` returns all of a household as a map by key; the list view loads it for `basicsHousehold` and matches items by name. `PUT|DELETE /api/households/:id/item-photos/:side?name=`, image at `/api/item-photos/:id/full|thumb` (household members only). Shown via `ItemPhotos.svelte` in `ItemSheet` and in the edit form of `BasicsSheet`; rows only get a small 📷. Renaming a Basic moves its photos to the new name (`moveItemPhotos()`), unless another Basic still has the old one.
  - **Recipe photos** (`recipePhotos.js`, table `recipe_photos`): `kind` `page` (max 4, ordered by `position`, 409 when full) or `dish` (one, a new one replaces it). `POST /api/recipes/:id/photos?kind=`, `DELETE /api/recipe-photos/:id`, `POST /api/recipe-photos/:id/move` `{ direction: -1|1 }` (all answer with the recipe's `{ dish, pages }`), image at `/api/recipe-photos/:id/full|thumb` (any logged-in user). `GET /api/recipes/:id` and `/random` include `photos`; `GET /api/recipes` and calendar entries include `dish_thumb`. Cards with a dish photo use `class:photo-bg` + `use:lazyPhoto={url}` (`app.css`, `lib/lazyPhoto.js`), which overrides `--text`/`--muted`/`--tag` to white tones.
  - `recipes.book` (≤100) / `recipes.page` (text, ≤30) hold the cookbook source; omitted on PUT = unchanged.
- **Recipe view** (`RecipeView.svelte`): full-screen page rendered by `App.svelte` when `recipeView.current` is set; open it with `openRecipe({ id, servings?, meal?, calendarId?, onchange? })` from `lib/recipeView.svelte.js`. Pushes a history entry so the back gesture closes it. From a calendar meal it can save a changed number of people via `PUT /api/calendars/:id/meals/:mealId/servings`. Entry points: 📖 next to calendar meals, recipe list rows (✏️ edits), "Rezept ansehen" in `RecipeSheet`.
- The scanner (`web/src/lib/scanner.js`, dynamic `import()` from `ScannerSheet.svelte`) uses the native `BarcodeDetector` or the `barcode-detector` ponyfill; the zxing `.wasm` is bundled by Vite (`?url`), not loaded from the CDN. In the list view, personal lists pick the household for Basics via `localStorage` key `basicsHousehold`.
- Conventions: errors are `{ error: '...' }` JSON; inaccessible resources return 404 (not 403) so their existence isn't revealed. Static routes like `/api/recipes/random` must be registered before `/:id` routes.

## Shared code

`shared/` (`scale.js`, `names.js`, tests in `*.test.js`) holds plain JS used by both the server and the web app (`import ... from '../../../shared/scale.js'` in `web/src/lib`). It must not import anything from either side. `vite.config.js` allows `..` for the dev server, and the Dockerfile copies `shared/` into both build stages; keep those in sync if you add files elsewhere.

## Frontend architecture

- No router: `web/src/App.svelte` checks `/api/auth/me`, then switches between tab components in `web/src/lib/` via a `page` state variable. Admin tab shows only for `is_admin` users.
- Svelte 5 runes (`$state`, `$derived`, `$props`), plain `fetch('/api/...')` calls in each component — no shared API client or store.
- **All UI text goes through `t('key', { params })`** from `lib/i18n.svelte.js`. Texts live in `lib/messages.js`, German and English side by side per key; never hardcode UI strings in components. `t()` reads reactive state, so call it in markup or `$derived` (not in a plain top-level `const`) or the text won't switch with the language. Values can be arrays (weekdays, months, difficulty labels).
- The language comes from `users.language` (changed via `PATCH /api/auth/me` from the settings page) and is mirrored to `localStorage` so the login screen uses the last one. Server error messages are English and not translated.
- **Colors**: use the CSS variables from `app.css` (`--accent`, `--on-accent` for text on accent backgrounds, `--tag`, `--bg`), never hardcoded colors. Users pick main/secondary/frame colors in settings (`users.color_main` / `color_secondary` / `color_frame`, hex or NULL); `lib/theme.js` overrides those variables on `<html>`, sets `<meta name="theme-color">` (frame, NULL = follows main) and caches them in `localStorage` so startup doesn't flash the default.
- `lib/dates.js` exposes `weekdays()`, `months()`, `slotLabel()`, `dayMonth()` as functions for the same reason; use `locale()` from i18n for `toLocale*` calls.
- `lib/constants.js` holds the time labels for recipe `time_range` (1–6); difficulty is 1–3 knives or 4 = "Sonntagsessen" (all-day, special occasions; `SPECIAL` in constants.js, render with `effortLabel()`). The planner's "Egal" filter (and `/api/recipes/random` without `max_difficulty`) includes level 4. Both ranges must match the DB CHECK constraints (changing one needs a table rebuild, see the Sonntagsessen migration in db.js).
- `lib/pdf.js` builds the week PDF export with jsPDF; `lib/dates.js` has date helpers.
- `public/index.html` in the repo root is an old standalone page and is not served; the app is `web/dist`.
