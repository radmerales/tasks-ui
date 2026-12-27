# Security & privacy

Tasks UI is a static, local-first web app. It has no backend, no login, no API keys, and no external calendar integration.

## Security model

- **Local data only.** Tasks, lists, and tags are stored in this browser's IndexedDB database (`tasks-ui`). Nothing is uploaded or synced.
- **No third-party runtime requests.** Scripts, styles, icons, and fonts are self-hosted. There is no analytics, telemetry, or external font loading.
- **No secrets.** The repository contains no credentials, and the deployed site has nothing to steal server-side.
- **No remote code or HTML injection.** Task content is rendered as plain text by React. Descriptions are not rendered as Markdown or HTML. There is no `eval`, `innerHTML`, or dynamic script loading.
- **Strict Content Security Policy.** Production builds add a CSP meta tag that restricts scripts to the same origin, blocks plugins, frames, and all network connections (`connect-src 'none'`). Inline styles are allowed only because Radix UI uses style attributes to position floating menus.
- **No external calendar integration.** Tasks UI does not open or send data to Google Calendar or any other calendar service. Due dates and the Calendar view stay inside the app.
- **Validated imports.** Backups are checked against strict schemas with size limits (5 MB) and field limits before they replace local data. Invalid files are rejected without changing existing tasks.
- **Minimal dependencies.** Runtime dependencies are limited to React, Radix UI primitives, `lucide-react`, `idb`, `zod`, and `clsx`. Dependabot keeps them updated, and CI runs type checks, unit tests, end-to-end tests, and automated accessibility checks.

## What leaves the browser

Nothing, unless you explicitly choose to export or open something:

- **Export backup** downloads a JSON file using your browser's normal download flow. Tasks UI has no calendar integration or calendar export.
- **Your GitHub Pages host** (and any CDN in front of it) can see standard web request metadata such as your IP address when loading the site, as with any website. It never sees your tasks.

## Important limitations

- **Clearing site data removes your tasks.** Browsers can evict local storage under storage pressure, and private browsing clears it when the window closes. Export a JSON backup regularly.
- **No calendar integration.** Tasks are not added or synced to any external calendar service, and there is no `.ics` or bulk calendar export. Due dates remain in Tasks UI and its built-in Calendar view.
- **No cross-device sync or collaboration.** Data stays in one browser profile on one device.
- **GitHub Pages header limits.** GitHub Pages does not let the project set arbitrary HTTP response headers. The CSP is injected with a `<meta>` tag; header-only controls such as `frame-ancestors` are not available. Because there are no credentials or user accounts, clickjacking exposure is limited to UI redress, not data theft.

## Reporting a vulnerability

Please use GitHub's private vulnerability reporting on this repository (**Security → Report a vulnerability**) instead of opening a public issue.
