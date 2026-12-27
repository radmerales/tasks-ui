import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

async function openFresh(page: import('@playwright/test').Page) {
  await page.goto('./');
  await expect(page.getByRole('heading', { level: 1, name: 'Inbox' })).toBeVisible();
}

async function loadSamples(page: import('@playwright/test').Page) {
  await page.getByRole('button', { name: 'Load sample tasks' }).click();
  await expect(page.getByTestId('task-row').first()).toBeVisible();
}

async function openDataMenu(page: import('@playwright/test').Page) {
  await page.getByTestId('data-menu-button').click();
}

test.describe('Tasks UI', () => {
  test('quick add with t strips #tags, keeps them as chips, and persists after reload', async ({
    page,
  }) => {
    await openFresh(page);
    await page.keyboard.press('t');

    const input = page.getByLabel('Task title');
    await expect(input).toBeFocused();
    await input.fill('Email Sam about launch #Work #urgent #work');

    const quickAdd = page.getByTestId('quick-add');
    await expect(quickAdd.getByRole('button', { name: 'Remove tag #work' })).toBeVisible();
    await expect(quickAdd.getByRole('button', { name: 'Remove tag #urgent' })).toBeVisible();

    await page.keyboard.press('Enter');
    const rows = page.getByTestId('task-row');
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText('Email Sam about launch');
    const titleButton = rows.first().getByRole('button', {
      name: 'Email Sam about launch',
      exact: true,
    });
    await expect(titleButton).toBeVisible();
    await expect(titleButton).toHaveText('Email Sam about launch');
    await expect(rows.first().getByText('#work', { exact: true })).toBeVisible();
    await expect(rows.first().getByText('#urgent', { exact: true })).toBeVisible();

    // Quick add stays open for consecutive entry and ignores t// while typing.
    await expect(input).toBeFocused();
    await expect(input).toHaveValue('');
    await input.fill('Buy milk');
    await page.keyboard.press('/');
    await expect(input).toHaveValue('Buy milk/');
    await input.fill('Buy milk');
    await page.keyboard.press('Enter');
    await expect(rows).toHaveCount(2);
    await expect(page.getByTestId('sidebar')).toContainText('2');

    await page.keyboard.press('Escape');
    await expect(quickAdd).toHaveCount(0);

    // The empty tag is shown in the sidebar and filters across lists.
    await expect(page.getByTestId('nav-tag-work')).toBeVisible();
    await expect(page.getByTestId('nav-tag-urgent')).toBeVisible();

    await page.reload();
    await expect(page.getByTestId('task-row')).toHaveCount(2);
    await expect(
      page.getByRole('button', { name: 'Email Sam about launch', exact: true }),
    ).toBeVisible();

    await page.getByTestId('nav-tag-work').click();
    await expect(page.getByRole('heading', { level: 1, name: '#work' })).toBeVisible();
    await expect(page.getByTestId('task-row')).toHaveCount(1);
    await expect(page.getByTestId('task-row')).toContainText('Email Sam about launch');
    await expect(page).toHaveURL(/#\/tag\/work$/);
  });

  test('quick add validates empty titles and supports removing extracted tags', async ({ page }) => {
    await openFresh(page);
    await page.keyboard.press('t');
    const input = page.getByLabel('Task title');

    await page.keyboard.press('Enter');
    await expect(page.getByRole('alert')).toHaveText('Add a title for your task.');
    await expect(page.getByTestId('task-row')).toHaveCount(0);

    await input.fill('Draft proposal #Client');
    await page.getByRole('button', { name: 'Remove tag #client' }).click();
    await expect(input).toHaveValue('Draft proposal');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('task-row')).toHaveCount(1);
    await expect(page.getByTestId('nav-tag-client')).toHaveCount(0);
  });

  test('/ opens the command panel with keyboard navigation and runs commands', async ({ page }) => {
    await openFresh(page);
    await page.keyboard.press('/');

    const palette = page.getByRole('dialog', { name: 'Command panel' });
    await expect(palette).toBeVisible();
    const commandInput = page.getByTestId('command-input');
    await expect(commandInput).toBeFocused();

    await commandInput.fill('today');
    await expect(page.getByRole('option', { name: /Today/ })).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Enter');
    await expect(palette).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();

    await page.keyboard.press('/');
    await page.getByTestId('command-input').fill('shortcuts');
    await page.keyboard.press('Enter');
    const shortcuts = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
    await expect(shortcuts).toBeVisible();
    await expect(shortcuts).toContainText('Open quick add');
    await page.keyboard.press('Escape');
    await expect(shortcuts).toHaveCount(0);

    await page.keyboard.press('/');
    const input = page.getByTestId('command-input');
    await input.fill('zzzz');
    await expect(palette).toContainText('No matching commands');
    await input.fill('');
    const options = page.getByRole('option');
    expect(await options.count()).toBeGreaterThan(4);
    await page.keyboard.press('ArrowDown');
    await expect(options.nth(1)).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('ArrowUp');
    await expect(options.nth(0)).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Escape');
    await expect(palette).toHaveCount(0);

    await page.getByTestId('sidebar-commands').click();
    await expect(palette).toBeVisible();
    await page.keyboard.press('Escape');
  });

  test('sample tasks, Today, Upcoming, completion with undo, and Completed view', async ({ page }) => {
    await openFresh(page);
    await loadSamples(page);
    await expect(page.getByTestId('task-row')).toHaveCount(3);

    await page.getByTestId('nav-today').click();
    await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
    await expect(page.getByTestId('task-row')).toHaveCount(3);
    await expect(page.getByTestId('view-subtitle')).toHaveText('3 tasks');

    // Complete a task from Today -> disappears, sidebar count updates, undo restores it.
    const reviewRow = page.getByTestId('task-row').filter({ hasText: 'Review project brief' });
    await reviewRow.getByTestId('task-checkbox').click();
    await expect(reviewRow).toHaveCount(0);
    await expect(page.getByTestId('task-row')).toHaveCount(2);
    await expect(page.getByTestId('nav-today')).toContainText('2');
    await expect(page.getByRole('status').filter({ hasText: 'Task completed' })).toBeVisible();
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByTestId('task-row')).toHaveCount(3);
    await expect(page.getByTestId('task-row').filter({ hasText: 'Review project brief' })).toBeVisible();

    // Add a new task directly in Today; it gets the Today due date and active context.
    await page.keyboard.press('t');
    await page.getByLabel('Task title').fill('Pay rent #Finance');
    await expect(page.getByTestId('quick-add').getByRole('button', { name: 'Remove tag #finance' })).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('task-row')).toHaveCount(4);
    const rentRow = page.getByTestId('task-row').filter({ hasText: 'Pay rent' });
    await expect(rentRow).toContainText('Today');
    await expect(rentRow).toContainText('#finance');
    await page.keyboard.press('Escape');

    // Filter by the new tag; only the matching open task is shown.
    await page.getByTestId('nav-tag-finance').click();
    await expect(page.getByTestId('task-row')).toHaveCount(1);
    await expect(page.getByTestId('task-row')).toContainText('Pay rent');
    await page.keyboard.press('t');
    await page.getByLabel('Task title').fill('Check budget');
    await expect(page.getByTestId('quick-add').getByRole('button', { name: 'Remove tag #finance' })).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('task-row')).toHaveCount(2);
    await page.keyboard.press('Escape');

    await page.getByTestId('nav-upcoming').click();
    await expect(page.getByRole('heading', { level: 1, name: 'Upcoming' })).toBeVisible();
    await expect(page.getByTestId('task-row')).toHaveCount(3);
    await expect(page.getByRole('heading', { name: /Tomorrow ·/ })).toBeVisible();
    await expect(page.getByRole('heading', { name: /Thursday, Dec 31/ })).toBeVisible();
    await expect(page.getByText('Buy groceries')).toBeVisible();
    await expect(page.getByText('Prepare sprint demo')).toBeVisible();

    // Complete two tasks and inspect Completed; unchecking restores a task.
    await page.getByTestId('nav-today').click();
    await page
      .getByTestId('task-row')
      .filter({ hasText: 'Review project brief' })
      .getByTestId('task-checkbox')
      .click();
    await page.getByTestId('task-row').filter({ hasText: 'Pay rent' }).getByTestId('task-checkbox').click();
    await page.getByTestId('nav-completed').click();
    await expect(page.getByRole('heading', { level: 1, name: 'Completed' })).toBeVisible();
    await expect(page.getByTestId('task-row')).toHaveCount(3);
    await expect(page.getByTestId('task-row').filter({ hasText: 'Update portfolio site' })).toBeVisible();

    const portfolioRow = page.getByTestId('task-row').filter({ hasText: 'Update portfolio site' });
    await portfolioRow.getByTestId('task-checkbox').click();
    await expect(page.getByTestId('task-row')).toHaveCount(2);
    await expect(page.getByTestId('nav-completed')).toContainText('2');
  });

  test('task details edit fields, validate tags, and generate calendar exports', async ({ page }) => {
    await openFresh(page);
    await loadSamples(page);

    await page.getByRole('button', { name: 'Buy groceries', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Task details' });
    await expect(dialog).toBeVisible();

    const titleInput = dialog.getByLabel('Title');
    await expect(titleInput).toHaveValue('Buy groceries');
    await titleInput.fill('Buy weekly groceries');
    await dialog.getByLabel('Description').fill('Milk, eggs, spinach, and coffee.');
    await dialog.getByLabel('Due date').fill('2027-06-15');

    // Invalid tag errors block saving without closing the sheet.
    await dialog.getByLabel('Tags').fill('work');
    await dialog.getByRole('button', { name: 'Save changes' }).click();
    await expect(dialog.getByRole('alert')).toContainText('Tags must start with #');
    await expect(dialog).toBeVisible();

    await dialog.getByLabel('Tags').fill('#Errands #home #errands');
    await expect(dialog.getByLabel('Tag preview').getByText('#errands')).toBeVisible();
    await expect(dialog.getByLabel('Tag preview').getByText('#home')).toBeVisible();

    const calendarLink = dialog.getByTestId('google-calendar-link');
    const href = await calendarLink.getAttribute('href');
    expect(href).toBeTruthy();
    const url = new URL(href as string);
    expect(url.origin).toBe('https://calendar.google.com');
    expect(url.searchParams.get('dates')).toBe('20270615/20270616');
    expect(url.searchParams.get('text')).toBe('Buy weekly groceries');
    expect(url.searchParams.get('details')).toContain('Milk, eggs, spinach, and coffee.');
    expect(url.searchParams.get('details')).toContain('#errands #home');
    await expect(calendarLink).toHaveAttribute('target', '_blank');
    expect(await calendarLink.getAttribute('rel')).toContain('noopener');
    expect(await calendarLink.getAttribute('rel')).toContain('noreferrer');

    // Single-task .ics download.
    const icsDownloadPromise = page.waitForEvent('download');
    await dialog.getByRole('button', { name: 'Download .ics' }).click();
    const icsDownload = await icsDownloadPromise;
    expect(icsDownload.suggestedFilename()).toBe('task-buy-weekly-groceries.ics');
    const icsPath = await icsDownload.path();
    const icsText = await readFile(icsPath, 'utf8');
    expect(icsText).toContain('BEGIN:VCALENDAR');
    expect(icsText).toContain('DTSTART;VALUE=DATE:20270615');
    expect(icsText).toContain('DTEND;VALUE=DATE:20270616');
    expect(icsText).toContain('SUMMARY:Buy weekly groceries');

    await dialog.getByRole('button', { name: 'Save changes' }).click();
    await expect(dialog).toHaveCount(0);
    const row = page.getByTestId('task-row').filter({ hasText: 'Buy weekly groceries' });
    await expect(row).toBeVisible();
    await expect(row).toContainText('#errands');
    await expect(row).toContainText('#home');
    await expect(row).toContainText('Jun 15, 2027');
  });

  test('lists can be created, renamed, and deleted with tasks moved to Inbox', async ({ page }) => {
    await openFresh(page);
    await page.getByTestId('add-list-button').click();
    let dialog = page.getByRole('dialog', { name: 'Add list' });
    await dialog.getByLabel('List name').fill('Side project');
    await dialog.getByRole('button', { name: 'Add list' }).click();
    await expect(dialog).toHaveCount(0);

    const listNav = page.locator('[data-testid^="nav-list-"]').filter({ hasText: 'Side project' });
    await expect(listNav).toBeVisible();

    // Duplicate list names are rejected in the dialog.
    await page.getByTestId('add-list-button').click();
    dialog = page.getByRole('dialog', { name: 'Add list' });
    await dialog.getByLabel('List name').fill('side project');
    await dialog.getByRole('button', { name: 'Add list' }).click();
    await expect(dialog.getByRole('alert')).toContainText('already exists');
    await page.keyboard.press('Escape');

    await listNav.click();
    await expect(page.getByRole('heading', { level: 1, name: 'Side project' })).toBeVisible();
    await page.keyboard.press('t');
    await page.getByLabel('Task title').fill('Draft roadmap #planning');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('task-row')).toHaveCount(1);
    await page.keyboard.press('Escape');

    const actions = page.getByRole('button', { name: 'Actions for list "Side project"' });
    await actions.click();
    await page.getByRole('menuitem', { name: 'Rename list' }).click();
    dialog = page.getByRole('dialog', { name: 'Rename list' });
    await dialog.getByLabel('List name').fill('Launch');
    await dialog.getByRole('button', { name: 'Save name' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Launch' })).toBeVisible();

    await page.getByRole('button', { name: 'Actions for list "Launch"' }).click();
    await page.getByRole('menuitem', { name: 'Delete list' }).click();
    const confirm = page.getByRole('dialog', { name: 'Delete list “Launch”?' });
    await expect(confirm).toContainText('1 task in this list will be moved to Inbox');
    await confirm.getByRole('button', { name: 'Delete list' }).click();
    await expect(confirm).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 1, name: 'Inbox' })).toBeVisible();
    await expect(page.getByTestId('task-row').filter({ hasText: 'Draft roadmap' })).toBeVisible();
  });

  test('task deletion asks for confirmation and supports undo', async ({ page }) => {
    await openFresh(page);
    await page.keyboard.press('t');
    await page.getByLabel('Task title').fill('Temporary task');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: 'Temporary task', exact: true }).click();
    const sheet = page.getByRole('dialog', { name: 'Task details' });
    await sheet.getByRole('button', { name: 'Delete' }).click();
    const confirm = page.getByRole('dialog', { name: 'Delete task?' });
    await expect(confirm).toContainText('Temporary task');
    await confirm.getByRole('button', { name: 'Delete task' }).click();
    await expect(page.getByTestId('task-row')).toHaveCount(0);

    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByTestId('task-row')).toHaveCount(1);
    await expect(
      page.getByRole('button', { name: 'Temporary task', exact: true }),
    ).toBeVisible();

    // Row overflow menu -> complete and delete.
    await page.getByRole('button', { name: 'More actions for "Temporary task"' }).click();
    await page.getByRole('menuitem', { name: 'Delete task' }).click();
    await page.getByRole('dialog', { name: 'Delete task?' }).getByRole('button', { name: 'Delete task' }).click();
    await expect(page.getByTestId('task-row')).toHaveCount(0);
    await expect(page.getByText('Temporary task')).toHaveCount(0);
  });

  test('backup export, import validation, replacement, and calendar export', async ({ page }) => {
    await openFresh(page);
    await loadSamples(page);

    // Export backup (.json).
    await openDataMenu(page);
    const backupDownloadPromise = page.waitForEvent('download');
    await page.getByRole('menuitem', { name: 'Export backup (.json)' }).click();
    const backupDownload = await backupDownloadPromise;
    expect(backupDownload.suggestedFilename()).toMatch(/^tasks-backup-\d{4}-\d{2}-\d{2}\.json$/);
    const backupPath = await backupDownload.path();
    const backup = JSON.parse(await readFile(backupPath, 'utf8'));
    expect(backup.app).toBe('tasks-ui');
    expect(backup.version).toBe(1);
    expect(backup.data.tasks.length).toBe(9);
    expect(backup.data.lists.map((list: { name: string }) => list.name)).toEqual([
      'Inbox',
      'Work',
      'Personal',
    ]);

    // Export calendar (.ics) for all open dated tasks.
    await openDataMenu(page);
    const calendarDownloadPromise = page.waitForEvent('download');
    await page.getByRole('menuitem', { name: 'Export calendar (.ics)' }).click();
    const calendarDownload = await calendarDownloadPromise;
    expect(calendarDownload.suggestedFilename()).toMatch(/^tasks-\d{4}-\d{2}-\d{2}\.ics$/);
    const calendarText = await readFile(await calendarDownload.path(), 'utf8');
    expect((calendarText.match(/BEGIN:VEVENT/g) ?? []).length).toBe(6);
    expect(calendarText).toContain('\r\n');

    // Invalid import shows a friendly error and keeps data intact.
    const invalidFile = page.waitForEvent('filechooser');
    await openDataMenu(page);
    await page.getByRole('menuitem', { name: 'Import backup' }).click();
    await (await invalidFile).setFiles({
      name: 'broken.json',
      mimeType: 'application/json',
      buffer: Buffer.from('{not valid'),
    });
    await expect(page.getByRole('status').filter({ hasText: 'That file is not valid JSON.' })).toBeVisible();
    await expect(page.getByTestId('task-row')).toHaveCount(3);

    // Valid import: edit the exported backup and confirm replacement.
    backup.data.tasks = backup.data.tasks.map(
      (task: { id: string; title: string }) =>
        task.id === 'sample-review-brief' ? { ...task, title: 'Imported review brief' } : task,
    );
    backup.data.tasks.push({
      id: 'imported-extra',
      title: 'Fresh from backup',
      description: '',
      tags: ['imported'],
      dueDate: null,
      listId: 'inbox',
      completed: false,
      completedAt: null,
      createdAt: '2026-12-27T10:00:00.000Z',
      updatedAt: '2026-12-27T10:00:00.000Z',
      order: 100,
    });

    const validFile = page.waitForEvent('filechooser');
    await openDataMenu(page);
    await page.getByRole('menuitem', { name: 'Import backup' }).click();
    await (await validFile).setFiles({
      name: 'backup.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(backup)),
    });

    const confirm = page.getByRole('dialog', { name: 'Replace your current data?' });
    await expect(confirm).toContainText('9 tasks');
    await expect(confirm).toContainText('10 tasks');
    await confirm.getByRole('button', { name: 'Replace data' }).click();
    await expect(confirm).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 1, name: 'Inbox' })).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Fresh from backup', exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Imported review brief', exact: true }),
    ).toBeVisible();
    await expect(page.getByTestId('nav-tag-imported')).toBeVisible();

    // The imported data survives a reload (written to IndexedDB).
    await page.reload();
    await expect(
      page.getByRole('button', { name: 'Fresh from backup', exact: true }),
    ).toBeVisible();
  });

  test('data menu: shortcut help and empty-calendar guard', async ({ page }) => {
    await openFresh(page);
    await openDataMenu(page);
    await page.getByRole('menuitem', { name: 'Export calendar (.ics)' }).click();
    await expect(
      page.getByRole('status').filter({ hasText: 'Add a due date to a task before exporting a calendar.' }),
    ).toBeVisible();

    await openDataMenu(page);
    await page.getByRole('menuitem', { name: 'Keyboard shortcuts' }).click();
    await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible();
    await page.keyboard.press('Escape');
  });

  test('quick add date picker, list selector, and redirect from Completed', async ({ page }) => {
    await openFresh(page);
    await loadSamples(page);

    // Pressing t on Completed jumps to Inbox and opens quick add.
    await page.getByTestId('nav-completed').click();
    await expect(page.getByRole('heading', { level: 1, name: 'Completed' })).toBeVisible();
    await page.keyboard.press('t');
    await expect(page.getByRole('heading', { level: 1, name: 'Inbox' })).toBeVisible();
    const input = page.getByLabel('Task title');
    await expect(input).toBeFocused();

    // Due date popover quick option.
    await page.getByRole('button', { name: 'Set a due date' }).click();
    const datePopover = page.locator('[data-radix-popper-content-wrapper]');
    await expect(datePopover).toBeVisible();
    await datePopover.getByRole('button', { name: 'Tomorrow' }).click();
    await expect(page.getByRole('button', { name: /Due Tomorrow/ })).toBeVisible();

    // List selector: choose the Work list; the task is filed there.
    await page.getByRole('button', { name: 'List: Inbox' }).click();
    await page.getByRole('menuitem', { name: 'Work' }).click();
    await expect(page.getByRole('button', { name: 'List: Work' })).toBeVisible();

    await input.fill('Send status update #Work');
    await page.keyboard.press('Enter');
    await expect(
      page.getByRole('status').filter({ hasText: "Task added to Work. It isn't visible in this view." }),
    ).toBeVisible();
    await page.keyboard.press('Escape');

    await page.getByTestId('nav-list-list-work').click();
    const row = page.getByTestId('task-row').filter({ hasText: 'Send status update' });
    await expect(row).toBeVisible();
    await expect(row).toContainText('Tomorrow');
    await expect(page.getByTestId('nav-list-list-work')).toHaveAttribute('aria-current', 'page');
  });

  test('production CSP is present, no off-origin requests load, and skip link preserves routing', async ({
    page,
  }) => {
    const offOrigin: string[] = [];
    page.on('request', (request) => {
      const url = new URL(request.url());
      if (url.hostname !== 'localhost' && url.hostname !== '127.0.0.1') {
        offOrigin.push(request.url());
      }
    });

    await openFresh(page);
    const csp = await page
      .locator('meta[http-equiv="Content-Security-Policy"]')
      .getAttribute('content');
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self'");
    expect(csp).toContain("connect-src 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'self'");

    const scriptSources = await page
      .locator('script[src]')
      .evaluateAll((scripts) => scripts.map((script) => script.getAttribute('src') ?? ''));
    expect(scriptSources.length).toBeGreaterThan(0);
    for (const source of scriptSources) {
      expect(source.startsWith('/tasks-ui/assets/')).toBe(true);
    }
    expect(offOrigin).toEqual([]);

    await page.keyboard.press('Tab');
    const skipLink = page.getByRole('link', { name: 'Skip to content' });
    await expect(skipLink).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('#main-content')).toBeFocused();
    await expect(page).toHaveURL(/#\/inbox$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Inbox' })).toBeVisible();
  });

  test('core screens and overlays pass automated WCAG A/AA checks', async ({ page }) => {
    // Scan the reduced-motion experience so fade/slide animations never skew computed colors.
    await page.emulateMedia({ reducedMotion: 'reduce' });

    async function check(label: string) {
      await page.waitForTimeout(50);
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();
      expect(
        results.violations.map((violation) => `${label}: ${violation.id}`),
        JSON.stringify(results.violations, null, 2),
      ).toEqual([]);
    }

    await openFresh(page);
    await check('empty Inbox');
    await loadSamples(page);
    await check('Inbox with tasks');

    await page.keyboard.press('t');
    await check('Quick Add');
    await page.keyboard.press('Escape');

    await page.keyboard.press('/');
    await check('Command panel');
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: 'Buy groceries', exact: true }).click();
    await check('Task details');
    await page.keyboard.press('Escape');

    await page.getByTestId('nav-today').click();
    await check('Today');
    await page.getByTestId('nav-upcoming').click();
    await check('Upcoming');
    await page.getByTestId('nav-completed').click();
    await check('Completed');

    await openDataMenu(page);
    await check('Data menu');
    await page.keyboard.press('Escape');

    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: 'Open navigation' }).click();
    await check('Mobile navigation drawer');
  });

  test('mobile layout: drawer navigation, add button, and command button', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openFresh(page);
    await expect(page.locator('aside')).toBeHidden();

    await page.getByRole('button', { name: 'Open navigation' }).click();
    const drawer = page.getByRole('dialog', { name: 'Navigation' });
    await expect(drawer).toBeVisible();
    await drawer.getByTestId('nav-today').click();
    await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
    await expect(drawer).toBeHidden();

    await page.locator('header').getByRole('button', { name: 'Add task' }).click();
    await page.getByLabel('Task title').fill('Mobile task #phone');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('task-row')).toHaveCount(1);
    await expect(page.getByTestId('task-row')).toContainText('Today');
    await page.getByRole('button', { name: 'Close quick add' }).click();

    await page.getByRole('button', { name: 'Open command panel' }).click();
    await expect(page.getByRole('dialog', { name: 'Command panel' })).toBeVisible();
    await page.getByTestId('command-input').fill('inbox');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { level: 1, name: 'Inbox' })).toBeVisible();
  });
});
