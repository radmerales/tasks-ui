# Tasks UI

A minimal, local-first task manager with a Todoist-inspired interface. No account, no backend, no Google sign-in — just open the page and start planning.

[![Test and deploy](https://github.com/radmerales/tasks-ui/actions/workflows/deploy.yml/badge.svg)](https://github.com/radmerales/tasks-ui/actions/workflows/deploy.yml)
[![Live site](https://img.shields.io/badge/live-radmerales.github.io%2Ftasks--ui-c0392b)](https://radmerales.github.io/tasks-ui/)

![Tasks UI showing the Today view with sample tasks](docs/screenshot.png)

## Live app

**https://radmerales.github.io/tasks-ui/**

Your tasks are stored only in your browser (IndexedDB). Nothing is uploaded, and there is no account to create or leak.

## Features

- **Quick add with `t`** — add a task in seconds. Hashtags auto-format inline into removable tag pills as you type (for example `Email Sam about launch #work #urgent`), and are left out of the task title. Typing `#` shows suggestions from your existing tags, ordered by usage. Cycle them with `↑`/`↓`, `Tab`, or `Shift+Tab`; press `Enter` to turn the highlighted suggestion into a pill without adding the task yet; press `Space` to end suggestions, commit the typed hashtag as a pill, and add a space. With no suggestion open, `Enter` adds the task and keeps quick add open for consecutive entry, while `Ctrl/⌘+Enter` adds the task and opens its pop-up with **Add a subtask** focused so you can start adding subtasks immediately. `Backspace` at the start of the input removes the last pill or character. Set a list and due date from the same row.
- **Command panel with `/`** — search every action: add a task, jump to any view/list/tag, export or import backups, and view shortcuts. Full keyboard navigation with arrow keys, `Home`/`End`, `Enter`, and `Esc`.
- **Todoist-inspired views** — Inbox, Today (with an Overdue section), Upcoming grouped by day, Completed, custom lists, and tag filters.
- **Three task states** — click a task's status circle to cycle **To do → Doing → Done → To do**. To do is an empty circle, Doing is a half-filled circle, and Done is a filled circle with a check. Doing tasks stay in Inbox, Today, Upcoming, lists, and tags and count as open. The task menu offers the same next step explicitly (**Start task**, **Complete task**, **Mark as to do**).
- **Task management** — create, edit, complete with undo, and delete with confirmation and undo. Clicking a task opens a centered **task details pop-up** (not a side panel) with title, description, due date, list, tags, subtasks, and an optional Add to Google Calendar link; the pop-up body scrolls while its header and footer stay in place.
- **Subtasks are real task elements** — every subtask is stored as its own task with a `parentId`, its own title, description, three-state status circle, and its own nested subtasks (up to 5 levels below the root). Add a subtask from Task details or a root task's **Add subtask** menu action; it is saved immediately as its own task element. Open subtasks render as nested rows under their ancestors, with progress counts that include every descendant. Clicking a nested subtask opens its own **Subtask details** pop-up showing its parent context, where you can rename it, add notes, add more subtasks, cycle child statuses, or delete it. In an **Add a subtask** input, `Enter` nests the new subtask under the task currently open, while `Ctrl/⌘+Enter` creates another subtask of the top-level main task instead: from inside a subtask pop-up it moves into that new sibling rather than creating a child of the current subtask. Subtasks inherit their parent's list, moving a root task moves its whole branch, and subtasks do not carry separate due dates or tags. Completing a task (To do → Doing → Done) leaves descendants alone when entering Doing, checks off every descendant when entering Done, and resets the branch to To do when reopened; Undo restores the exact status of every task in the subtree.
- **Lists** — create, rename, and delete lists. Deleting a list moves its tasks to Inbox instead of deleting them.
- **Tags with `#`** — normalized case-insensitively, validated, clickable from any task, and summarized in the sidebar.
- **Google Calendar link without an account** — add a dated root task to Google Calendar with a prefilled all-day event link. There is no calendar export or `.ics` functionality.
- **Local backups** — export everything as version 2 JSON (tasks, nested task elements, lists) and import it back with strict validation and a replacement preview. Older version 1 backups with embedded subtasks and legacy `completed` booleans migrate automatically.
- **Local-first and responsive** — IndexedDB persistence, multi-tab sync via `BroadcastChannel`, a mobile drawer and quick-add controls, reduced-motion support, and WCAG A/AA automation checks.

## Keyboard shortcuts

| Key | Action |
| --- | --- |
| `t` | Open quick add for the current view |
| `/` | Open the command panel |
| `#` in quick add | Show tag suggestions for the hashtag being typed |
| `↑` / `↓` | Cycle tag suggestions when open; otherwise move through command panel results |
| `Tab` / `Shift+Tab` | Cycle forward/backward through open tag suggestions without leaving the quick add input |
| `Enter` | Select the highlighted tag suggestion (without adding the task); otherwise add the task, add a subtask under the current task, or run the highlighted command |
| `Ctrl/⌘+Enter` in quick add | Add the task and open its pop-up with **Add a subtask** focused to start generating subtasks |
| `Ctrl/⌘+Enter` in Add a subtask | Add the typed subtask under the top-level main task; from inside a subtask pop-up, move into that new sibling subtask instead of nesting under the current subtask |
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

## Google Calendar link

Tasks UI deliberately has no OAuth, Google account connection, or calendar export. The only calendar feature is a one-way template link:

- **Add to Google Calendar** appears in Task details for a dated root task. It opens `calendar.google.com` with an all-day event prefilled from the task title, due date, description, and tags. Google asks you to save it; Tasks UI never talks to Google's API.
- **One-way only.** Editing or deleting an event in your calendar does not change the task, and changing a task does not update an event you already added.
- **No calendar export.** There is no `.ics` download, no bulk calendar export, and no calendar export entry in the data menu or command panel.
- **No API event editing.** Google Calendar's API requires per-user OAuth to write events. Any anonymous "edit calendar" link would expose calendar control, so it is not supported.

> Google Calendar is a trademark of Google LLC. Tasks UI is an independent project and is not affiliated with Google or Doist (Todoist).

## Your data

- Tasks (including every nested subtask as an individual task record), lists, and tags live in an IndexedDB database named `tasks-ui` in the current browser profile.
- Multiple tabs stay in sync through a `BroadcastChannel` and the data stays available offline after the page has loaded.
- Clearing site data, using private browsing, or browser storage eviction removes tasks. **Export a JSON backup regularly** from **Data & shortcuts** or the command panel.
- Importing a backup replaces current data after showing how many tasks, subtasks, and lists will be replaced. Invalid JSON, wrong file shapes, oversized files (over 5 MB), duplicate IDs, and invalid fields are rejected without touching your data. Data version 2 stores the hierarchy as flat task records with `parentId`; malformed imports are repaired safely (cycles broken, missing parents unlinked, over-deep branches promoted to roots, lists inherited). Version 1 backups with embedded subtasks are expanded into individual task elements, older `completed` booleans map to To do / Done, and version 1 files from before subtasks still import as root tasks. Existing IndexedDB data from earlier versions is upgraded the same way on load.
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
    backup.ts             v1/v2 JSON export/import, legacy subtask flattening
    calendar.ts           Google Calendar template link builder
    dates.ts              local date-only helpers (no timezone drift)
    hierarchy.ts          nested task navigation, subtrees, depth, and progress
    quick-add.ts          inline pill editor segments and tag suggestion ranking
    selectors.ts          root-level view selectors, counts, hierarchy sanitization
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
