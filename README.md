# Tasks UI

A minimal, local-first task manager with a Todoist-inspired interface. No account, no backend, no Google sign-in — just open the page and start planning.

[![Test and deploy](https://github.com/radmerales/tasks-ui/actions/workflows/deploy.yml/badge.svg)](https://github.com/radmerales/tasks-ui/actions/workflows/deploy.yml)
[![Live site](https://img.shields.io/badge/live-radmerales.github.io%2Ftasks--ui-c0392b)](https://radmerales.github.io/tasks-ui/)

![Tasks UI showing the Today view with sample tasks](docs/screenshot.png)

## Live app

**https://radmerales.github.io/tasks-ui/**

Your tasks are stored only in your browser (IndexedDB). Nothing is uploaded, and there is no account to create or leak.

## Features

- **Quick add with `t`** — add a task in seconds. Hashtags auto-format inline into removable tag pills as you type (for example `Email Sam about launch #work #urgent`), and are left out of the task title. Typing `#` shows suggestions from your existing tags, ordered by usage. Cycle them with `↑`/`↓`, `Tab`, or `Shift+Tab`; press `Enter` to turn the highlighted suggestion into a pill without adding the task yet; press `Space` to end suggestions, commit the typed hashtag as a pill, and add a space. With no suggestion open, `Enter` adds the task and keeps quick add open for consecutive entry. `Backspace` at the start of the input removes the last pill or character. Set a list and due date from the same row.
- **Command panel with `/`** — search every action: add a task, jump to any view/list/tag, export backups or calendars, and view shortcuts. Full keyboard navigation with arrow keys, `Home`/`End`, `Enter`, and `Esc`.
- **Todoist-inspired views** — Inbox, Today (with an Overdue section), Upcoming grouped by day, Completed, custom lists, and tag filters.
- **Three task states** — click a task's status circle to cycle **To do → Doing → Done → To do**. To do is an empty circle, Doing is a half-filled circle, and Done is a filled circle with a check. Doing tasks stay in Inbox, Today, Upcoming, lists, and tags, count as open, and appear in calendar exports. The task menu offers the same next step explicitly (**Start task**, **Complete task**, **Mark as to do**).
- **Task management** — create, edit, complete with undo, and delete with confirmation and undo. Clicking a task opens a centered **task details pop-up** (not a side panel) with title, description, due date, list, tags, subtasks, and calendar actions; the pop-up body scrolls while its header and footer stay in place.
- **Subtasks** — break a task into smaller steps from Task details or the task menu's **Add subtask** action. Open steps appear nested under their parent with a progress count, and can be checked off directly from the list or from Task details. Moving a parent to Doing leaves its steps alone; moving it to Done checks off its remaining steps. Undo restores the exact previous status and checklist, and reopening a Done parent resets it to To do with the steps unchecked. Done parents keep subtask checkboxes disabled until reopened.
- **Lists** — create, rename, and delete lists. Deleting a list moves its tasks to Inbox instead of deleting them.
- **Tags with `#`** — normalized case-insensitively, validated, clickable from any task, and summarized in the sidebar.
- **Calendar without an account** — add a dated task to Google Calendar with a prefilled all-day event link, download a single task as `.ics`, or export every open dated task as `.ics` for Google Calendar, Apple Calendar, or Outlook.
- **Local backups** — export everything as versioned JSON and import it back with strict validation and a replacement preview.
- **Local-first and responsive** — IndexedDB persistence, multi-tab sync via `BroadcastChannel`, a mobile drawer and quick-add controls, reduced-motion support, and WCAG A/AA automation checks.

## Keyboard shortcuts

| Key | Action |
| --- | --- |
| `t` | Open quick add for the current view |
| `/` | Open the command panel |
| `#` in quick add | Show tag suggestions for the hashtag being typed |
| `↑` / `↓` | Cycle tag suggestions when open; otherwise move through command panel results |
| `Tab` / `Shift+Tab` | Cycle forward/backward through open tag suggestions without leaving the quick add input |
| `Enter` | Select the highlighted tag suggestion (without adding the task); otherwise add the task or run the highlighted command |
| `Space` | End tag suggestions, format the typed hashtag as a pill, and add a space after it |
| `Backspace` in an empty quick add input | Remove the last tag pill or committed character |
| `Home` / `End` | Jump to the first or last command result |
| `Esc` | Dismiss tag suggestions first; otherwise close quick add, the command panel, a menu, or a dialog |

Shortcuts are ignored while you are typing in a field or when another dialog is open. On touch devices, use the visible **+** and search buttons.

### Quick add context

Quick add pre-fills sensible defaults for the view you are in, and every chip can be changed before adding:

| View | Default list | Default due date | Default tag |
| --- | --- | --- | --- |
| Inbox | Inbox | none | — |
| Custom list | that list | none | — |
| Today | Inbox | Today | — |
| Upcoming | Inbox | Tomorrow | — |
| Tag filter | Inbox | none | active tag |
| Completed | Opens Inbox first | none | — |

## Calendar integration

Tasks UI deliberately has no OAuth or Google account connection. That means:

- **Add to Google Calendar** opens `calendar.google.com` with an all-day event prefilled from the task title, due date, description, and tags. Google asks you to save it; Tasks UI never talks to Google's API.
- **Download .ics** in task details exports one task. **Export calendar (.ics)** in the data menu exports all open tasks that have a due date. The generated calendar follows RFC 5545 (escaped text, 75-octet line folding, stable task UIDs, exclusive all-day end dates).
- **One-way only.** Editing or deleting an event in your calendar does not change the task, and changing a task does not update an event you already added. Tasks without a due date and completed tasks are not included in the full export. Subtasks stay in Tasks UI and are not added as separate calendar events.
- **No API event editing.** Google Calendar's API requires per-user OAuth to write events. Any anonymous "edit calendar" link would expose calendar control, so it is not supported.

> Google Calendar is a trademark of Google LLC. Tasks UI is an independent project and is not affiliated with Google or Doist (Todoist).

## Your data

- Tasks (including their subtasks), lists, and tags live in an IndexedDB database named `tasks-ui` in the current browser profile.
- Multiple tabs stay in sync through a `BroadcastChannel` and the data stays available offline after the page has loaded.
- Clearing site data, using private browsing, or browser storage eviction removes tasks. **Export a JSON backup regularly** from **Data & shortcuts** or the command panel.
- Importing a backup replaces current data after showing how many tasks and lists will be replaced. Invalid JSON, wrong file shapes, oversized files (over 5 MB), duplicate IDs, and invalid fields are rejected without touching your data. Backups exported before subtasks existed still import with empty checklists, and backups from before the Doing state migrate legacy `completed` booleans to To do / Done automatically. Existing IndexedDB data is upgraded the same way on load.
- If IndexedDB is unavailable, the app keeps working in memory for the session and shows a warning banner so you can export a backup before leaving.

### Privacy and security

There is no backend, login, token, API key, analytics, external font, or third-party runtime request. All code and icons are bundled from this repository. A strict Content Security Policy (including `connect-src 'none'`) is injected into production HTML, external calendar links are generated from a fixed URL and opened with `noopener noreferrer`, and imported content is validated with strict schemas before it is rendered as plain text.

See [SECURITY.md](SECURITY.md) for the full security model and limitations (including GitHub Pages header limitations).

## Tech stack

- React 19, TypeScript, Vite, Tailwind CSS v4
- Radix UI primitives for accessible dialogs, menus, and popovers
- IndexedDB via `idb`
- Zod for import/storage validation
- Vitest + Testing Library for unit and store tests
- Playwright (with axe-core) for end-to-end, mobile, security, and accessibility tests
- GitHub Actions → GitHub Pages

### Project structure

```text
src/
  App.tsx                 app shell, shortcuts, dialogs, commands
  components/             sidebar, quick add, command panel, task views, detail pop-up
  lib/
    store.tsx             TaskProvider, mutations, IndexedDB persistence, tab sync
    storage.ts            IndexedDB + in-memory adapters
    backup.ts             versioned JSON export/import schemas
    calendar.ts           RFC 5545 .ics + Google Calendar template links
    dates.ts              local date-only helpers (no timezone drift)
    quick-add.ts          inline pill editor segments and tag suggestion ranking
    selectors.ts          view selectors, counts, sanitization
    subtasks.ts           checklist normalization and progress helpers
    task-status.ts        todo / doing / done transitions and labels
    tags.ts               #tag parsing, normalization, summaries
    router.ts             hash routing for GitHub Pages
    sample-data.ts        optional starter tasks
  test/setup.ts           Testing Library + jsdom setup
tests/e2e/app.spec.ts     Playwright flows, security checks, axe scans
.github/workflows/        CI + GitHub Pages deployment
```

## Local development

Requires Node.js 22.13 or newer (built and tested with Node 24) and npm.

```bash
npm install
npm run dev
```

Open **http://localhost:5173/tasks-ui/** (the app is served from the `/tasks-ui/` base path to match GitHub Pages).

| Script | Purpose |
| --- | --- |
| `npm run dev` | Start the Vite dev server with HMR |
| `npm run build` | Type-check and build the production bundle into `dist/` |
| `npm run preview` | Preview the production build at `http://localhost:4173/tasks-ui/` |
| `npm run typecheck` | Run TypeScript checks |
| `npm run test:run` | Run unit and store tests once |
| `npm run test:e2e` | Run Playwright end-to-end tests in installed Google Chrome (also preinstalled on GitHub-hosted runners) |

To use a different repository name, build with a matching base path:

```bash
BASE_PATH=/your-repo-name/ npm run build
```

## Deployment

Every push to `main` runs type checks, unit tests, end-to-end and accessibility tests, builds the app, and deploys `dist/` to GitHub Pages using the workflow in [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml). Pull requests run the same checks without deploying.

The production build injects a CSP meta tag and serves from `/tasks-ui/`. Hash-based routing (`#/today`, `#/list/:id`, `#/tag/:name`) means no server rewrite rules are needed on GitHub Pages.

## License

[MIT](LICENSE)
