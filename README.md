# Tasks UI

A minimal, local-first task manager with a Todoist-inspired interface. No account, no backend, no calendar integration — just open the page and start planning.

[![Test and deploy](https://github.com/radmerales/tasks-ui/actions/workflows/deploy.yml/badge.svg)](https://github.com/radmerales/tasks-ui/actions/workflows/deploy.yml)
[![Live site](https://img.shields.io/badge/live-radmerales.github.io%2Ftasks--ui-c0392b)](https://radmerales.github.io/tasks-ui/)

![Tasks UI showing the Today view with tasks](docs/screenshot.png)

## Live app

**https://radmerales.github.io/tasks-ui/**

Your tasks are stored only in your browser (IndexedDB). Nothing is uploaded, and there is no account to create or leak.

## Features

- **Quick add with `t`** — add a task in seconds. Hashtags auto-format inline into removable tag pills as you type (for example `Email Sam about launch #work #urgent`), and are left out of the task title. Tags can be nested with `/`, such as `#work/client`. Typing `#` shows suggestions from your existing tags, ordered by usage. Typing `@` opens date suggestions — **Today**, **Tomorrow**, **This weekend**, **Next week**, and **Next month** — with the same suggestions popup. Cycle either list with `↑`/`↓`, `Tab`, or `Shift+Tab`; press `Enter` to select the highlighted tag or date without adding the task yet. In tag suggestions, `Space` commits the typed hashtag as a pill and adds a space; in date suggestions, `Space` accepts the highlighted date. Compact date tokens like `@today`, `@tomorrow`, and `@nextweek` are also recognized. With no suggestion open, `Enter` adds the task and keeps quick add open for consecutive entry, while `Ctrl/⌘+Enter` adds the task and switches quick add inline into subtask mode without opening a pop-up. `Backspace` at the start of the input removes the last pill or character. Clicking outside quick add dismisses and defocuses the panel.
- **Command panel with `/`** — search every action: add a task, jump to any view or tag, export or import backups, and view shortcuts. Full keyboard navigation with arrow keys, `Home`/`End`, `Enter`, and `Esc`.
- **Todoist-inspired views** — Inbox (open untagged tasks only), All tasks (every root task across tags and statuses), Today (with an Overdue section), All tasks grouped by due date (undated tasks at the bottom), Calendar month view, Completed, and tag filters. The Calendar shows each scheduled task as a title-only chip using its first tag's pastel background and text colors, with a tag-colored status circle that cycles To do → Doing (half-filled) → Done (checked and crossed out); drag chips between days to reschedule them, drag a chip's left or right edge to change its start and end dates, and use the month arrows or Today button to move through months. Click any empty day to immediately place a live draft task on the calendar and open a small prompt beside that date; the draft title and first-tag color update live as you type inline #tags, and Add task commits it (Cancel removes the draft). Drag across empty days to preview a multi-day draft range; releasing opens the prompt for that start/end range. Tasks can also carry an optional end date, which turns them into multi-day bars in the calendar and appears in the normal task-row date preview. In Task details, start and end dates are chosen from one date field: the first calendar click sets the start date, the second sets the end date, and the selected dates are connected with a highlighted range.
- **Three task states** — click a task's status circle to cycle **To do → Doing → Done → To do**; **Ctrl/⌘-click** cycles backward (**Done → Doing → To do → Done**). To do is an empty circle, Doing is a half-filled circle, and Done is a filled circle with a check. Doing tasks stay in Inbox, Today, All tasks, and tags and count as open. The task menu offers the same next step explicitly (**Start task**, **Complete task**, **Mark as to do**).
- **Task management** — create, edit, complete with undo, and delete with confirmation and undo. Task rows keep their properties inline on the title line: due date first, then the task title, then tags (plus a small description indicator when notes exist). Hovering a task or subtask row reveals its own quick delete button: clicking it deletes that task (and its nested subtasks) immediately, with an **Undo** toast. Clicking a task opens a centered **task details pop-up** (not a side panel) with title, description, due date, tags, and subtasks; the pop-up body scrolls while its header and footer stay in place. Subtasks can also have their own due date.
- **Recurring tasks** — set a repeat schedule (daily, weekdays, weekly, monthly, or a custom interval such as every 3 days, every 2 weeks, or every 6 months) from **Task details** or quick add using the loop icon. The repeat marker appears only on that task's row; completing a recurring task advances it to its next date and resets its subtasks, with **Undo** available from the toast.
- **Drag and drop** — a drag handle appears in the left gutter when hovering a task or subtask. Drag a task onto another task or subtask to nest it there (up to the 5-level limit), or drag between siblings to reorder or move back to the top level. Invalid drops such as cycles, completed targets, or exceeding the depth limit are blocked. Moving a root task under another task clears its root-only tags while keeping its due date; the toast offers **Undo** to restore the exact previous placement and fields. Subtask levels use Todoist-style indentation without vertical guide lines.
- **Subtasks are real task elements** — every subtask is stored as its own task with a `parentId`, its own title, description, three-state status circle, and its own nested subtasks (up to 5 levels below the root). Add a subtask from Task details or a root task's **Add subtask** menu action; it is saved immediately as its own task element. Open subtasks render as nested rows under their ancestors. Clicking a nested subtask opens its own **Subtask details** pop-up showing its parent context, where you can rename it, set a due date, add notes, add more subtasks, cycle child statuses, or delete it. Quick add has a dedicated inline subtask mode: `Ctrl/⌘+Enter` creates the main task and keeps the task addition area open with an **Adding subtasks to …** banner. Every `Enter` or `Ctrl/⌘+Enter` in that mode adds another direct subtask under the main task — never a child of the previous subtask — and **Done** returns to normal quick add. Subtasks can carry their own due dates but inherit their parent's tags and context. Completing a task (To do → Doing → Done) leaves descendants alone when entering Doing, checks off every descendant when entering Done, and resets the branch to To do when reopened; Undo restores the exact status of every task in the subtree.
- **Tags with `#`, including nested tags** — normalized case-insensitively, validated, clickable from any task, and summarized in the sidebar. Use `/` to nest tags, for example `#work/client` and `#work/client/urgent`. The sidebar builds a nested tag tree; expand or collapse any parent tag with its chevron. Selecting a parent tag shows tasks tagged with it or any nested child. There are no lists — tags are the only grouping feature.
- **Local backups** — export everything as version 3 JSON (tasks, nested task elements, and tags) and import it back with strict validation and a replacement preview. Older version 1 and 2 backups, including legacy list data and embedded subtasks, migrate automatically to tag-only data.
- **Local-first and responsive** — IndexedDB persistence, multi-tab sync via `BroadcastChannel`, a mobile drawer and quick-add controls, reduced-motion support, and WCAG A/AA automation checks.

## Keyboard shortcuts

| Key | Action |
| --- | --- |
| `t` | Open quick add for the current view |
| `/` | Open the command panel |
| `#` in quick add | Show tag suggestions for the hashtag being typed (supports nested `parent/child` paths) |
| `@` in quick add | Show date suggestions: Today, Tomorrow, This weekend, Next week, Next month |
| `↑` / `↓` | Cycle tag or date suggestions when open; otherwise move through command panel results |
| `Tab` / `Shift+Tab` | Cycle forward/backward through open tag or date suggestions without leaving the quick add input |
| `Enter` | Select the highlighted tag/date suggestion (without adding the task); otherwise add the task or subtask, confirm a popup's primary action (Save changes, Delete, Replace data), or run the highlighted command |
| `Shift+Enter` in a description | Insert a new line without saving the popup |
| `Ctrl/⌘+Enter` in quick add | Add the task and start adding subtasks inline in the task addition area without opening a pop-up |
| `Ctrl/⌘+Enter` while adding subtasks inline | Add another direct subtask under the main task instead of nesting under the previous subtask |
| `Space` | In tag suggestions, end suggestions and commit the typed hashtag as a pill plus a space; in date suggestions, accept the highlighted date |
| `Backspace` in an empty quick add input | Remove the last tag pill or committed character |
| `Home` / `End` | Jump to the first or last command result |
| `Esc` | Dismiss tag/date suggestions first; otherwise close quick add, the command panel, a menu, or a dialog |

Shortcuts are ignored while you are typing in a field or when another dialog is open. On touch devices, use the visible **+** and search buttons, swipe down at the top of a view to open quick add, and drag left/right to move between Inbox, All tasks, Today, Calendar, Completed, and Insights like a paged carousel. Pages slide with your finger and anchor onto the neighboring tab on release (respecting reduced-motion settings).

### Quick add context

Quick add pre-fills sensible defaults for the view you are in, and the due date or tag can be changed before adding (including with `@` and `#`):

| View | Default due date | Default tag |
| --- | --- | --- |
| Inbox | none | — |
| All tasks | none | — |
| Today | Today | — |
| Tag filter | none | active tag |
| Completed | none | — |

Opening quick add from Completed switches to Inbox first. Opening quick add from All tasks keeps the task visible in that view.

## Calendars and dates

Due dates are entirely local to Tasks UI. They can be set with the date picker, in Task details, or from quick add with `@`. The app does not connect to, send events to, or export into any external calendar service:

- No "Add to calendar" links or menu actions.
- No Google Calendar, Outlook Calendar, Apple Calendar, or other calendar integration.
- No `.ics` download, bulk calendar export, or calendar export command.

> Todoist is a trademark of Doist. Tasks UI is an independent project and is not affiliated with Doist.

## Your data

- Tasks (including every nested subtask as an individual task record) and tags live in an IndexedDB database named `tasks-ui` in the current browser profile.
- Multiple tabs stay in sync through a `BroadcastChannel` and the data stays available offline after the page has loaded.
- Clearing site data, using private browsing, or browser storage eviction removes tasks. **Export a JSON backup regularly** from **Data & shortcuts** or the command panel.
- Importing a backup replaces current data after showing how many tasks and subtasks will be replaced. Invalid JSON, wrong file shapes, oversized files (over 5 MB), duplicate IDs, and invalid fields are rejected without touching your data. Data version 3 stores tasks with nested `/` tags and no lists. Malformed imports are repaired safely (cycles broken, missing parents unlinked, over-deep branches promoted to roots, invalid tags dropped). Version 2 backups are converted by discarding legacy lists/list IDs; version 1 backups with embedded subtasks are expanded into individual task elements, older `completed` booleans map to To do / Done, and version 1 files from before subtasks still import as root tasks. Existing IndexedDB data from earlier versions is upgraded the same way on load.
- If IndexedDB is unavailable, the app keeps working in memory for the session and shows a warning banner so you can export a backup before leaving.

### Privacy and security

There is no backend, login, token, API key, analytics, external font, calendar integration, or third-party runtime request. All code and icons are bundled from this repository. A strict Content Security Policy (including `connect-src 'none'`) is injected into production HTML, and imported content is validated with strict schemas before it is rendered as plain text.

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
    backup.ts             v1/v2/v3 JSON export/import, legacy subtask/list migration
    dates.ts              local date-only helpers (no timezone drift)
    hierarchy.ts          nested task navigation, subtrees, and depth
    quick-add.ts          inline pills, tag/date suggestions, plain-text subtask input
    recurrence.ts         repeat schedules and next-occurrence date math
    selectors.ts          root-level views, counts, nested tag filters, sanitization
    task-status.ts        todo / doing / done transitions and labels
    tags.ts               #tag parsing, nested / normalization, summaries
    router.ts             hash routing for GitHub Pages
    sample-data.ts        test fixture tasks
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

The production build injects a CSP meta tag and serves from `/tasks-ui/`. Hash-based routing (`#/today`, `#/all`, `#/completed`, `#/tag/:name`) means no server rewrite rules are needed on GitHub Pages.

## License

[MIT](LICENSE)
