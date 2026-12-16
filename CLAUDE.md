# CLAUDE.md

Guidance for working in this repository.

## Project

Bao is a calorie and macro tracker for a two-person household, built on [Warren](https://github.com/theepicflyer/warren), the household's shared framework: one container, one Node process, one SQLite file, one origin. `server/` is Bao itself (TypeScript): its tables, rules, API, the Claude agent's prompt and tools, and the tools for MCP clients. `web/` is the SvelteKit PWA the server serves. Warren provides the rest: sign-in, the agent loop, undo, the MCP server and its OAuth proxy, Web Push, the scheduler, snapshots.

Read Warren's CLAUDE.md before changing anything about how the agent runs, how sign-in or MCP works, or what is backed up; those rules live there and its tests enforce them.

## Commands

```bash
cd server && npm ci
npm run check                          # tsc
npm test                               # no network; a scripted Claude (test/helpers.ts)
npm run dev                            # the server on :8000 with a name picker instead of Pocket ID
npm run db:generate                    # after editing src/schema.ts
npm run evals -- --dry-run             # check and seed every eval case, free
npm run evals -- --model claude-haiku-5-5 --effort low --reps 2   # paid: real API calls
npm run evals:report                   # writes evals/results/summary.md
cd web && npm run check && npm run build        # the web app; the server serves web/build
cd web && npm run screenshot -- / /history      # screenshots with made-up data (see Screenshots)
```

Evals cost real money (Haiku is ~$0.001/case, Opus ~$0.03/case). Run a subset with `--cases` or `--tags` while iterating. Cases from real use, including every photo case, are in `server/evals/prodCases.ts` with photos in `evals/photos/` (see `evals/README.md`).

## Architecture

All paths are under `server/src/`.

- `app.ts`: `createBao` hands Warren's `createApp` everything Bao is. `main.ts` starts it.
- `schema.ts`: Bao's tables. Property names are the column names (snake_case), so a row is also its API shape. People, threads, turns, changes, files and push subscriptions are Warren's tables (`warren_*`); a person's Bao settings are in `profiles`.
- `foods.ts`: reference loading (stable ids across reloads), FTS5 search with source boosts (Ours > SG FoodID > USDA), alias matches (marked in the agent's search results as a known name for the query), hawker spelling variants, USDA de-duplication; portions (`resolvePortion`) and the editable household ("ours") foods. An alias belongs to one household food; saving it on another moves it. Text people type for household foods (name, brand, description, aliases, serving labels) is kept to one plain line of bounded length (`plainText`), because it reaches the other person's agent and MCP clients; the context also turns `<`/`>` in such text into `‹`/`›`, so it can't close `<context>`. Search ranks by the searcher's own log only (`search(..., userId)`): each person's log is private. The search index (`food_fts`) is kept by SQL triggers on `foods` (first migration), so undo and reference reloads need no index code.
- `log.ts`: entries store nutrient totals copied at log time, so editing a food never rewrites history, and an entry outlives its food (`ON DELETE SET NULL`). Domain functions take an optional `ChangeLog`; the agent's tools pass the turn's, so a whole turn can be undone. Hand edits and deletes through the API (`byHand`) of entries with `origin == "agent"` go to `entry_edits` for auditing the agent; undo never sees them. Separately, every insert, update and delete of the tables listed in `audit` in `app.ts` (household foods only, not reference ones) goes to Warren's `warren_audit` with the row before and after, who and how (web, agent, MCP, job, system); a new table goes on that list.
- `dates.ts`: days are `YYYY-MM-DD` strings in the household's timezone. Before 04:00 "today" is still the previous day (`logDay`).
- `agent/systemPrompt.ts` (frozen text), `agent/context.ts` (the per-turn context: today, yesterday and the log date, today's entries as well when the app is on another day, and after midnight which day "today" means; the household food list once per thread and again when it changes; on a thread's first turn, the person's last few exchanges from the past day in any thread), `agent/tools.ts` (the agent's 8 tools with compact text results, and 11 tools for MCP clients that return data: 5 reads, and writes to the person's log (`log_entries`, `update_entries`, `delete_entries`, which record edits of the agent's entries in `entry_edits` like hand edits), their targets and the household foods (`save_food` shares its merge rules with the agent's through `saveFood`); MCP writes have no undo), `agent/recall.ts` (what the agent can recall from earlier threads: an entry's photo, which is its `photo_id` or else the latest photo sent in its thread up to the turn that logged it, and the recent exchanges). Entry lines carry the entry's note and mark `(photo)`; `view_photos` shows those photos through Warren's `withImages`, and `get_entries` reads a day, a range or entries by name. `save_food` warns when a label's numbers don't add up (`labelProblems`). A thread's `scope` is the log date: the web app starts a thread when Bao's sheet opens and sends its id back until the sheet closes or the date changes. The sheet also shows the day's earlier turns from every thread, for display only. `describeChange` (each change a turn made, as a food row under the reply: name, portion fields, macros and kcal) goes to the web app with the turn and never to the model.
- `reminders.ts`: daily reminders. A job on Warren's scheduler checks once a minute; each person has one `reminder_time`; a day with breakfast, lunch and dinner logged gets no reminder, and `reminded_on` keeps it to one a day.
- `api.ts`: the web app's JSON API under `/api`. A `DomainError` is a 400 with its message.
- `importLegacy.ts`: one-off import of a database from the Python version (`makan.db`). `exportFlagged.ts`: bundles thumbs-down and failed turns, and turns whose entries were later changed by hand or by a later turn, for review.
- `server/evals/`: the eval cases, runner, grader and report.
- Burrow, the design system (the household's shared look), comes from Warren as `warren/burrow`: its tokens, text styles and `bh-*` classes (imported at the top of `routes/layout.css`), its art (`mascotSVG`, `trailSVG`, `HAB`...) and the app-neutral components (`Mascot`, `Trace`, `Habitat`, `Peek`, `World`, `Breadcrumbs`, `TunnelRow`, `Loader`). Bao keeps no copy: a Burrow update is a re-sync in Warren and a pin bump here. `web/src/lib/burrow/` holds Bao's own components over Burrow's classes (`Icon` with Bao's extra icons, `Field` with the nutrient symbols, `Fact` over Burrow's pebble, `Ring`, `EmptyState`, `TrailPath`). `web/README.md` has the rules for new screens. Every fact has a place (Burrow's "Where information goes"): an amount as a short fact on Burrow's Fact pebble (`bh-fact`), Tags for words alone, dated `bh-when`, card subtitles and footers, never facts joined with " · ". A day's calories and macros are one card (`MacrosCard`): calories big in the middle and protein, carbs and fat in a row under it, each a `Ring` in its own shape and colour (a ten-scallop flower, a rounded square, a rounded triangle, a drop), with the amount inside over "of" the target, the symbol and name under it, then a Fact for what's left or over. Past a target a second lap goes round in Burrow's `--macro-over` (grape).
- `web/` is phone first. From 640px (Tailwind `sm`, `columns` in `state.svelte.ts`: unfolded foldables and tablets) screens lay out in columns under the phone's docked nav and Bao's round message button; from 1024px (`lg`, `wide`) a side rail (`SideNav`) replaces the bottom nav and the message button moves into Today's left column. The composer exists only inside Bao's sheet. Half-folded in book posture (Viewport Segments API; the `book:` variant, `book` in `state.svelte.ts`) the columns split either side of the fold and fixed things keep to its left. Fixed elements place themselves with `--rail-w`, `--dock-h`, `--message-h` and `--fold-right` from `layout.css`; sheets size with `--sheet-h`. Charts are built on `BarChart.svelte`; History's sums and averages live in `lib/history.ts`. Energy, protein, carbs and fat are always marked with `NutrientIcon` (flame, drumstick, wheat, drop) right before their number, never letters or colour dots. Every food row is `FoodRow` (name; then portion, protein, carbs, fat and kcal in fixed columns via `MacroAmounts`), with no Tags or "est." badge; a meal's totals are a ruled Total row and its actions sit in `bh-card__tray`. Portions on screen come from the web's `portionText` ("2 pieces", grams only when weighed); the server's `describePortion` is what the model sees and stays as it is unless the evals are run. Burrow's `.bh-num` is the macro cell; Bao's tabular figures use `.tabular`.
- The web app's client, data and motion come from `warren/web` (Warren's shared web package, installed from git at the same commit as the server's Warren; `web/.npmrc` has `ignore-scripts=true` so npm doesn't build its server half, and `vite.config.ts` keeps it out of the dev server's pre-bundling). Import the API client (`get`, `post`, `ApiError`...), `loaded`, transitions, `haptic` and `Count` from `'warren/web'`; `lib/state.svelte.ts` holds Bao's `Session`, `Toasts` and the layout media queries. The root layout configures it once (`configureApi`, `configureData`) and sign-out calls `forgetData()`. Screens that fetch their own data use `loaded()`, so a screen opened before shows its last data at once and refreshes underneath; after a write, `changes.changed()` reloads whatever is on screen.
- Motion: everything in the web app animates, and nothing does under `prefers-reduced-motion: reduce`. Screens change like a native app's (`pageTransition` in `+layout.svelte`, with `TABS` from `lib/nav.ts`): the nav's screens cross-fade, a food slides in over Foods and back out, and the dock, rail and message button hold still (`data-wn-keep`); one day to another skips it and slides inside the day page. Entrances on first render are CSS in the motion section of `layout.css`; a screen gone back to gets `mk-returned` on `<main>` for its life, and its cards stand as they were. Things added, removed or swapped later use warren/web's transitions (`row` + `flip` for list rows; Svelte's own ignore reduced motion); numbers count with its `Count`. Sheets have a grab handle and pull down to close (`dragToDismiss`); the one toast (warren/burrow's `Toast`, in the root layout) takes the nav's place for 5 s (the nav slides away), and swipes off left, right or down; a screen below the nav's own swipes back from the left edge (`swipeBack`). Tappable things carry `wn-press`; saves, deletes, logs and undos call `haptic()`; first loads show `mk-skeleton wn-skeleton` shapes.
- Any page address that isn't a file, `/api`, `/auth`, `/oauth`, `/mcp` or `/.well-known` is served the web app's shell, so new client-side routes need no server change.

## Rules that keep the agent cheap and correct

Warren's runner enforces these and its tests assert them; Bao's part is not to break them.

- **The system prompt is frozen text.** Never interpolate dates, names or data into `SYSTEM_PROMPT`; per-turn context goes into the user message (`buildContext`). This keeps the cached prefix byte-identical across people and turns.
- **Tool definitions are part of that prefix.** A change to a tool's schema or description changes what the model sees and resets the cache for everyone; run the evals after one.
- **History is append-only.** Never edit a stored turn's messages.
- Check `cache_read` in a turn's stored usage after any change to the prompt, context or tools.

## Screenshots

Every PR that changes what the app shows has screenshots of that change in its description. Take them with the repo's own command:

- `cd web && npm run screenshot -- <path> ...` builds the web app, starts the server on a free port with a fresh database and dev login, signs in as Alex, logs two weeks of made-up meals, targets and a household food through the API (`seedAfterSignIn` in `web/scripts/screenshot.mjs`), and saves PNGs to `screenshots/` at the repo root (gitignored): one per path, size (`--size phone,desktop` or `WIDTHxHEIGHT`) and theme (`--theme dark` or `both`). `--click <selector>` clicks after the page loads (repeatable), e.g. to open a sheet; `--full` takes the whole page (fixed bars stay where they were on screen); `--prefix before` or `after` names a pair; `--serve` leaves the seeded app running for your own Playwright code. `--help` lists the rest. It needs `npm ci` in `server/` and `web/`; no Anthropic key, so Bao's agent doesn't answer.
- The browser: Claude Code cloud sessions have Chrome (`CHROME_PATH`), which the script uses. Elsewhere it finds an installed Chrome or Playwright's Chromium (`npx playwright install chromium`); where there is none, `npm install --no-save @sparticuz/chromium` in `web/` gives it one.
- Look at the screenshots after a UI change, before calling it done; they are how you check your own work.
- Pick what shows the change, not every screen: a before/after pair when something changed (run the command with `--prefix before` in a worktree of `origin/main`, after `npm ci` there), the new screen alone when it is new, phone size unless the change is about the columns or the wide layout, dark as well only when the change touches colour. When the change needs data the seed lacks, add made-up data to `seedAfterSignIn`.
- `cd web && npm run screenshot:publish -- <PR number> <png> ...` adds them to the `pr-visuals` branch (a folder per PR; never merge it or branch from it) and prints `<img>` tags for the description. Put a pair side by side in a two-column table headed Before and After.
- A PR with nothing to see (server only, agent, evals, MCP, docs) has no screenshots.

## Releases and deploy

Images go to `ghcr.io/theepicflyer/bao` (the name follows the GitHub repo). Two workflows plus a reusable build:

- `ci.yml`: the server's type check and tests and the web app's `npm run check` on every PR; also called by `release.yml`.
- `release.yml`: on every push to `main`, runs the tests, then `.github/scripts/plan-release.sh` looks at the PRs that push merged. If any carries a `version/*` label it bumps from the latest GitHub release, pushes `:X.Y.Z` + `:latest`, then creates the release **last** (so a release never points at a missing image). No label: it pushes `:nightly` only. `workflow_dispatch` builds a one-off `:<tag>` from any ref.
- `build-push.yml`: the one place the Docker build lives (amd64). The image's `org.opencontainers.image.revision` label is the commit it was built from.

Warren is pinned to a commit in `server/package.json` and, at the same commit, in `web/package.json` (for `warren/web` and `warren/burrow`). To take a Warren change, bump both pins, run the server's tests and the web app's check and build, and release Bao.

### Shipping a change

A release is how work reaches production: the production server polls for new releases, has each one security-reviewed by an agent, and deploys it. So:

- **One PR per piece of work.** If it is too big for one PR, stack PRs with `gh stack` (`gh extension install github/gh-stack`; `gh stack init`, `gh stack add`, `gh stack submit`) and merge the stack together.
- **Exactly one `version/*` label per release**, on the single PR or on the **top** PR of a stack. Leave the lower PRs of a stack unlabeled; one push merging the stack makes one release. If several PRs in one push are labeled, the highest level wins.
  - `version/patch`: fix or chore.
  - `version/minor`: new feature, backward-compatible.
  - `version/major`: breaking change.
  - no label: docs/CI-only or not worth a release (ships `:nightly`, which production ignores).
- **Manual steps go under `## Deploy actions` in the PR description**: a new or changed env var, a Pocket ID change, data to fix, anything the server can't do by just pulling the image and restarting (migrations run on start). The release job copies these sections into the release notes, and the deployer holds any release whose notes contain that heading until a human does the steps. Omit the heading entirely when there is nothing to do; don't write "None".
- Don't hand-create releases or tags; the workflow does it.

## Data

`data/reference/` is a committed snapshot (`scripts/fetch_sgfoodid.py`, `scripts/fetch_usda.py`: standalone Python, run with `uv run --no-project`, the only Python left). SG FoodID nutrients are per 100 g of the edible part and drinks treat 1 ml as 1 g. Its licence requires the attribution notice shown on the Settings page (text in `manifest.json`). `aliases.json` maps hawker shorthand to reference foods; a name that no longer exists logs a warning at load.

Keep README.md, this file and evals/README.md current when behaviour changes. The repo is public: no real names, emails or hostnames in commits; use `example.com` and made-up data. The one exception is the eval cases from real use (`server/evals/prodCases.ts`, `evals/photos/`): each was vetted by the household before it went in, so add new ones only after the same review.
