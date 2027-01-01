import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { DB_NAME, DB_VERSION, STORAGE_KEY, STORE_NAME } from '../../src/lib/constants';
import { addDays, formatDateRangeLabel, formatFullDate, formatLocalDate, formatWeekdayDate } from '../../src/lib/dates';
import { createSampleData } from '../../src/lib/sample-data';
import { tagColorIndex } from '../../src/lib/tags';

async function openFresh(page: import('@playwright/test').Page) {
  await page.goto('./');
  await expect(page.getByRole('heading', { level: 1, name: 'Inbox' })).toBeVisible();
}

async function swipeOnPage(
  page: Page,
  dx: number,
  dy: number,
  beforeEnd?: () => Promise<void>,
) {
  const heading = page.getByRole('heading', { level: 1 });
  const box = await heading.boundingBox();
  const viewport = page.viewportSize();
  if (!box || !viewport) throw new Error('Missing heading or viewport for swipe');

  const startX = viewport.width / 2;
  const startY = box.y + box.height / 2;
  const steps = Math.max(4, Math.ceil(Math.hypot(dx, dy) / 20));
  const client = await page.context().newCDPSession(page);

  try {
    await client.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: startX, y: startY, id: 1, radiusX: 1, radiusY: 1, force: 1 }],
    });
    for (let step = 1; step <= steps; step += 1) {
      await client.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [
          {
            x: startX + (dx * step) / steps,
            y: startY + (dy * step) / steps,
            id: 1,
            radiusX: 1,
            radiusY: 1,
            force: 1,
          },
        ],
      });
    }
    if (beforeEnd) await beforeEnd();
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally {
    await client.detach();
  }
}

/**
 * Seeds the documented IndexedDB shape directly, the same way existing local data
 * would be present, then reloads so the app loads it through its normal startup path.
 */
async function loadSamples(page: Page) {
  const data = createSampleData(formatLocalDate(new Date()));
  await page.evaluate(
    async ({ dbName, dbVersion, storeName, storageKey, value }) => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(dbName, dbVersion);
        request.onupgradeneeded = () => {
          if (!request.result.objectStoreNames.contains(storeName)) {
            request.result.createObjectStore(storeName);
          }
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      try {
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction(storeName, 'readwrite');
          tx.objectStore(storeName).put(value, storageKey);
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
          tx.onabort = () => reject(tx.error);
        });
      } finally {
        db.close();
      }
    },
    {
      dbName: DB_NAME,
      dbVersion: DB_VERSION,
      storeName: STORE_NAME,
      storageKey: STORAGE_KEY,
      value: data,
    },
  );
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'Inbox' })).toBeVisible();
  await page.getByTestId('nav-all').click();
  await expect(page.getByRole('heading', { level: 1, name: 'All tasks' })).toBeVisible();
  await expect(page.getByTestId('task-row').first()).toBeVisible();
}

async function openDataMenu(page: import('@playwright/test').Page) {
  await page.getByTestId('data-menu-button').click();
}

async function expandNoDate(page: Page) {
  const toggle = page.getByTestId('no-date-toggle');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
}

/** Advances a row from todo -> doing -> done (or doing -> done) for the task status control. */
async function completeTask(row: Locator) {
  const status = row.getByTestId('task-status');
  if ((await status.getAttribute('data-status')) === 'todo') {
    await status.click();
    await expect(status).toHaveAttribute('data-status', 'doing');
  }
  await status.click();
}

test.describe('Tasks UI', () => {
  test('quick add with t strips #tags, keeps them as chips, and persists after reload', async ({
    page,
  }) => {
    await openFresh(page);
    await page.keyboard.press('t');

    const input = page.getByLabel('Task title');
    await expect(input).toBeFocused();
    await input.fill('Email Sam about launch #Work #urgent #work ');

    const quickAdd = page.getByTestId('quick-add');
    const editor = quickAdd.getByTestId('quick-add-editor');
    await expect(editor.getByText('Email Sam about launch', { exact: false })).toBeVisible();
    await expect(quickAdd.getByRole('button', { name: 'Remove tag #work' })).toBeVisible();
    await expect(quickAdd.getByRole('button', { name: 'Remove tag #urgent' })).toBeVisible();
    await expect(quickAdd.getByRole('button', { name: 'Remove tag #work' })).toHaveCount(1);

    await page.keyboard.press('Enter');
    const rows = page.getByTestId('task-row');
    // Tagged tasks do not belong in Inbox; they are available under All tasks and tags.
    await expect(rows).toHaveCount(0);
    await expect(page.getByRole('status').filter({ hasText: "isn't visible in this view" })).toBeVisible();

    // Quick add stays open for consecutive entry and ignores t// while typing.
    // Spaces commit words inline, so the pending input holds only the current word.
    await expect(input).toBeFocused();
    await expect(input).toHaveValue('');
    await input.fill('Buy milk');
    await expect(editor.getByText('Buy', { exact: false })).toBeVisible();
    await expect(input).toHaveValue('milk');
    await page.keyboard.press('/');
    await expect(input).toHaveValue('milk/');
    await expect(page.getByRole('dialog', { name: 'Command panel' })).toHaveCount(0);
    await page.keyboard.press('Backspace');
    await expect(input).toHaveValue('milk');
    await page.keyboard.press('Enter');
    await expect(rows).toHaveCount(1);
    await expect(page.getByTestId('task-row').filter({ hasText: 'Buy milk' })).toBeVisible();
    await expect(page.getByTestId('nav-inbox')).toContainText('1');
    await expect(page.getByTestId('nav-all')).toContainText('2');

    await page.keyboard.press('Escape');
    await expect(quickAdd).toHaveCount(0);

    // The empty tag is shown in the sidebar and filters across lists.
    await expect(page.getByTestId('nav-tag-work')).toBeVisible();
    await expect(page.getByTestId('nav-tag-urgent')).toBeVisible();

    await page.reload();
    await expect(page.getByTestId('task-row')).toHaveCount(1);
    await expect(
      page.getByRole('button', { name: 'Buy milk', exact: true }),
    ).toBeVisible();

    await page.getByTestId('nav-all').click();
    await expandNoDate(page);
    await expect(page.getByTestId('task-row')).toHaveCount(2);
    const emailRow = page
      .getByTestId('task-row')
      .filter({ hasText: 'Email Sam about launch' });
    await expect(emailRow).toBeVisible();
    const titleButton = emailRow.getByRole('button', {
      name: 'Email Sam about launch',
      exact: true,
    });
    await expect(titleButton).toBeVisible();
    await expect(titleButton).toHaveText('Email Sam about launch');
    await expect(emailRow.getByText('#work', { exact: true })).toBeVisible();
    await expect(emailRow.getByText('#urgent', { exact: true })).toBeVisible();

    await page.getByTestId('nav-tag-work').click();
    await expect(page.getByRole('heading', { level: 1, name: '#work' })).toBeVisible();
    await expect(page.getByTestId('task-row')).toHaveCount(1);
    await expect(page.getByTestId('task-row')).toContainText('Email Sam about launch');
    await expect(page).toHaveURL(/#\/tag\/work$/);
  });

  test('quick add spaces do not create extra visual gaps while typing or backspacing', async ({
    page,
  }) => {
    await openFresh(page);
    await page.keyboard.press('t');
    const input = page.getByLabel('Task title');
    const editor = page.getByTestId('quick-add-editor');

    await input.pressSequentially('Buy milk');
    const committed = editor.locator(':scope > span').first();
    expect(await committed.textContent()).toBe('Buy ');

    const committedBox = await committed.boundingBox();
    const inputBox = await input.boundingBox();
    expect(committedBox).not.toBeNull();
    expect(inputBox).not.toBeNull();
    if (committedBox && inputBox) {
      // Only the real space character separates committed text from the pending word.
      const visualGap = inputBox.x - (committedBox.x + committedBox.width);
      expect(visualGap).toBeLessThanOrEqual(0.5);
    }

    // Backspacing away the committed space removes the gap and joins the words.
    for (let index = 0; index < 5; index += 1) {
      await page.keyboard.press('Backspace');
    }
    expect(await committed.textContent()).toBe('Buy');
    const trimmedBox = await committed.boundingBox();
    const trimmedInputBox = await input.boundingBox();
    expect(trimmedBox).not.toBeNull();
    expect(trimmedInputBox).not.toBeNull();
    if (trimmedBox && trimmedInputBox) {
      const visualGap = trimmedInputBox.x - (trimmedBox.x + trimmedBox.width);
      expect(visualGap).toBeLessThanOrEqual(0.5);
    }

    await input.pressSequentially('tea');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('task-row').filter({ hasText: 'Buytea' })).toBeVisible();
  });

  test('quick add validates empty titles and supports removing extracted tags', async ({ page }) => {
    await openFresh(page);
    await page.keyboard.press('t');
    const input = page.getByLabel('Task title');

    await page.keyboard.press('Enter');
    await expect(page.getByRole('alert')).toHaveText('Add a title for your task.');
    await expect(page.getByTestId('task-row')).toHaveCount(0);

    await input.fill('Draft proposal #Client ');
    const editor = page.getByTestId('quick-add-editor');
    await expect(editor.getByRole('button', { name: 'Remove tag #client' })).toBeVisible();
    await editor.getByRole('button', { name: 'Remove tag #client' }).click();
    await expect(editor.getByRole('button', { name: 'Remove tag #client' })).toHaveCount(0);
    await expect(input).toHaveValue('');
    await expect(editor).toContainText('Draft proposal');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('task-row')).toHaveCount(1);
    await expect(page.getByTestId('task-row')).toContainText('Draft proposal');
    await expect(page.getByTestId('nav-tag-client')).toHaveCount(0);
  });

  test('quick add formats hashtags into inline pills and offers keyboard-driven tag suggestions', async ({
    page,
  }) => {
    await openFresh(page);
    await loadSamples(page);
    await page.keyboard.press('t');

    const input = page.getByLabel('Task title');
    const quickAdd = page.getByTestId('quick-add');
    const editor = quickAdd.getByTestId('quick-add-editor');
    const suggestions = page.getByTestId('tag-suggestions');
    const listbox = page.getByRole('listbox', { name: 'Tag suggestions' });

    // Typing # opens suggestions from existing tags (prefix matches first).
    await input.pressSequentially('Prepare notes #w');
    await expect(suggestions).toBeVisible();
    await expect(listbox).toBeVisible();
    const options = suggestions.getByRole('option');
    await expect(options).toHaveCount(2);
    await expect(options.nth(0)).toContainText('#work');
    await expect(options.nth(1)).toContainText('#weekend');
    await expect(options.nth(0)).toHaveAttribute('aria-selected', 'true');
    await expect(input).toHaveAttribute('aria-expanded', 'true');
    await expect(input).toHaveAttribute('aria-activedescendant', 'quick-add-tag-option-0');

    // Tab and Shift+Tab cycle through suggestions without moving focus.
    await page.keyboard.press('Tab');
    await expect(options.nth(1)).toHaveAttribute('aria-selected', 'true');
    await expect(input).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(options.nth(0)).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Shift+Tab');
    await expect(options.nth(1)).toHaveAttribute('aria-selected', 'true');
    await expect(input).toBeFocused();

    // Arrow keys also cycle through suggestions in both directions.
    await page.keyboard.press('ArrowDown');
    await expect(options.nth(0)).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('ArrowUp');
    await expect(options.nth(1)).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('ArrowDown');
    await expect(options.nth(0)).toHaveAttribute('aria-selected', 'true');

    // Enter commits the highlighted suggestion as an inline pill, not the task.
    await page.keyboard.press('Enter');
    await expect(suggestions).toBeHidden();
    await expect(quickAdd).toBeVisible();
    await expect(editor.getByRole('button', { name: 'Remove tag #work' })).toBeVisible();
    await expect(input).toHaveValue('');
    await expect(input).toBeFocused();
    await expect(page.getByTestId('task-row')).toHaveCount(7);

    // Space ends suggestions, turns the typed hashtag into a pill, and adds a space so
    // the next word stays separated in the title.
    await input.pressSequentially('#per');
    await expect(suggestions).toBeVisible();
    await expect(options).toHaveCount(1);
    await expect(options.first()).toContainText('#personal');
    await page.keyboard.press('Space');
    await expect(suggestions).toBeHidden();
    await expect(editor.getByRole('button', { name: 'Remove tag #per' })).toBeVisible();
    await expect(input).toHaveValue('');
    await input.pressSequentially('follow up');
    await expect(input).toHaveValue('up');

    await page.keyboard.press('Enter');
    await expect(quickAdd).toBeVisible();
    await expandNoDate(page);
    const createdRow = page.getByTestId('task-row').filter({ hasText: 'Prepare notes follow up' });
    await expect(createdRow).toBeVisible();
    await expect(
      createdRow.getByRole('button', { name: 'Prepare notes follow up', exact: true }),
    ).toBeVisible();
    await expect(createdRow.getByText('#work', { exact: true })).toBeVisible();
    await expect(createdRow.getByText('#per', { exact: true })).toBeVisible();
    await expect(page.getByTestId('nav-tag-per')).toBeVisible();
    await expect(editor.getByRole('button', { name: /Remove tag/ })).toHaveCount(0);
  });

  test('quick add offers keyboard-driven @date suggestions and applies the due date', async ({
    page,
  }) => {
    await openFresh(page);
    await page.keyboard.press('t');

    const input = page.getByLabel('Task title');
    const quickAdd = page.getByTestId('quick-add');
    const suggestions = page.getByTestId('date-suggestions');
    const listbox = page.getByRole('listbox', { name: 'Date suggestions' });

    // Typing @ opens date presets from Today through Next month.
    await input.pressSequentially('Plan launch @');
    await expect(suggestions).toBeVisible();
    await expect(listbox).toBeVisible();
    const options = suggestions.getByRole('option');
    await expect(options).toHaveCount(5);
    await expect(options.nth(0)).toContainText('Today');
    await expect(options.nth(1)).toContainText('Tomorrow');
    await expect(options.nth(2)).toContainText('This weekend');
    await expect(options.nth(3)).toContainText('Next week');
    await expect(options.nth(4)).toContainText('Next month');
    await expect(options.nth(0)).toHaveAttribute('aria-selected', 'true');
    await expect(input).toHaveAttribute('aria-expanded', 'true');
    await expect(input).toHaveAttribute('aria-activedescendant', 'quick-add-date-option-0');

    // Tab and arrow keys cycle through date suggestions without moving focus.
    await page.keyboard.press('Tab');
    await expect(options.nth(1)).toHaveAttribute('aria-selected', 'true');
    await expect(input).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(options.nth(0)).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await expect(options.nth(2)).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('ArrowUp');
    await expect(options.nth(1)).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('ArrowDown');
    await expect(options.nth(2)).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowUp');
    await expect(options.nth(0)).toHaveAttribute('aria-selected', 'true');

    // Enter selects the highlighted date, updates the due chip, and keeps quick add open.
    await page.keyboard.press('Enter');
    await expect(suggestions).toBeHidden();
    await expect(quickAdd).toBeVisible();
    await expect(input).toHaveValue('');
    await expect(input).toBeFocused();
    await expect(page.getByRole('button', { name: /Due Today\. Change due date/ })).toBeVisible();
    await expect(page.getByTestId('task-row')).toHaveCount(0);

    // Typing narrows the list; Space accepts the highlighted date suggestion.
    await input.pressSequentially('@tom');
    await expect(suggestions).toBeVisible();
    await expect(options).toHaveCount(1);
    await expect(options.first()).toContainText('Tomorrow');
    await page.keyboard.press('Space');
    await expect(suggestions).toBeHidden();
    await expect(input).toHaveValue('');
    await expect(page.getByRole('button', { name: /Due Tomorrow\. Change due date/ })).toBeVisible();

    // Compact tokens like @nextweek also resolve and update the due date.
    await input.pressSequentially('@nextweek');
    await expect(suggestions).toBeVisible();
    await expect(options).toHaveCount(1);
    await expect(options.first()).toContainText('Next week');
    await page.keyboard.press('Enter');
    await expect(suggestions).toBeHidden();
    await expect(
      page.getByRole('button', { name: /Due (?!Today|Tomorrow).*Change due date/ }),
    ).toBeVisible();

    // The @ tokens are left out of the task title and the selected date is saved.
    await input.pressSequentially('now');
    await page.keyboard.press('Enter');
    const createdRow = page.getByTestId('task-row').filter({ hasText: 'Plan launch now' });
    await expect(createdRow).toBeVisible();
    await expect(createdRow).not.toContainText('@');
    await expect(createdRow).not.toContainText('Today');
    await expect(createdRow).not.toContainText('Tomorrow');
  });

  test('task properties sit on the title row in date, title, tags order', async ({ page }) => {
    await openFresh(page);
    await page.keyboard.press('t');
    const input = page.getByLabel('Task title');
    await input.fill('Inline layout #work #urgent @today ');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Escape');
    await page.getByTestId('nav-all').click();

    const row = page.getByTestId('task-row').filter({ hasText: 'Inline layout' });
    const due = row.getByTestId('task-due-date');
    const title = row.getByTestId('task-title');
    const tags = row.getByTestId('task-tags');
    await expect(due).toHaveText('Today');
    await expect(title).toHaveText('Inline layout');
    await expect(tags).toContainText('#work');
    await expect(tags).toContainText('#urgent');

    const dueBox = await due.boundingBox();
    const titleBox = await title.boundingBox();
    const tagsBox = await tags.boundingBox();
    expect(dueBox).not.toBeNull();
    expect(titleBox).not.toBeNull();
    expect(tagsBox).not.toBeNull();
    if (dueBox && titleBox && tagsBox) {
      // Date comes first, then the title, then tags, all vertically centered on one line.
      expect(dueBox.x + dueBox.width).toBeLessThanOrEqual(titleBox.x);
      expect(titleBox.x + titleBox.width).toBeLessThanOrEqual(tagsBox.x);
      const dueCenter = dueBox.y + dueBox.height / 2;
      const titleCenter = titleBox.y + titleBox.height / 2;
      const tagsCenter = tagsBox.y + tagsBox.height / 2;
      expect(Math.abs(dueCenter - titleCenter)).toBeLessThanOrEqual(1.5);
      expect(Math.abs(tagsCenter - titleCenter)).toBeLessThanOrEqual(1.5);
    }
  });

  test('task row date calendar keeps interaction without opening task details', async ({ page }) => {
    await openFresh(page);
    await page.keyboard.press('t');
    const input = page.getByLabel('Task title');
    await input.fill('Calendar interaction @today ');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Escape');

    const row = page.getByTestId('task-row').filter({ hasText: 'Calendar interaction' });
    const due = row.getByTestId('task-due-date');
    const popover = page.locator('[data-radix-popper-content-wrapper]');
    const dialog = page.getByRole('dialog', { name: 'Task details' });

    await due.click();
    await expect(popover).toBeVisible();
    await expect(dialog).toHaveCount(0);

    // Calendar navigation stays in the calendar and never opens the task pop-up.
    await popover.getByRole('button', { name: 'Next month' }).click();
    await expect(popover).toBeVisible();
    await expect(dialog).toHaveCount(0);

    // Choosing a start date keeps the calendar open; the second click picks the end date.
    const rangeDate = popover.locator('button[aria-pressed]').first();
    await rangeDate.click();
    await expect(popover).toBeVisible();
    await expect(dialog).toHaveCount(0);
    await rangeDate.click();
    await expect(popover).toBeHidden();
    await expect(dialog).toHaveCount(0);

    // Clicking outside the calendar closes it without focusing the task.
    await due.click();
    await expect(popover).toBeVisible();
    await page.getByRole('heading', { level: 1, name: 'Inbox' }).click();
    await expect(popover).toBeHidden();
    await expect(dialog).toHaveCount(0);
  });

  test('task row date quick selects require a start and end click', async ({ page }) => {
    await openFresh(page);
    await page.keyboard.press('t');
    await page.getByLabel('Task title').fill('Quick select range @today ');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Escape');

    const row = page.getByTestId('task-row').filter({ hasText: 'Quick select range' });
    const due = row.getByTestId('task-due-date');
    const popover = page.locator('[data-radix-popper-content-wrapper]');

    await due.click();
    await popover.getByRole('button', { name: 'Tomorrow', exact: true }).click();
    await expect(popover).toBeVisible();
    await expect(due).toHaveText('Tomorrow');
    await popover.getByRole('button', { name: 'Next week', exact: true }).click();
    await expect(popover).toBeHidden();

    const today = formatLocalDate(new Date());
    await expect(due).toHaveText(
      formatDateRangeLabel(addDays(today, 1), addDays(today, 7), today),
    );
  });

  test('clicking outside quick add closes and defocuses the add task panel', async ({ page }) => {
    await openFresh(page);
    await page.keyboard.press('t');
    let input = page.getByLabel('Task title');
    await expect(input).toBeFocused();

    // Interactions inside quick add stay open, including the portaled due date popover.
    await page.getByRole('button', { name: 'Set a due date' }).click();
    const popover = page.locator('[data-radix-popper-content-wrapper]');
    await expect(popover).toBeVisible();
    await popover.getByRole('button', { name: 'Tomorrow' }).click();
    await expect(popover).toBeVisible();
    await popover.getByRole('button', { name: 'Tomorrow' }).click();
    await expect(popover).toBeHidden();
    await expect(page.getByTestId('quick-add')).toBeVisible();
    await expect(page.getByRole('button', { name: /Due Tomorrow/ })).toBeVisible();
    await page.getByTestId('quick-add-editor').click();
    await expect(input).toBeFocused();

    // Clicking outside closes the panel and removes its focused input.
    await page.getByRole('heading', { level: 1, name: 'Inbox' }).click();
    await expect(page.getByTestId('quick-add')).toHaveCount(0);
    await expect(input).toHaveCount(0);
    await expect(page.getByTestId('add-task-trigger')).toBeVisible();

    // Adding a task keeps quick add focused until the user clicks outside it.
    await page.keyboard.press('t');
    input = page.getByLabel('Task title');
    await input.fill('Click away task');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('quick-add')).toBeVisible();
    await expect(input).toBeFocused();
    await page.getByRole('button', { name: 'Click away task', exact: true }).click();
    await expect(page.getByTestId('quick-add')).toHaveCount(0);
    await expect(page.getByRole('dialog', { name: 'Task details' })).toBeVisible();
  });

  test('load sample tasks is removed from the empty state, data menu, and command panel', async ({
    page,
  }) => {
    await openFresh(page);

    await expect(page.getByRole('button', { name: 'Load sample tasks' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /sample/i })).toHaveCount(0);

    await openDataMenu(page);
    await expect(page.getByRole('menuitem', { name: /sample/i })).toHaveCount(0);
    await expect(page.getByRole('menuitem', { name: 'Export backup (.json)' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Import backup' })).toBeVisible();
    await page.keyboard.press('Escape');

    await page.keyboard.press('/');
    const palette = page.getByRole('dialog', { name: 'Command panel' });
    await expect(palette).toBeVisible();
    await page.getByTestId('command-input').fill('sample');
    await expect(palette.getByRole('option')).toHaveCount(0);
    await expect(palette).toContainText('No matching commands');
    await page.keyboard.press('Escape');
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

  test('seeded tasks, Today, All tasks date groups, completion with undo, and Completed view', async ({ page }) => {
    await openFresh(page);
    await loadSamples(page);
    // All tasks shows every root task; undated tasks start collapsed. Sample tasks are all tagged, so Inbox is empty.
    await expect(page.getByTestId('task-row')).toHaveCount(7);
    await expect(page.getByTestId('no-date-toggle')).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByTestId('view-subtitle')).toHaveText('9 tasks · 8 open');
    await expect(page.getByTestId('sidebar')).not.toContainText('Lists');
    await expect(page.getByTestId('add-list-button')).toHaveCount(0);

    await page.getByTestId('nav-inbox').click();
    await expect(page.getByRole('heading', { level: 1, name: 'Inbox' })).toBeVisible();
    await expect(page.getByTestId('task-row')).toHaveCount(0);
    await expect(page.getByTestId('view-subtitle')).toHaveText('No untagged tasks');

    await page.getByTestId('nav-today').click();
    await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
    await expect(page.getByTestId('task-row')).toHaveCount(3);
    await expect(page.getByTestId('view-subtitle')).toHaveText('3 tasks');

    // Clicking a todo marks it as doing (half-filled circle); it stays in Today.
    const reviewRow = page.getByTestId('task-row').filter({ hasText: 'Review project brief' });
    const reviewStatus = reviewRow.getByTestId('task-status');
    await expect(reviewStatus).toHaveAttribute('data-status', 'todo');
    await reviewStatus.click();
    await expect(reviewStatus).toHaveAttribute('data-status', 'doing');
    await expect(reviewStatus.getByTestId('status-doing-fill')).toBeVisible();
    await expect(reviewRow).toBeVisible();
    await expect(page.getByTestId('task-row')).toHaveCount(3);
    await expect(page.getByTestId('nav-today')).toContainText('3');
    await expect(page.getByRole('status').filter({ hasText: 'Task completed' })).toHaveCount(0);

    // Clicking the doing task completes it -> disappears, sidebar count updates.
    await reviewStatus.click();
    await expect(reviewRow).toHaveCount(0);
    await expect(page.getByTestId('task-row')).toHaveCount(2);
    await expect(page.getByTestId('nav-today')).toContainText('2');
    await expect(page.getByRole('status').filter({ hasText: 'Task completed' })).toBeVisible();

    // Undo restores the previous state: doing, not todo.
    await page.getByRole('button', { name: 'Undo' }).click();
    const restoredReview = page.getByTestId('task-row').filter({ hasText: 'Review project brief' });
    await expect(restoredReview).toBeVisible();
    await expect(restoredReview.getByTestId('task-status')).toHaveAttribute('data-status', 'doing');
    await expect(restoredReview.getByTestId('status-doing-fill')).toBeVisible();
    await expect(page.getByTestId('task-row')).toHaveCount(3);

    // Add a new task directly in Today; it gets the Today due date and active context.
    await page.keyboard.press('t');
    await page.getByLabel('Task title').fill('Pay rent #Finance ');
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

    await expect(page.getByTestId('nav-upcoming')).toHaveCount(0);
    await page.getByTestId('nav-all').click();
    await expect(page.getByRole('heading', { level: 1, name: 'All tasks' })).toBeVisible();
    await expect(page.getByTestId('task-row')).toHaveCount(8);
    const today = formatLocalDate(new Date());
    await expect(
      page.getByRole('heading', { name: formatWeekdayDate(addDays(today, -2)) }),
    ).toBeVisible();
    await expect(page.getByRole('heading', { name: formatWeekdayDate(today) })).toBeVisible();
    await expect(page.getByRole('heading', { name: /Tomorrow ·/ })).toBeVisible();
    await expect(
      page.getByRole('heading', { name: formatWeekdayDate(addDays(today, 2)) }),
    ).toBeVisible();
    await expect(
      page.getByRole('heading', { name: formatWeekdayDate(addDays(today, 4)) }),
    ).toBeVisible();
    await expect(page.getByText('Buy groceries')).toBeVisible();
    await expect(page.getByText('Prepare sprint demo')).toBeVisible();
    const demoRow = page.getByTestId('task-row').filter({ hasText: 'Prepare sprint demo' });
    await expect(demoRow.getByTestId('task-status')).toHaveAttribute('data-status', 'doing');
    await expect(demoRow.getByTestId('status-doing-fill')).toBeVisible();

    // Undated tasks sit together at the bottom under a collapsed No date heading.
    const noDateHeading = page.getByRole('heading', { name: 'No date' });
    await expect(noDateHeading).toBeVisible();
    const noDateToggle = page.getByTestId('no-date-toggle');
    await expect(noDateToggle).toHaveAttribute('aria-expanded', 'false');
    const lastDatedHeading = page.getByRole('heading', {
      name: formatWeekdayDate(addDays(today, 4)),
    });
    const noDateBox = await noDateHeading.boundingBox();
    const lastDatedBox = await lastDatedHeading.boundingBox();
    expect(noDateBox && lastDatedBox && noDateBox.y > lastDatedBox.y).toBe(true);
    const undatedSection = page.locator('section[aria-label="Tasks with no date"]');
    await expect(undatedSection.getByTestId('task-row')).toHaveCount(0);
    await expect(undatedSection).not.toContainText('Check budget');

    await expandNoDate(page);
    await expect(page.getByTestId('task-row')).toHaveCount(11);
    await expect(undatedSection.getByTestId('task-row')).toHaveCount(3);
    await expect(undatedSection).toContainText('Check budget');

    await noDateToggle.click();
    await expect(noDateToggle).toHaveAttribute('aria-expanded', 'false');
    await expect(undatedSection.getByTestId('task-row')).toHaveCount(0);

    // Complete two tasks (Review is already doing; Pay rent needs todo -> doing -> done).
    await page.getByTestId('nav-today').click();
    await completeTask(page.getByTestId('task-row').filter({ hasText: 'Review project brief' }));
    await completeTask(page.getByTestId('task-row').filter({ hasText: 'Pay rent' }));
    await page.getByTestId('nav-completed').click();
    await expect(page.getByRole('heading', { level: 1, name: 'Completed' })).toBeVisible();
    await expect(page.getByTestId('task-row')).toHaveCount(3);
    await expect(page.getByTestId('task-row').filter({ hasText: 'Update portfolio site' })).toBeVisible();

    // A done task returns to todo in one click and leaves Completed.
    const portfolioRow = page.getByTestId('task-row').filter({ hasText: 'Update portfolio site' });
    const portfolioStatus = portfolioRow.getByTestId('task-status');
    await expect(portfolioStatus).toHaveAttribute('data-status', 'done');
    await portfolioStatus.click();
    await expect(page.getByTestId('task-row')).toHaveCount(2);
    await expect(page.getByTestId('nav-completed')).toContainText('2');
  });

  test('status control cycles todo -> doing (half-filled) -> done -> todo and persists', async ({
    page,
  }) => {
    await openFresh(page);
    await page.keyboard.press('t');
    await page.getByLabel('Task title').fill('Write spec');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Escape');

    const row = page.getByTestId('task-row').filter({ hasText: 'Write spec' });
    let status = row.getByTestId('task-status');
    await expect(status).toHaveAttribute('data-status', 'todo');
    await expect(status).toHaveAttribute('aria-label', 'Mark "Write spec" as doing');
    await expect(status.getByTestId('status-doing-fill')).toHaveCount(0);

    await page.getByRole('button', { name: 'More actions for "Write spec"' }).click();
    await expect(page.getByRole('menuitem', { name: 'Start task' })).toBeVisible();
    await page.keyboard.press('Escape');

    // todo -> doing: half-filled circle.
    await status.click();
    await expect(status).toHaveAttribute('data-status', 'doing');
    await expect(status).toHaveAttribute('aria-label', 'Mark "Write spec" as done');
    await expect(status.getByTestId('status-doing-fill')).toBeVisible();
    await expect(row).toBeVisible();

    // Doing persists across reloads.
    await page.reload();
    const reloadedRow = page.getByTestId('task-row').filter({ hasText: 'Write spec' });
    status = reloadedRow.getByTestId('task-status');
    await expect(status).toHaveAttribute('data-status', 'doing');
    await expect(status.getByTestId('status-doing-fill')).toBeVisible();

    // doing -> done via the row menu; toast offers Undo.
    await page.getByRole('button', { name: 'More actions for "Write spec"' }).click();
    await expect(page.getByRole('menuitem', { name: 'Complete task' })).toBeVisible();
    await page.getByRole('menuitem', { name: 'Complete task' }).click();
    await expect(page.getByTestId('task-row')).toHaveCount(0);
    await expect(page.getByRole('status').filter({ hasText: 'Task completed' })).toBeVisible();

    // done -> todo via Completed view and the row menu.
    await page.getByTestId('nav-completed').click();
    const doneRow = page.getByTestId('task-row').filter({ hasText: 'Write spec' });
    const doneStatus = doneRow.getByTestId('task-status');
    await expect(doneStatus).toHaveAttribute('data-status', 'done');
    await expect(doneStatus).toHaveAttribute('aria-label', 'Mark "Write spec" as to do');
    await expect(doneStatus.getByTestId('status-doing-fill')).toHaveCount(0);

    await page.getByRole('button', { name: 'More actions for "Write spec"' }).click();
    await expect(page.getByRole('menuitem', { name: 'Add subtask' })).toHaveCount(0);
    await page.getByRole('menuitem', { name: 'Mark as to do' }).click();
    await expect(page.getByTestId('task-row')).toHaveCount(0);

    await page.getByTestId('nav-inbox').click();
    const todoRow = page.getByTestId('task-row').filter({ hasText: 'Write spec' });
    await expect(todoRow.getByTestId('task-status')).toHaveAttribute('data-status', 'todo');
    await expect(todoRow.getByTestId('task-status').getByTestId('status-doing-fill')).toHaveCount(0);
  });

  test('ctrl-clicking the status control steps backward through states', async ({ page }) => {
    await openFresh(page);
    await page.keyboard.press('t');
    await page.getByLabel('Task title').fill('Reverse status');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Escape');

    const row = page.getByTestId('task-row').filter({ hasText: 'Reverse status' });
    const status = row.getByTestId('task-status');
    await expect(status).toHaveAttribute('data-status', 'todo');

    // todo -> doing -> todo using Ctrl-click to go backward.
    await status.click();
    await expect(status).toHaveAttribute('data-status', 'doing');
    await status.click({ modifiers: ['Control'] });
    await expect(status).toHaveAttribute('data-status', 'todo');

    // todo -> done via Ctrl-click, then done -> doing -> todo via Ctrl-click.
    await status.click({ modifiers: ['Control'] });
    await expect(page.getByTestId('task-row')).toHaveCount(0);
    await page.getByTestId('nav-completed').click();
    const doneRow = page.getByTestId('task-row').filter({ hasText: 'Reverse status' });
    await expect(doneRow.getByTestId('task-status')).toHaveAttribute('data-status', 'done');
    await doneRow.getByTestId('task-status').click({ modifiers: ['Control'] });
    await expect(page.getByTestId('task-row')).toHaveCount(0);

    await page.getByTestId('nav-inbox').click();
    const reopenedRow = page.getByTestId('task-row').filter({ hasText: 'Reverse status' });
    await expect(reopenedRow.getByTestId('task-status')).toHaveAttribute('data-status', 'doing');
    await reopenedRow.getByTestId('task-status').click({ modifiers: ['Control'] });
    await expect(reopenedRow.getByTestId('task-status')).toHaveAttribute('data-status', 'todo');
  });

  test('task details edit fields and validate tags without calendar integration', async ({
    page,
  }) => {
    await openFresh(page);
    await loadSamples(page);

    await page.getByRole('button', { name: 'Buy groceries', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Task details' });
    await expect(dialog).toBeVisible();

    // Task details opens as a centered pop-up, not a full-height side panel.
    await page.waitForTimeout(250);
    const box = await dialog.boundingBox();
    const viewport = page.viewportSize();
    expect(box).not.toBeNull();
    expect(viewport).not.toBeNull();
    if (box && viewport) {
      expect(Math.abs(box.x + box.width / 2 - viewport.width / 2)).toBeLessThan(4);
      expect(box.x).toBeGreaterThan(40);
      expect(box.y).toBeGreaterThan(10);
      expect(box.y + box.height).toBeLessThan(viewport.height - 10);
    }

    const titleInput = dialog.getByLabel('Title', { exact: true });
    await expect(titleInput).toHaveValue('Buy groceries');
    await titleInput.fill('Buy weekly groceries');
    await dialog.getByLabel('Description').fill('Milk, eggs, spinach, and coffee.');

    // Task details uses the same calendar popover as the quick date select.
    const dueTrigger = dialog.getByLabel('Due date', { exact: true });
    await dueTrigger.click();
    let datePopover = page.locator('[data-radix-popper-content-wrapper]');
    await expect(datePopover).toBeVisible();
    await expect(datePopover.getByRole('button', { name: 'Today', exact: true })).toBeVisible();
    await expect(datePopover.getByRole('button', { name: 'Tomorrow', exact: true })).toBeVisible();
    await expect(datePopover.getByRole('button', { name: 'Next week', exact: true })).toBeVisible();
    await expect(datePopover.getByRole('button', { name: 'Previous month' })).toBeVisible();
    await expect(datePopover.getByRole('button', { name: 'Next month' })).toBeVisible();
    await datePopover.getByLabel('Pick a date').fill('2027-06-15');
    await page.keyboard.press('Escape');
    await expect(datePopover).toBeHidden();
    await expect(dialog).toBeVisible();
    await expect(dueTrigger).toContainText(
      formatDateRangeLabel('2027-06-15', null, formatLocalDate(new Date())),
    );

    // Invalid tag errors block saving without closing the pop-up.
    await dialog.getByLabel('Tags').fill('work');
    await dialog.getByRole('button', { name: 'Save changes' }).click();
    await expect(dialog.getByRole('alert')).toContainText('Tags must start with #');
    await expect(dialog).toBeVisible();

    await dialog.getByLabel('Tags').fill('#Errands #home #errands');
    await expect(dialog.getByLabel('Tag preview').getByText('#errands')).toBeVisible();
    await expect(dialog.getByLabel('Tag preview').getByText('#home')).toBeVisible();

    // No external calendar integration or export is offered in task details.
    await expect(dialog.getByRole('link', { name: /calendar/i })).toHaveCount(0);
    await expect(dialog.locator('a[href*="calendar.google.com"]')).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: /Download \.ics/ })).toHaveCount(0);

    // The only clear control is an X button positioned inside the due date field.
    const dueInput = dialog.getByLabel('Due date', { exact: true });
    const clearDue = dialog.getByRole('button', { name: 'Clear dates' });
    await expect(dialog.getByLabel('End date', { exact: true })).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: 'Clear', exact: true })).toHaveCount(0);
    await expect(clearDue).toBeVisible();
    const dueBox = await dueInput.boundingBox();
    const clearBox = await clearDue.boundingBox();
    expect(dueBox).not.toBeNull();
    expect(clearBox).not.toBeNull();
    if (dueBox && clearBox) {
      expect(clearBox.x).toBeGreaterThan(dueBox.x);
      expect(clearBox.x + clearBox.width).toBeLessThanOrEqual(dueBox.x + dueBox.width);
      expect(clearBox.y).toBeGreaterThanOrEqual(dueBox.y);
      expect(clearBox.y + clearBox.height).toBeLessThanOrEqual(dueBox.y + dueBox.height);
    }

    await clearDue.click();
    await expect(dueInput).toContainText('Set a due date');
    await expect(clearDue).toHaveCount(0);
    await expect(dueInput).toBeFocused();

    await dueInput.click();
    datePopover = page.locator('[data-radix-popper-content-wrapper]');
    await datePopover.getByLabel('Pick a date').fill('2027-06-15');
    await page.keyboard.press('Escape');
    await expect(datePopover).toBeHidden();
    await expect(dueInput).toContainText(formatDateRangeLabel('2027-06-15', null, formatLocalDate(new Date())));
    await expect(clearDue).toBeVisible();
    await expect(dialog.getByRole('link', { name: /calendar/i })).toHaveCount(0);

    await dialog.getByRole('button', { name: 'Save changes' }).click();
    await expect(dialog).toHaveCount(0);
    const row = page.getByTestId('task-row').filter({ hasText: 'Buy weekly groceries' });
    await expect(row).toBeVisible();
    await expect(row).toContainText('#errands');
    await expect(row).toContainText('#home');
    await expect(row).toContainText(formatDateRangeLabel('2027-06-15', null, formatLocalDate(new Date())));
  });

  test('task details due date uses the quick select calendar popover', async ({ page }) => {
    await openFresh(page);
    await page.keyboard.press('t');
    await page.getByLabel('Task title').fill('Plan calendar picker');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: 'Plan calendar picker', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Task details' });
    const dueTrigger = dialog.getByLabel('Due date', { exact: true });
    await expect(dueTrigger).toContainText('Set a due date');

    await dueTrigger.click();
    const popover = page.locator('[data-radix-popper-content-wrapper]');
    await expect(popover).toBeVisible();
    await expect(popover.getByRole('button', { name: 'Next month' })).toBeVisible();
    await popover.getByRole('button', { name: 'Next month' }).click();
    await expect(popover).toBeVisible();
    await expect(dialog).toBeVisible();

    // First click selects the start date; the picker stays open for the end date.
    await popover.getByRole('button', { name: 'Tomorrow', exact: true }).click();
    await expect(popover).toBeVisible();
    await expect(dialog).toBeVisible();
    await expect(popover.getByTestId('date-range-hint')).toContainText('Select the end date');

    // Clicking the same date again completes a single-day selection and closes the picker.
    await popover.getByRole('button', { name: 'Tomorrow', exact: true }).click();
    await expect(popover).toBeHidden();
    await expect(dialog).toBeVisible();
    await expect(dueTrigger).toContainText('Tomorrow');

    await dialog.getByRole('button', { name: 'Save changes' }).click();
    await expect(dialog).toHaveCount(0);
    const row = page.getByTestId('task-row').filter({ hasText: 'Plan calendar picker' });
    await expect(row.getByTestId('task-due-date')).toHaveText('Tomorrow');
  });

  test('task details date picker selects start and end dates with a connected range', async ({
    page,
  }) => {
    await openFresh(page);
    await page.keyboard.press('t');
    await page.getByLabel('Task title').fill('Plan range');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: 'Plan range', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Task details' });
    const dueTrigger = dialog.getByLabel('Due date', { exact: true });
    await dueTrigger.click();

    const popover = page.locator('[data-radix-popper-content-wrapper]');
    await expect(popover).toBeVisible();
    const today = formatLocalDate(new Date());
    const start = addDays(today, 1);
    const end = addDays(today, 4);
    const startButton = popover.getByRole('button', { name: formatFullDate(start) });
    const endButton = popover.getByRole('button', { name: formatFullDate(end) });
    await startButton.click();
    await expect(popover).toBeVisible();
    await endButton.hover();
    // The calendar shows a connected range band between the two selected dots.
    const inBetween = addDays(today, 2);
    const middleButton = popover.getByRole('button', { name: formatFullDate(inBetween) });
    await expect(middleButton.locator('..')).toHaveClass(/bg-accent-soft/);
    await expect(startButton).toHaveAttribute('aria-pressed', 'true');
    await endButton.click();
    await expect(popover).toBeHidden();
    await expect(dueTrigger).toContainText(formatDateRangeLabel(start, end, today));

    await dialog.getByRole('button', { name: 'Save changes' }).click();
    await expect(dialog).toHaveCount(0);
    const row = page.getByTestId('task-row').filter({ hasText: 'Plan range' });
    await expect(row.getByTestId('task-due-date')).toHaveText(
      formatDateRangeLabel(start, end, today),
    );
  });

  test('tags nest with / and nested tags in the sidebar can be collapsed', async ({ page }) => {
    await openFresh(page);

    // Lists are gone: tags are the only grouping feature.
    await expect(page.getByTestId('sidebar')).not.toContainText('Lists');
    await expect(page.getByTestId('add-list-button')).toHaveCount(0);

    await page.keyboard.press('t');
    const input = page.getByLabel('Task title');
    await input.fill('Client launch #Work/Client ');
    await page.keyboard.press('Enter');
    await input.fill('Roadmap review #Work/Client/Urgent ');
    await page.keyboard.press('Enter');
    await input.fill('General task #Work ');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Escape');
    await page.getByTestId('nav-all').click();
    await expandNoDate(page);
    await expect(page.getByTestId('task-row')).toHaveCount(3);

    const workNav = page.getByTestId('nav-tag-work');
    const clientNav = page.getByTestId('nav-tag-work/client');
    const urgentNav = page.getByTestId('nav-tag-work/client/urgent');
    const workToggle = page.getByTestId('tag-toggle-work');
    await expect(workNav).toBeVisible();
    await expect(clientNav).toBeVisible();
    await expect(urgentNav).toBeVisible();

    // Parent tag views include nested descendants.
    await workNav.click();
    await expect(page.getByRole('heading', { level: 1, name: '#work' })).toBeVisible();
    await expect(page.getByTestId('task-row')).toHaveCount(3);
    await clientNav.click();
    await expect(page.getByRole('heading', { level: 1, name: '#work/client' })).toBeVisible();
    await expect(page.getByTestId('task-row')).toHaveCount(2);

    // Collapsing a nested tag hides its children in the nav while keeping the parent visible.
    await expect(workToggle).toHaveAttribute('aria-expanded', 'true');
    await workToggle.click();
    await expect(workToggle).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByTestId('tag-children-work')).toHaveCount(0);
    await expect(clientNav).toHaveCount(0);
    await expect(urgentNav).toHaveCount(0);
    await expect(workNav).toBeVisible();
    await workToggle.click();
    await expect(clientNav).toBeVisible();
    await page.getByTestId('tag-toggle-work/client').click();
    await expect(urgentNav).toHaveCount(0);
    await expect(clientNav).toBeVisible();

    // Typing # supports nested paths from the existing tag tree.
    await page.keyboard.press('t');
    await input.pressSequentially('Follow up #work/');
    const dateSuggestions = page.getByTestId('tag-suggestions');
    await expect(dateSuggestions).toBeVisible();
    await expect(page.getByRole('listbox', { name: 'Tag suggestions' }).getByRole('option')).toHaveCount(2);
    await expect(dateSuggestions.getByRole('option').first()).toContainText('#work/client');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');

    // Nested tags persist in the tree after reload.
    await page.reload();
    await expect(page.getByTestId('nav-tag-work/client')).toBeVisible();
    await expect(page.getByTestId('nav-tag-work/client/urgent')).toBeVisible();
  });

  test('right-clicking a tag pill or sidebar tag changes its color and persists', async ({ page }) => {
    await openFresh(page);
    await page.keyboard.press('t');
    const input = page.getByLabel('Task title');
    await input.fill('Colorful task #Work ');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Escape');
    await page.getByTestId('nav-all').click();
    await expandNoDate(page);

    const pill = page
      .getByTestId('task-tags')
      .locator('button')
      .filter({ hasText: '#work' });
    const navTag = page.getByTestId('nav-tag-work');
    const menu = page.getByTestId('tag-color-menu');
    await expect(pill).toBeVisible();
    await expect(navTag).toBeVisible();

    // Right-click the tag pill in the task row and pick Blue.
    await pill.click({ button: 'right' });
    await expect(menu).toBeVisible();
    await expect(menu).toContainText('#work color');
    await menu.getByRole('menuitemradio', { name: 'Blue' }).click();
    await expect(menu).toHaveCount(0);
    await expect(pill).toHaveClass(/tag-tone-4/);
    await expect(navTag.locator('.tag-glyph-4')).toHaveCount(2);

    // Right-click the tag in the sidebar and pick Green.
    await navTag.click({ button: 'right' });
    await expect(menu).toBeVisible();
    await menu.getByRole('menuitemradio', { name: 'Green' }).click();
    await expect(pill).toHaveClass(/tag-tone-2/);
    await expect(navTag.locator('.tag-glyph-2')).toHaveCount(2);

    // The override survives a reload for both surfaces.
    await page.reload();
    await expandNoDate(page);
    const reloadedPill = page
      .getByTestId('task-tags')
      .locator('button')
      .filter({ hasText: '#work' });
    await expect(reloadedPill).toHaveClass(/tag-tone-2/);
    await expect(page.getByTestId('nav-tag-work').locator('.tag-glyph-2')).toHaveCount(2);

    // Reset back to the deterministic default color.
    await reloadedPill.click({ button: 'right' });
    await menu.getByTestId('tag-color-default').click();
    await expect(reloadedPill).not.toHaveClass(/tag-tone-2/);
  });

  test('Enter confirms the primary action in task and confirmation pop-ups', async ({ page }) => {
    await openFresh(page);
    await page.keyboard.press('t');
    await page.getByLabel('Task title').fill('Enter popup task');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Escape');

    // Edit title and multiline description, then press Enter in the description textarea.
    await page.getByRole('button', { name: 'Enter popup task', exact: true }).click();
    let dialog = page.getByRole('dialog', { name: 'Task details' });
    await expect(dialog).toBeVisible();
    await dialog.getByLabel('Title', { exact: true }).fill('Enter saved task');
    const description = dialog.getByLabel('Description');
    await description.fill('Line one');
    await description.press('Shift+Enter');
    await description.pressSequentially('Line two');
    await expect(description).toHaveValue('Line one\nLine two');
    await description.press('Enter');

    // Enter saved the changes and closed the popup.
    await expect(dialog).toHaveCount(0);
    const row = page.getByTestId('task-row').filter({ hasText: 'Enter saved task' });
    await expect(row).toBeVisible();

    await page.getByRole('button', { name: 'Enter saved task', exact: true }).click();
    dialog = page.getByRole('dialog', { name: 'Task details' });
    await expect(dialog.getByLabel('Description')).toHaveValue('Line one\nLine two');

    // Enter in a single-line field also saves and closes.
    await dialog.getByLabel('Title', { exact: true }).fill('Enter saved again');
    await page.keyboard.press('Enter');
    await expect(dialog).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: 'Enter saved again', exact: true }),
    ).toBeVisible();

    // Confirmation popups focus and activate their affirmative action on Enter.
    await page.getByRole('button', { name: 'More actions for "Enter saved again"' }).click();
    await page.getByRole('menuitem', { name: 'Delete task' }).click();
    const confirm = page.getByRole('dialog', { name: 'Delete task?' });
    await expect(confirm).toBeVisible();
    await expect(confirm.getByRole('button', { name: 'Delete task' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(confirm).toHaveCount(0);
    await expect(page.getByTestId('task-row')).toHaveCount(0);
    await expect(page.getByRole('status').filter({ hasText: 'Task deleted' })).toBeVisible();
  });

  test('hover quick delete works independently for a task and every nested subtask row', async ({
    page,
  }) => {
    await openFresh(page);

    // Create a root task with two inline subtasks, then nest one more step under Child one.
    await page.keyboard.press('t');
    const input = page.getByLabel('Task title');
    await input.fill('Quick delete parent');
    await input.press('Control+Enter');
    const subtaskInput = page.getByLabel('Subtask title');
    await subtaskInput.fill('Child one');
    await subtaskInput.press('Enter');
    await subtaskInput.fill('Child two');
    await subtaskInput.press('Control+Enter');
    await page.getByTestId('quick-add-subtask-mode').getByRole('button', { name: 'Done' }).click();
    await page.keyboard.press('Escape');

    const rootRow = page.getByTestId('task-row').filter({ hasText: 'Quick delete parent' });
    const subtaskTitle = (title: string) =>
      rootRow.getByTestId('subtask-title').filter({ hasText: new RegExp(`^${title}$`) });
    const subtaskRow = (title: string) =>
      subtaskTitle(title).locator('xpath=ancestor::li[@data-testid="subtask-row"][1]');

    await subtaskTitle('Child one').click();
    const subtaskDialog = page.getByRole('dialog', { name: 'Subtask details' });
    await subtaskDialog.getByLabel('Add a subtask').fill('Nested child');
    await subtaskDialog.getByLabel('Add a subtask').press('Enter');
    await subtaskDialog.getByRole('button', { name: 'Close task details' }).click();
    await expect(rootRow.getByTestId('subtask-title')).toHaveText([
      'Child one',
      'Nested child',
      'Child two',
    ]);

    // Each row's delete button is hidden until that specific row is hovered.
    const rootDelete = rootRow.getByTestId('quick-delete-task');
    // `.first()` selects each row's own button rather than buttons in its nested descendants.
    const childOneDelete = subtaskRow('Child one').getByTestId('quick-delete-subtask').first();
    const nestedDelete = subtaskRow('Nested child').getByTestId('quick-delete-subtask').first();
    const childTwoDelete = subtaskRow('Child two').getByTestId('quick-delete-subtask').first();
    await expect(rootDelete).toHaveCSS('opacity', '0');
    await rootRow.getByTestId('task-content').hover();
    await expect(rootDelete).toHaveCSS('opacity', '1');

    // Hovering a subtask row reveals only that subtask's delete button, not the parent's.
    await subtaskRow('Child one').getByTestId('subtask-row-main').first().hover();
    await expect(childOneDelete).toHaveCSS('opacity', '1');
    await expect(rootDelete).toHaveCSS('opacity', '0');
    await expect(childTwoDelete).toHaveCSS('opacity', '0');

    // The deepest row has its own independent interaction and deletes only itself.
    await subtaskRow('Nested child').getByTestId('subtask-row-main').first().hover();
    await expect(nestedDelete).toHaveCSS('opacity', '1');
    await expect(childTwoDelete).toHaveCSS('opacity', '0');
    await nestedDelete.click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(rootRow.getByTestId('subtask-title')).toHaveText(['Child one', 'Child two']);
    await expect(page.getByRole('status').filter({ hasText: 'Subtask deleted' })).toBeVisible();

    // Quick delete is immediate but offers Undo.
    await page.getByRole('button', { name: 'Undo' }).last().click();
    await expect(rootRow.getByTestId('subtask-title')).toHaveText([
      'Child one',
      'Nested child',
      'Child two',
    ]);

    // Deleting Child one removes its own nested branch only; Child two stays untouched.
    await subtaskRow('Child one').getByTestId('subtask-row-main').first().hover();
    await childOneDelete.click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(rootRow.getByTestId('subtask-title')).toHaveText(['Child two']);
    await expect(rootRow).toBeVisible();

    // Root quick delete removes the parent and remaining descendants.
    await rootRow.getByTestId('task-content').hover();
    await rootDelete.click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByTestId('task-row')).toHaveCount(0);
    await expect(page.getByRole('status').filter({ hasText: /^Task deleted/ })).toBeVisible();
  });

  test('task deletion asks for confirmation and supports undo', async ({ page }) => {
    await openFresh(page);
    await page.keyboard.press('t');
    await page.getByLabel('Task title').fill('Temporary task');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: 'Temporary task', exact: true }).click();
    const detailsPopup = page.getByRole('dialog', { name: 'Task details' });
    await detailsPopup.getByRole('button', { name: 'Delete' }).click();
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

  test('backup export, import validation, and replacement', async ({ page }) => {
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
    expect(backup.version).toBe(3);
    expect(backup.data.version).toBe(3);
    expect(backup.data.tasks).toHaveLength(15);
    expect(backup.data.lists).toBeUndefined();
    expect(backup.data.tasks.every((task: { listId?: string }) => task.listId === undefined)).toBe(
      true,
    );
    const reviewTask = backup.data.tasks.find(
      (task: { id: string }) => task.id === 'sample-review-brief',
    );
    expect(reviewTask).toMatchObject({ parentId: null, title: 'Review project brief' });
    expect(reviewTask).not.toHaveProperty('subtasks');
    const reviewSubtasks = backup.data.tasks.filter(
      (task: { parentId: string | null }) => task.parentId === 'sample-review-brief',
    );
    expect(reviewSubtasks).toHaveLength(2);
    expect(reviewSubtasks[0]).toMatchObject({
      id: 'sample-step-read-summary',
      title: 'Read the executive summary',
      status: 'done',
      parentId: 'sample-review-brief',
    });
    expect(reviewSubtasks[1]).toMatchObject({
      id: 'sample-step-leave-comments',
      title: 'Leave comments on the timeline',
      status: 'todo',
      parentId: 'sample-review-brief',
    });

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
    await expect(page.getByTestId('task-row')).toHaveCount(7);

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
      parentId: null,
      status: 'todo',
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
    await expect(confirm).toContainText('9 tasks, 6 subtasks');
    await expect(confirm).toContainText('10 tasks, 6 subtasks');
    await expect(confirm).not.toContainText('list');
    await confirm.getByRole('button', { name: 'Replace data' }).click();
    await expect(confirm).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 1, name: 'All tasks' })).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Imported review brief', exact: true }),
    ).toBeVisible();
    await expandNoDate(page);
    await expect(
      page.getByRole('button', { name: 'Fresh from backup', exact: true }),
    ).toBeVisible();
    await expect(page.getByTestId('nav-tag-imported')).toBeVisible();

    // The imported data survives a reload (written to IndexedDB).
    await page.reload();
    await expect(
      page.getByRole('button', { name: 'Imported review brief', exact: true }),
    ).toBeVisible();
    await expandNoDate(page);
    await expect(
      page.getByRole('button', { name: 'Fresh from backup', exact: true }),
    ).toBeVisible();
  });

  test('external calendar integration and export are removed everywhere', async ({ page }) => {
    await openFresh(page);
    await loadSamples(page);

    // Dated task details have no external calendar link or event action.
    await page.getByRole('button', { name: 'Buy groceries', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Task details' });
    await expect(dialog.getByTestId('google-calendar-link')).toHaveCount(0);
    await expect(dialog.getByRole('link', { name: /calendar/i })).toHaveCount(0);
    await expect(dialog.locator('a[href*="calendar.google.com"]')).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Close task details' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);

    // Dated task action menus have no calendar entry.
    await page.getByRole('button', { name: 'More actions for "Buy groceries"' }).click();
    await expect(page.getByRole('menu')).toBeVisible();
    await expect(page.getByRole('menuitem', { name: /calendar|\.ics/i })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);

    // No calendar integration or export entry in the data menu.
    await openDataMenu(page);
    await expect(page.getByRole('menuitem', { name: 'Export backup (.json)' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Import backup' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: /calendar|\.ics/i })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);

    // The internal month calendar is available from the command panel, but external
    // calendar integrations and .ics exports are not.
    await page.keyboard.press('/');
    await page.getByTestId('command-input').fill('calendar');
    await expect(page.getByRole('option').filter({ hasText: 'Calendar' })).toHaveCount(1);
    await expect(page.getByRole('option').filter({ hasText: /google calendar|\.ics/i })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Command panel' })).toHaveCount(0);

    // Backup actions and shortcut help remain available.
    await openDataMenu(page);
    await page.getByRole('menuitem', { name: 'Keyboard shortcuts' }).click();
    await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible();
    await page.keyboard.press('Escape');
  });

  test('quick add date picker, no list selector, and redirect from Completed', async ({ page }) => {
    await openFresh(page);
    await loadSamples(page);

    // Pressing t on Completed jumps to Inbox and opens quick add.
    await page.getByTestId('nav-completed').click();
    await expect(page.getByRole('heading', { level: 1, name: 'Completed' })).toBeVisible();
    await page.keyboard.press('t');
    await expect(page.getByRole('heading', { level: 1, name: 'Inbox' })).toBeVisible();
    const input = page.getByLabel('Task title');
    await expect(input).toBeFocused();
    await expect(page.getByRole('button', { name: /^List:/ })).toHaveCount(0);

    // Due date popover quick option.
    await page.getByRole('button', { name: 'Set a due date' }).click();
    const datePopover = page.locator('[data-radix-popper-content-wrapper]');
    await expect(datePopover).toBeVisible();
    await datePopover.getByRole('button', { name: 'Tomorrow' }).click();
    await expect(datePopover).toBeVisible();
    await datePopover.getByRole('button', { name: 'Tomorrow' }).click();
    await expect(datePopover).toBeHidden();
    await expect(
      page.getByTestId('quick-add').getByRole('button', { name: /Due Tomorrow/ }),
    ).toBeVisible();

    await input.fill('Send status update #Work ');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('task-row')).toHaveCount(0);
    await page.keyboard.press('Escape');

    await page.getByTestId('nav-all').click();
    const row = page.getByTestId('task-row').filter({ hasText: 'Send status update' });
    await expect(row).toBeVisible();
    await expect(row).toContainText('Tomorrow');
    await expect(row).toContainText('#work');
    await expect(page.getByRole('heading', { level: 1, name: 'All tasks' })).toBeVisible();
  });

  test('subtasks are task elements: cycle from the row, edit their own pop-up, add nested subtasks, and persist', async ({
    page,
  }) => {
    await openFresh(page);
    await loadSamples(page);

    const reviewRow = page.getByTestId('task-row').filter({ hasText: 'Review project brief' });
    const leafRow = () =>
      reviewRow.getByTestId('subtask-row').filter({ hasText: 'Leave comments on the timeline' });

    // Subtask progress counters are not displayed on task or subtask rows.
    await expect(page.getByTestId('subtask-progress')).toHaveCount(0);
    await expect(page.getByTestId('nested-subtask-progress')).toHaveCount(0);
    await expect(reviewRow.getByTestId('subtask-row')).toHaveCount(1);
    await expect(leafRow().getByTestId('subtask-status')).toHaveAttribute('data-status', 'todo');

    // todo -> doing stays nested; doing -> done removes it from the open list and completes it.
    await leafRow().getByTestId('subtask-status').click();
    await expect(leafRow().getByTestId('subtask-status')).toHaveAttribute('data-status', 'doing');
    await expect(leafRow().getByTestId('status-doing-fill')).toBeVisible();

    await leafRow().getByTestId('subtask-status').click();
    await expect(reviewRow.getByTestId('subtask-row')).toHaveCount(0);
    await expect(reviewRow).not.toContainText('2/2');
    await expect(page.getByRole('status').filter({ hasText: 'Subtask completed' })).toBeVisible();

    // Undo restores the previous doing state (not todo).
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(leafRow()).toBeVisible();
    await expect(leafRow().getByTestId('subtask-status')).toHaveAttribute('data-status', 'doing');
    await expect(leafRow().getByTestId('status-doing-fill')).toBeVisible();

    // Clicking the subtask opens its own Subtask details pop-up, not the parent's.
    await leafRow().getByTestId('subtask-title').click();
    let dialog = page.getByRole('dialog', { name: 'Subtask details' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByTestId('subtask-parent-context')).toContainText(
      'Subtask of Review project brief',
    );
    await expect(dialog.getByLabel('Title', { exact: true })).toHaveValue(
      'Leave comments on the timeline',
    );
    // Subtasks can carry their own due date; tags remain root-only.
    await expect(dialog.getByLabel('Due date', { exact: true })).toBeVisible();
    await expect(dialog.getByLabel('Tags', { exact: true })).toHaveCount(0);
    // Lists are removed from task details entirely.
    await expect(dialog.getByLabel('List', { exact: true })).toHaveCount(0);

    await dialog.getByLabel('Title', { exact: true }).fill('Leave comments on the plan');
    await dialog.getByLabel('Description').fill('Focus on milestone dates.');
    await dialog.getByLabel('Due date', { exact: true }).click();
    const subtaskDatePopover = page.locator('[data-radix-popper-content-wrapper]');
    await expect(subtaskDatePopover).toBeVisible();
    await subtaskDatePopover.getByLabel('Pick a date').fill('2027-06-15');
    await page.keyboard.press('Escape');
    await expect(subtaskDatePopover).toBeHidden();
    // Wait for the popover to finish restoring focus to its trigger before moving on.
    await expect(dialog.getByLabel('Due date', { exact: true })).toBeFocused();
    await dialog.getByLabel('Add a subtask').fill('Verify milestone dates');
    await expect(dialog.getByLabel('Add a subtask')).toBeFocused();
    await dialog.getByLabel('Add a subtask').press('Enter');
    await expect(dialog.getByTestId('detail-subtask-row')).toHaveCount(1);
    await expect(dialog.getByTestId('detail-subtask-progress')).toHaveCount(0);
    await expect(dialog.getByTestId('detail-nested-progress')).toHaveCount(0);
    await expect(dialog.getByTestId('detail-subtask-row')).toContainText('Verify milestone dates');

    await dialog.getByRole('button', { name: 'Save changes' }).click();
    await expect(dialog).toHaveCount(0);

    // The parent shows the renamed nested task element and its deeper subtask.
    const renamedLeaf = () =>
      reviewRow.getByTestId('subtask-row').filter({ hasText: 'Leave comments on the plan' });
    await expect(renamedLeaf()).toBeVisible();
    await expect(renamedLeaf().getByTestId('subtask-due-date')).toContainText(
      formatDateRangeLabel('2027-06-15', null, formatLocalDate(new Date())),
    );
    await expect(page.getByTestId('nested-subtask-progress')).toHaveCount(0);
    await expect(
      renamedLeaf().getByTestId('subtask-row').filter({ hasText: 'Verify milestone dates' }),
    ).toBeVisible();
    await expect(reviewRow).not.toContainText('Leave comments on the timeline');
    await expect(page.getByTestId('sidebar')).toContainText('Inbox');

    // Rename, description, nested subtask, and doing state all persist after reload.
    await page.reload();
    const reloadedRow = page.getByTestId('task-row').filter({ hasText: 'Review project brief' });
    await expect(reloadedRow).not.toContainText('1/3');
    const reloadedLeaf = reloadedRow
      .getByTestId('subtask-row')
      .filter({ hasText: 'Leave comments on the plan' });
    await expect(reloadedLeaf.getByTestId('subtask-status').first()).toHaveAttribute(
      'data-status',
      'doing',
    );
    await expect(reloadedLeaf.getByTestId('subtask-due-date')).toContainText(formatDateRangeLabel('2027-06-15', null, formatLocalDate(new Date())));
    await expect(
      reloadedLeaf.getByTestId('subtask-row').filter({ hasText: 'Verify milestone dates' }),
    ).toBeVisible();

    await reloadedLeaf.getByTestId('subtask-title').first().click();
    dialog = page.getByRole('dialog', { name: 'Subtask details' });
    await expect(dialog.getByLabel('Description')).toHaveValue('Focus on milestone dates.');
    await expect(dialog.getByTestId('detail-subtask-row')).toHaveCount(1);
    await dialog.getByRole('button', { name: 'Close task details' }).click();
  });

  test('subtasks: add from the row menu, cascade with the parent, and undo restores exact state', async ({
    page,
  }) => {
    await openFresh(page);
    await page.keyboard.press('t');
    await page.getByLabel('Task title').fill('Launch checklist');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Escape');

    // Row overflow menu -> Add subtask opens the pop-up with the composer focused.
    await page.getByRole('button', { name: 'More actions for "Launch checklist"' }).click();
    await page.getByRole('menuitem', { name: 'Add subtask' }).click();
    let dialog = page.getByRole('dialog', { name: 'Task details' });
    const composer = dialog.getByLabel('Add a subtask');
    await expect(composer).toBeFocused();
    await composer.press('Enter');
    await expect(dialog.getByRole('alert')).toHaveText('Give the subtask a title first.');

    await composer.fill('Draft announcement');
    await composer.press('Enter');
    await composer.fill('Send announcement');
    await composer.press('Enter');
    await expect(dialog.getByTestId('detail-subtask-row')).toHaveCount(2);
    await expect(dialog.getByTestId('detail-subtask-progress')).toHaveCount(0);
    await expect(composer).toHaveValue('');
    await expect(composer).toBeFocused();

    // Subtasks are saved immediately as their own tasks; Cancel only discards parent edits.
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toHaveCount(0);

    const row = page.getByTestId('task-row').filter({ hasText: 'Launch checklist' });
    await expect(row).not.toContainText('0/2');
    await expect(row.getByTestId('subtask-row')).toHaveCount(2);
    await expect(row.getByTestId('subtask-row').nth(0)).toContainText('Draft announcement');
    await expect(row.getByTestId('subtask-row').nth(1)).toContainText('Send announcement');

    // Cycle a subtask from the parent's subtask list: todo -> doing -> done.
    await page.getByRole('button', { name: 'Launch checklist', exact: true }).click();
    dialog = page.getByRole('dialog', { name: 'Task details' });
    const draftDetailRow = dialog
      .getByTestId('detail-subtask-row')
      .filter({ hasText: 'Draft announcement' });
    const draftDetailStatus = draftDetailRow.getByTestId('detail-subtask-status');
    await draftDetailStatus.click();
    await expect(draftDetailStatus).toHaveAttribute('data-status', 'doing');
    await draftDetailStatus.click();
    await expect(draftDetailStatus).toHaveAttribute('data-status', 'done');
    await expect(page.getByRole('status').filter({ hasText: 'Subtask completed' })).toBeVisible();
    await dialog.getByRole('button', { name: 'Close task details' }).click();

    await expect(row).not.toContainText('1/2');
    await expect(row.getByTestId('subtask-row')).toHaveCount(1);
    await expect(row.getByTestId('subtask-row')).toContainText('Send announcement');

    // First click marks the parent as doing; subtasks are unchanged and it stays visible.
    const parentStatus = row.getByTestId('task-status');
    await parentStatus.click();
    await expect(parentStatus).toHaveAttribute('data-status', 'doing');
    await expect(parentStatus.getByTestId('status-doing-fill')).toBeVisible();
    await expect(row.getByTestId('subtask-row')).toHaveCount(1);

    // Completing the doing parent completes all descendants; Undo restores doing at 1/2.
    await parentStatus.click();
    await expect(page.getByTestId('task-row')).toHaveCount(0);
    await expect(
      page.getByRole('status').filter({ hasText: 'Task completed with its subtasks' }),
    ).toBeVisible();
    // The latest toast belongs to the parent completion (an earlier subtask toast may remain).
    await page.getByRole('button', { name: 'Undo' }).last().click();
    const restoredRow = page.getByTestId('task-row').filter({ hasText: 'Launch checklist' });
    await expect(restoredRow.getByTestId('task-status')).toHaveAttribute('data-status', 'doing');
    await expect(restoredRow).not.toContainText('1/2');
    await expect(restoredRow.getByTestId('subtask-row')).toHaveCount(1);
    await expect(restoredRow.getByTestId('subtask-row')).toContainText('Send announcement');

    // Complete the parent for real (doing -> done) and inspect it from Completed.
    await restoredRow.getByTestId('task-status').click();
    await page.getByTestId('nav-completed').click();
    const completedRow = page.getByTestId('task-row').filter({ hasText: 'Launch checklist' });
    await expect(completedRow.getByTestId('task-status')).toHaveAttribute('data-status', 'done');
    await expect(completedRow).not.toContainText('2/2');
    await expect(completedRow.getByTestId('subtask-row')).toHaveCount(0);

    await page.getByRole('button', { name: 'Launch checklist', exact: true }).click();
    dialog = page.getByRole('dialog', { name: 'Task details' });
    await expect(dialog.getByLabel('Add a subtask')).toHaveCount(0);
    await expect(dialog).toContainText('Reopen this task to check off or add subtasks.');
    await expect(dialog.getByTestId('detail-subtask-status').first()).toBeDisabled();

    // Completed subtasks still open in their own editor, where nesting is disabled while done.
    await dialog.getByRole('button', { name: 'Edit subtask "Send announcement"' }).click();
    dialog = page.getByRole('dialog', { name: 'Subtask details' });
    await expect(dialog.getByLabel('Add a subtask')).toHaveCount(0);
    await expect(dialog).toContainText('Reopen this subtask from its parent to add nested subtasks.');
    await dialog.getByRole('button', { name: 'Close task details' }).click();

    // Reopening the done parent returns it to todo and resets the whole subtree.
    await completedRow.getByTestId('task-status').click();
    await page.getByTestId('nav-inbox').click();
    const reopenedRow = page.getByTestId('task-row').filter({ hasText: 'Launch checklist' });
    await expect(reopenedRow.getByTestId('task-status')).toHaveAttribute('data-status', 'todo');
    await expect(reopenedRow).not.toContainText('0/2');
    await expect(reopenedRow.getByTestId('subtask-row')).toHaveCount(2);
  });

  test('tasks can be dragged onto tasks and nested subtasks, reordered, and outdented without vertical lines', async ({
    page,
  }) => {
    await openFresh(page);
    await page.keyboard.press('t');
    const input = page.getByLabel('Task title');
    const subtaskInput = page.getByLabel('Subtask title');

    await input.fill('Move me #work @today ');
    await input.press('Control+Enter');
    await subtaskInput.fill('Move child');
    await subtaskInput.press('Enter');
    await page.getByTestId('quick-add-subtask-mode').getByRole('button', { name: 'Done' }).click();
    await input.fill('Drop target');
    await input.press('Control+Enter');
    await subtaskInput.fill('Target child');
    await subtaskInput.press('Enter');
    await page.getByTestId('quick-add-subtask-mode').getByRole('button', { name: 'Done' }).click();
    await page.keyboard.press('Escape');
    await page.getByTestId('nav-all').click();
    await expandNoDate(page);

    const moveRow = () => page.getByTestId('task-row').filter({ hasText: 'Move me' });
    const targetRow = () => page.getByTestId('task-row').filter({ hasText: 'Drop target' });
    const targetMain = () => targetRow().getByTestId('task-row-main');
    const titleRow = (row: Locator, title: string) =>
      row
        .getByTestId('subtask-title')
        .filter({ hasText: new RegExp(`^${title}$`) })
        .locator('xpath=ancestor::li[@data-testid="subtask-row"][1]');

    await expect(page.getByTestId('task-row')).toHaveCount(2);

    // Subtask lists use Todoist-style indentation without vertical guide lines.
    const rootSublist = targetRow().locator('ul[aria-label="Open subtasks for Drop target"]');
    await expect(rootSublist).toHaveCSS('border-left-width', '0px');

    // Drag a root task onto another root task -> becomes its subtask and Undo restores it.
    const rootDragHandle = () =>
      moveRow().getByTestId('task-row-main').getByTestId('drag-handle');
    const rootHandleBox = await rootDragHandle().boundingBox();
    const rootStatusBox = await moveRow().getByTestId('task-status').boundingBox();
    expect(rootHandleBox).not.toBeNull();
    expect(rootStatusBox).not.toBeNull();
    if (rootHandleBox && rootStatusBox) {
      const handleCenter = rootHandleBox.y + rootHandleBox.height / 2;
      const statusCenter = rootStatusBox.y + rootStatusBox.height / 2;
      expect(Math.abs(handleCenter - statusCenter)).toBeLessThanOrEqual(1);
    }
    const childHandleBox = await titleRow(targetRow(), 'Target child')
      .getByTestId('subtask-row-main')
      .getByTestId('drag-handle')
      .boundingBox();
    const childStatusBox = await titleRow(targetRow(), 'Target child')
      .getByTestId('subtask-status')
      .boundingBox();
    expect(childHandleBox).not.toBeNull();
    expect(childStatusBox).not.toBeNull();
    if (childHandleBox && childStatusBox) {
      const handleCenter = childHandleBox.y + childHandleBox.height / 2;
      const statusCenter = childStatusBox.y + childStatusBox.height / 2;
      expect(Math.abs(handleCenter - statusCenter)).toBeLessThanOrEqual(1);
    }
    await moveRow().hover();
    await rootDragHandle().dragTo(targetMain());
    await expect(page.getByTestId('task-row')).toHaveCount(1);
    await expect(targetRow().getByTestId('subtask-title')).toHaveText([
      'Target child',
      'Move me',
      'Move child',
    ]);
    await expect(
      page.getByRole('status').filter({ hasText: /Moved under "Drop target"/ }),
    ).toContainText('tags cleared');
    // The nested task keeps its due date while its root-only tags are cleared.
    await expect(titleRow(targetRow(), 'Move me').getByTestId('subtask-due-date')).toBeVisible();
    await expect(titleRow(targetRow(), 'Move me')).not.toContainText('#work');
    await expect(page.getByTestId('drop-indicator')).toHaveCount(0);

    await page.getByRole('button', { name: 'Undo' }).last().click();
    await expect(page.getByTestId('task-row')).toHaveCount(2);
    await expect(moveRow()).toContainText('#work');
    await expect(moveRow()).toContainText('Today');
    await expect(targetRow().getByTestId('subtask-title')).toHaveText(['Target child']);

    // Drag a root task onto another task's subtask -> nests it under that subtask.
    await moveRow().hover();
    const targetChildRow = titleRow(targetRow(), 'Target child');
    await rootDragHandle().dragTo(targetChildRow.getByTestId('subtask-row-main'));
    await expect(page.getByTestId('task-row')).toHaveCount(1);
    await expect(targetRow().getByTestId('subtask-title')).toHaveText([
      'Target child',
      'Move me',
      'Move child',
    ]);
    await expect(
      page.getByRole('status').filter({ hasText: /Moved under "Target child"/ }),
    ).toBeVisible();
    const nestedList = targetChildRow.locator('ul[aria-label="Open subtasks for Target child"]');
    await expect(nestedList).toHaveCSS('border-left-width', '0px');

    // The nested hierarchy persists after reload.
    await page.reload();
    await expandNoDate(page);
    const reloadedTarget = page.getByTestId('task-row').filter({ hasText: 'Drop target' });
    await expect(page.getByTestId('task-row')).toHaveCount(1);
    await expect(reloadedTarget.getByTestId('subtask-title')).toHaveText([
      'Target child',
      'Move me',
      'Move child',
    ]);

    // Drag a deeply nested subtask before a root task -> outdents it to the top level.
    const nestedTargetChild = titleRow(reloadedTarget, 'Target child');
    const nestedMoveChild = titleRow(reloadedTarget, 'Move child');
    await nestedMoveChild.hover();
    const targetBox = await reloadedTarget.getByTestId('task-row-main').boundingBox();
    expect(targetBox).not.toBeNull();
    await nestedMoveChild
      .getByTestId('subtask-row-main')
      .first()
      .getByTestId('drag-handle')
      .dragTo(reloadedTarget.getByTestId('task-row-main'), {
        targetPosition: { x: 40, y: 1 },
      });
    await expect(page.getByTestId('task-row')).toHaveCount(2);
    await expect(
      page.getByRole('status').filter({ hasText: 'Moved to top level' }),
    ).toBeVisible();
    const outdentedRow = page.getByTestId('task-row').filter({ hasText: 'Move child' });
    await expect(outdentedRow).toBeVisible();
    await expect(reloadedTarget.getByTestId('subtask-title')).toHaveText([
      'Target child',
      'Move me',
    ]);
    await expect(nestedTargetChild.getByTestId('subtask-row')).toHaveCount(1);
    await expect(nestedTargetChild.getByTestId('subtask-title')).toHaveText([
      'Target child',
      'Move me',
    ]);
  });

  test('subtask deletion warning mentions steps and legacy version 1 backups migrate', async ({
    page,
  }) => {
    await openFresh(page);
    await loadSamples(page);
    const reviewRow = page.getByTestId('task-row').filter({ hasText: 'Review project brief' });
    await reviewRow.getByRole('button', { name: 'More actions for "Review project brief"' }).click();
    await page.getByRole('menuitem', { name: 'Delete task' }).click();
    const confirm = page.getByRole('dialog', { name: 'Delete task?' });
    await expect(confirm).toContainText('along with its 2 subtasks');
    await confirm.getByRole('button', { name: 'Cancel' }).click();

    // Export current data, then rewrite it into the old v1 shape with embedded subtasks
    // and legacy completed booleans (no parentId).
    await openDataMenu(page);
    const backupDownloadPromise = page.waitForEvent('download');
    await page.getByRole('menuitem', { name: 'Export backup (.json)' }).click();
    const legacy = JSON.parse(await readFile(await (await backupDownloadPromise).path(), 'utf8'));
    const roots = legacy.data.tasks.filter((task: { parentId: string | null }) => task.parentId === null);
    const children = legacy.data.tasks.filter((task: { parentId: string | null }) => task.parentId !== null);
    legacy.version = 1;
    legacy.data.version = 1;
    legacy.data.lists = [
      {
        id: 'inbox',
        name: 'Inbox',
        createdAt: '2026-12-27T10:00:00.000Z',
        updatedAt: '2026-12-27T10:00:00.000Z',
      },
    ];
    legacy.data.tasks = roots.map((root: Record<string, unknown>) => {
      const subtasks = children
        .filter((child: { parentId: string }) => child.parentId === root.id)
        .sort((a: { order: number }, b: { order: number }) => a.order - b.order)
        .map((child: Record<string, unknown>) => ({
          id: child.id,
          title: child.title,
          completed: child.status === 'done',
          completedAt: child.completedAt,
          createdAt: child.createdAt,
        }));
      const { parentId: _parentId, status, ...rest } = root;
      const legacyRoot = { ...rest, listId: 'inbox', completed: status === 'done' };
      return subtasks.length > 0 ? { ...legacyRoot, subtasks } : legacyRoot;
    });

    const chooserPromise = page.waitForEvent('filechooser');
    await openDataMenu(page);
    await page.getByRole('menuitem', { name: 'Import backup' }).click();
    await (await chooserPromise).setFiles({
      name: 'legacy-v1-backup.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(legacy)),
    });
    const replace = page.getByRole('dialog', { name: 'Replace your current data?' });
    await replace.getByRole('button', { name: 'Replace data' }).click();

    // v1 embedded subtasks became their own open task elements (todo) and lists are discarded.
    await expect(page.getByTestId('task-row')).toHaveCount(7);
    await expandNoDate(page);
    await expect(page.getByTestId('task-row')).toHaveCount(9);
    await expect(page.getByTestId('sidebar')).not.toContainText('Lists');
    const migratedRow = page.getByTestId('task-row').filter({ hasText: 'Review project brief' });
    await expect(migratedRow).not.toContainText('1/2');
    await expect(migratedRow.getByTestId('subtask-row')).toHaveCount(1);
    await expect(migratedRow.getByTestId('subtask-row')).toContainText(
      'Leave comments on the timeline',
    );
    await expect(migratedRow.getByTestId('subtask-status')).toHaveAttribute('data-status', 'todo');
  });

  test('Ctrl+Enter adds subtasks inline in the task addition area without opening a pop-up', async ({
    page,
  }) => {
    await openFresh(page);
    await page.keyboard.press('t');
    const quickAddInput = page.getByLabel('Task title');
    await quickAddInput.fill('Launch plan');
    await quickAddInput.press('Control+Enter');

    // The main task is created and quick add switches inline to subtask mode — no pop-up.
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const quickAdd = page.getByTestId('quick-add');
    await expect(quickAdd).toBeVisible();
    const modeBanner = page.getByTestId('quick-add-subtask-mode');
    await expect(modeBanner).toContainText('Launch plan');
    let subtaskInput = page.getByLabel('Subtask title');
    await expect(subtaskInput).toBeFocused();
    await expect(subtaskInput).toHaveValue('');
    await expect(page.getByTestId('task-row')).toHaveCount(1);

    // Enter adds a child under the main task and stays in inline subtask mode.
    await subtaskInput.fill('Phase one');
    await subtaskInput.press('Enter');
    await expect(subtaskInput).toHaveValue('');
    await expect(subtaskInput).toBeFocused();
    await expect(page.getByTestId('quick-add-subtask-count')).toHaveText('1 added');
    await expect(page.getByRole('dialog')).toHaveCount(0);

    // Ctrl+Enter adds another sibling under the main task, never a child of the previous subtask.
    await subtaskInput.fill('Phase two');
    await subtaskInput.press('Control+Enter');
    await expect(page.getByTestId('quick-add-subtask-count')).toHaveText('2 added');
    await expect(subtaskInput).toHaveValue('');
    await expect(subtaskInput).toBeFocused();
    await expect(modeBanner).toContainText('Launch plan');
    await expect(page.getByRole('dialog')).toHaveCount(0);

    // Subtask input is plain text: #tags and @dates are not parsed while adding subtasks.
    await subtaskInput.fill('Phase three #client @today');
    await subtaskInput.press('Control+Enter');
    await expect(page.getByTestId('quick-add-subtask-count')).toHaveText('3 added');

    // Leaving subtask mode returns to normal quick add; pop-ups were never opened.
    await modeBanner.getByRole('button', { name: 'Done' }).click();
    await expect(modeBanner).toHaveCount(0);
    await expect(page.getByLabel('Task title')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(quickAdd).toHaveCount(0);
    await expect(page.getByRole('dialog')).toHaveCount(0);

    const rootRow = page.getByTestId('task-row').filter({ hasText: 'Launch plan' });
    await expect(rootRow).toBeVisible();
    await expect(rootRow).not.toContainText('0/3');
    await expect(rootRow.getByTestId('subtask-title')).toHaveText([
      'Phase one',
      'Phase two',
      'Phase three #client @today',
    ]);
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
    expect(csp).toMatch(/connect-src (?:'none'|'self' https:\/\/[a-z0-9]+\.supabase\.co)/);
    expect(csp).not.toContain('connect-src *');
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
    await check('All tasks with tasks');

    await page.keyboard.press('t');
    await check('Quick Add');
    await page.getByLabel('Task title').fill('Plan #w');
    await expect(page.getByTestId('tag-suggestions')).toBeVisible();
    await check('Quick Add with tag suggestions');
    await page.keyboard.press('Escape');
    await page.getByLabel('Task title').fill('');
    await page.getByLabel('Task title').pressSequentially('@');
    await expect(page.getByTestId('date-suggestions')).toBeVisible();
    await check('Quick Add with date suggestions');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('quick-add')).toHaveCount(0);

    await page.keyboard.press('/');
    await check('Command panel');
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: 'Buy groceries', exact: true }).click();
    await check('Task details');
    await page
      .getByRole('dialog', { name: 'Task details' })
      .getByRole('button', { name: 'Edit subtask "Check what\'s already in the pantry"' })
      .click();
    await expect(page.getByRole('dialog', { name: 'Subtask details' })).toBeVisible();
    await check('Subtask details');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);

    await page.getByTestId('nav-today').click();
    await check('Today');
    await page.getByTestId('nav-calendar').click();
    await check('Calendar');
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

  test('calendar shows first-tag colored chips, toggles completion, changes months, and drags tasks between days', async ({
    page,
  }) => {
    await openFresh(page);
    await loadSamples(page);

    await page.getByTestId('nav-calendar').click();
    await expect(page.getByRole('heading', { level: 1, name: 'Calendar' })).toBeVisible();
    await expect(page).toHaveURL(/#\/calendar$/);
    await expect(page.getByTestId('add-task-trigger')).toHaveCount(0);

    const today = formatLocalDate(new Date());
    const heading = page.getByTestId('calendar-month-heading');
    const initialMonth = (await heading.textContent()) ?? '';
    expect(initialMonth.length).toBeGreaterThan(0);

    const chip = page.locator(
      '[data-testid="calendar-task"][data-task-id="sample-review-brief"]',
    );
    await expect(chip).toBeVisible();
    // Only the task title is rendered; tags and dates stay out of the calendar chip.
    await expect(chip).toHaveText('Review project brief');
    await expect(chip).toHaveAttribute('data-color-index', String(tagColorIndex('work', {})));
    await expect(chip).toHaveClass(/tag-tone-1/);

    // The chip uses the same pastel background and dark text as the #work tag pill.
    await expect(chip).toHaveCSS('background-color', 'rgb(255, 242, 217)');
    await expect(chip).toHaveCSS('color', 'rgb(133, 86, 0)');
    const title = chip.getByTestId('calendar-task-title');
    await expect(title).toHaveCSS('text-decoration-line', 'none');

    const status = chip.getByTestId('calendar-task-status');
    await expect(status).toHaveAttribute('data-status', 'todo');
    await expect
      .poll(() => status.evaluate((element) => getComputedStyle(element).backgroundColor))
      .toBe('rgb(255, 255, 255)');

    // First click enters the doing state (half-filled circle) without changing the chip color.
    await status.click();
    await expect(chip).toHaveAttribute('data-status', 'doing');
    await expect(status).toHaveAttribute('data-status', 'doing');
    await expect(chip).toHaveCSS('background-color', 'rgb(255, 242, 217)');
    await expect(chip).toHaveCSS('color', 'rgb(133, 86, 0)');
    await expect
      .poll(() => status.evaluate((element) => getComputedStyle(element).backgroundImage))
      .toContain('linear-gradient');

    // Second click completes it: the title is crossed out and the circle fills with the tag color.
    await status.click();
    await expect(chip).toHaveAttribute('data-status', 'done');
    await expect(status).toHaveAttribute('data-status', 'done');
    await expect(chip).toHaveCSS('background-color', 'rgb(255, 242, 217)');
    await expect(chip).toHaveCSS('color', 'rgb(133, 86, 0)');
    await expect(title).toHaveCSS('text-decoration-line', 'line-through');
    await expect
      .poll(() => status.evaluate((element) => getComputedStyle(element).backgroundColor))
      .toBe('rgb(161, 92, 0)');

    // Third click reopens the task and returns the circle to white.
    await status.click();
    await expect(chip).toHaveAttribute('data-status', 'todo');
    await expect(title).toHaveCSS('text-decoration-line', 'none');
    await expect
      .poll(() => status.evaluate((element) => getComputedStyle(element).backgroundColor))
      .toBe('rgb(255, 255, 255)');

    // Move to another month and back to the current month.
    await page.getByTestId('calendar-next-month').click();
    await expect(heading).not.toHaveText(initialMonth);
    await page.getByTestId('calendar-today-button').click();
    await expect(heading).toHaveText(initialMonth);

    // Drag the task onto tomorrow's cell to reschedule it.
    const tomorrow = addDays(today, 1);
    const tomorrowCell = page.locator(
      `[data-testid="calendar-cell"][data-date="${tomorrow}"]`,
    );
    await expect(tomorrowCell).toBeVisible();
    await tomorrowCell.evaluate((element) => element.scrollIntoView({ block: 'center' }));
    await chip.dragTo(tomorrowCell);
    await expect(
      page.locator(
        `[data-testid="calendar-task"][data-task-id="sample-review-brief"][data-date="${tomorrow}"]`,
      ),
    ).toBeVisible();
    await expect(chip).toHaveAttribute('data-date', tomorrow);
  });

  test('end dates show in task previews and can be resized by dragging calendar edges', async ({
    page,
  }) => {
    await openFresh(page);
    await loadSamples(page);

    const today = formatLocalDate(new Date());
    const dueDate = addDays(today, 1);
    const initialEndDate = addDays(today, 7);

    // Select a start and end date from the single date field and check the task-row preview.
    await page.getByRole('button', { name: 'Buy groceries', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Task details' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByLabel('End date', { exact: true })).toHaveCount(0);
    await dialog.getByLabel('Due date', { exact: true }).click();
    const datePopover = page.locator('[data-radix-popper-content-wrapper]');
    await datePopover.getByRole('button', { name: 'Tomorrow', exact: true }).click();
    await datePopover.getByRole('button', { name: 'Next week', exact: true }).click();
    await expect(datePopover).toBeHidden();
    await dialog.getByRole('button', { name: 'Save changes' }).click();
    await expect(dialog).toHaveCount(0);

    const row = page.getByTestId('task-row').filter({ hasText: 'Buy groceries' });
    await expect(row.getByTestId('task-due-date')).toHaveText(
      formatDateRangeLabel(dueDate, initialEndDate, today),
    );

    await page.getByTestId('nav-calendar').click();
    await expect(page.getByRole('heading', { level: 1, name: 'Calendar' })).toBeVisible();

    const groceries = page.locator(
      '[data-testid="calendar-task"][data-task-id="sample-groceries"]',
    );
    await expect(groceries.first()).toBeVisible();
    await expect(groceries.first()).toHaveAttribute('data-date', dueDate);
    await expect(groceries.first()).toHaveAttribute('data-end-date', initialEndDate);

    async function visibleWeekDates(week: Locator): Promise<string[]> {
      return week
        .locator('[data-testid="calendar-cell"]')
        .evaluateAll((cells) =>
          cells
            .map((cell) => cell.getAttribute('data-date'))
            .filter((date): date is string => date !== null),
        );
    }

    async function dragHandleToDate(handle: Locator, date: string) {
      const cell = page.locator(`[data-testid="calendar-cell"][data-date="${date}"]`);
      await expect(cell).toBeVisible();
      await handle.scrollIntoViewIfNeeded();
      await cell.scrollIntoViewIfNeeded();
      const handleBox = await handle.boundingBox();
      const cellBox = await cell.boundingBox();
      if (!handleBox || !cellBox) throw new Error('Missing drag geometry');
      await page.mouse.move(
        handleBox.x + handleBox.width / 2,
        handleBox.y + handleBox.height / 2,
      );
      await page.mouse.down();
      await page.mouse.move(
        cellBox.x + cellBox.width / 2,
        cellBox.y + cellBox.height / 2,
        { steps: 8 },
      );
      await page.mouse.up();
    }

    // Drag the left edge to move the start date while keeping the end date.
    let startHandle = page.locator(
      '[data-testid="calendar-task"][data-task-id="sample-groceries"] [data-testid="calendar-resize-start"]',
    );
    if ((await startHandle.count()) === 0) {
      await page.getByTestId('calendar-prev-month').click();
    }
    await expect(startHandle).toHaveCount(1);
    const startWeek = startHandle.locator(
      'xpath=ancestor::*[@data-testid="calendar-week"]',
    );
    const startWeekDates = await visibleWeekDates(startWeek);
    const newStart = startWeekDates.find(
      (date) => date !== dueDate && date < initialEndDate,
    );
    if (!newStart) throw new Error('No target date for start edge');
    await dragHandleToDate(startHandle, newStart);
    await expect(groceries.first()).toHaveAttribute('data-date', newStart);
    await expect(groceries.first()).toHaveAttribute('data-end-date', initialEndDate);
    await expect(page.getByRole('dialog')).toHaveCount(0);

    // Drag the right edge to change the end date.
    let endHandle = page.locator(
      '[data-testid="calendar-task"][data-task-id="sample-groceries"] [data-testid="calendar-resize-end"]',
    );
    if ((await endHandle.count()) === 0) {
      await page.getByTestId('calendar-next-month').click();
    }
    await expect(endHandle).toHaveCount(1);
    const endWeek = endHandle.locator(
      'xpath=ancestor::*[@data-testid="calendar-week"]',
    );
    const endWeekDates = await visibleWeekDates(endWeek);
    const newEnd =
      endWeekDates.find((date) => date > initialEndDate) ??
      endWeekDates
        .filter((date) => date > newStart && date !== initialEndDate)
        .at(-1);
    if (!newEnd) throw new Error('No target date for end edge');
    await dragHandleToDate(endHandle, newEnd);
    await expect(groceries.first()).toHaveAttribute('data-end-date', newEnd);
    await expect(page.getByRole('dialog')).toHaveCount(0);

    // Clicking the title afterwards still opens task details normally.
    await groceries.first().getByTestId('calendar-task-title').click();
    await expect(page.getByRole('dialog', { name: 'Task details' })).toBeVisible();
  });

  test('clicking a calendar day opens a small task prompt that parses inline tags', async ({
    page,
  }) => {
    await openFresh(page);
    await loadSamples(page);
    await page.getByTestId('nav-calendar').click();
    await expect(page.getByRole('heading', { level: 1, name: 'Calendar' })).toBeVisible();

    async function findEmptyCellDate(): Promise<string> {
      const date = await page.getByTestId('calendar-cell').evaluateAll((cells) => {
        const occupied = new Set(
          Array.from(document.querySelectorAll('[data-testid="calendar-task"]')).map(
            (element) => element.getAttribute('data-date'),
          ),
        );
        return (
          cells
            .map((cell) => cell.getAttribute('data-date'))
            .find((value) => value !== null && !occupied.has(value)) ?? null
        );
      });
      if (!date) throw new Error('No empty calendar cell available');
      return date;
    }

    const targetDate = await findEmptyCellDate();
    const cell = page.locator(`[data-testid="calendar-cell"][data-date="${targetDate}"]`);
    await cell.click();

    const prompt = page.getByTestId('calendar-quick-add');
    await expect(prompt).toBeVisible();
    const input = prompt.getByLabel('Task title');
    await expect(input).toBeFocused();

    // The live draft task is already visible on the clicked day while typing.
    const draft = page.getByTestId('calendar-draft-task');
    await expect(draft).toBeVisible();
    await expect(draft).toHaveAttribute('data-date', targetDate);
    await expect(draft).toContainText('New task');

    const submit = prompt.getByTestId('calendar-quick-add-submit');
    await expect(submit).toBeDisabled();
    const tagPreview = prompt.getByTestId('calendar-quick-add-tags');
    const suggestions = prompt.getByTestId('calendar-tag-suggestions');

    // Typing a partial tag offers existing workspace tags; clicking selects one.
    await input.fill('Buy milk #er');
    await expect(suggestions).toBeVisible();
    await expect(draft).toContainText('Buy milk');
    await expect(
      suggestions.getByRole('option').filter({ hasText: '#errands' }),
    ).toHaveCount(1);
    await suggestions.getByRole('option').filter({ hasText: '#errands' }).click();
    await expect(input).toHaveValue('Buy milk #errands ');
    await expect(tagPreview).toContainText('#errands');
    await expect(draft).toHaveAttribute('data-color-index', String(tagColorIndex('errands', {})));

    // Keyboard navigation adds another tag with Enter.
    await input.pressSequentially('#ho');
    await expect(suggestions).toBeVisible();
    await expect(
      suggestions.getByRole('option').filter({ hasText: '#home' }),
    ).toHaveCount(1);
    await input.press('Enter');
    await expect(input).toHaveValue('Buy milk #errands #home ');
    await expect(tagPreview).toContainText('#home');
    await expect(submit).toBeEnabled();

    await submit.click();
    await expect(prompt).toHaveCount(0);
    await expect(draft).toHaveCount(0);

    const createdChip = page
      .locator(`[data-testid="calendar-task"][data-date="${targetDate}"]`)
      .filter({ hasText: 'Buy milk' });
    await expect(createdChip).toBeVisible();
    await expect(createdChip).toHaveText('Buy milk');
    const colorIndex = tagColorIndex('errands', {});
    await expect(createdChip).toHaveAttribute('data-color-index', String(colorIndex));
    await expect(createdChip).toHaveClass(new RegExp(`tag-tone-${colorIndex}`));

    // Clicking the created task opens task details, not another creation prompt.
    await createdChip.getByTestId('calendar-task-title').click();
    await expect(page.getByRole('dialog', { name: 'Task details' })).toBeVisible();
    await expect(prompt).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);

    // Cancel dismisses the prompt without creating anything.
    const anotherDate = await findEmptyCellDate();
    await page.locator(`[data-testid="calendar-cell"][data-date="${anotherDate}"]`).click();
    await expect(prompt).toBeVisible();
    await expect(page.getByTestId('calendar-draft-task')).toBeVisible();
    await input.fill('Never added');
    await prompt.getByRole('button', { name: 'Cancel' }).click();
    await expect(prompt).toHaveCount(0);
    await expect(page.getByTestId('calendar-draft-task')).toHaveCount(0);
    await expect(
      page.getByTestId('calendar-task').filter({ hasText: 'Never added' }),
    ).toHaveCount(0);
  });

  test('dragging across empty calendar days previews a multi-day task and opens the prompt on release', async ({
    page,
  }) => {
    await openFresh(page);
    await loadSamples(page);
    await page.getByTestId('nav-calendar').click();
    await expect(page.getByRole('heading', { level: 1, name: 'Calendar' })).toBeVisible();

    const pair = await page.getByTestId('calendar-week').evaluateAll((weeks) => {
      const occupied = new Set(
        Array.from(
          document.querySelectorAll(
            '[data-testid="calendar-task"],[data-testid="calendar-draft-task"]',
          ),
        ).map((element) => element.getAttribute('data-date')),
      );
      for (const week of weeks) {
        const dates = Array.from(
          week.querySelectorAll('[data-testid="calendar-cell"]'),
        ).map((cell) => cell.getAttribute('data-date'));
        for (let index = 0; index < dates.length - 1; index += 1) {
          const start = dates[index];
          const end = dates[index + 1];
          if (start && end && !occupied.has(start) && !occupied.has(end)) {
            return [start, end] as [string, string];
          }
        }
      }
      return null;
    });
    expect(pair).not.toBeNull();
    const [startDate, endDate] = pair as [string, string];

    const startCell = page.locator(
      `[data-testid="calendar-cell"][data-date="${startDate}"]`,
    );
    const endCell = page.locator(`[data-testid="calendar-cell"][data-date="${endDate}"]`);
    await startCell.evaluate((element) => element.scrollIntoView({ block: 'center' }));
    const startBox = await startCell.boundingBox();
    const endBox = await endCell.boundingBox();
    if (!startBox || !endBox) throw new Error('Missing calendar cell geometry');

    await page.mouse.move(
      startBox.x + startBox.width / 2,
      startBox.y + startBox.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(
      endBox.x + endBox.width / 2,
      endBox.y + endBox.height / 2,
      { steps: 8 },
    );

    const draft = page.getByTestId('calendar-draft-task');
    await expect(draft).toBeVisible();
    await expect(draft).toHaveAttribute('data-date', startDate);
    await expect(draft).toHaveAttribute('data-end-date', endDate);
    // No prompt until the drag is released.
    await expect(page.getByTestId('calendar-quick-add')).toHaveCount(0);

    await page.mouse.up();
    const prompt = page.getByTestId('calendar-quick-add');
    await expect(prompt).toBeVisible();
    await expect(draft).toHaveAttribute('data-date', startDate);
    await expect(draft).toHaveAttribute('data-end-date', endDate);

    const input = prompt.getByLabel('Task title');
    await input.fill('Sprint planning #work');
    await expect(draft).toContainText('Sprint planning');

    await prompt.getByRole('button', { name: 'Add task' }).click();
    await expect(prompt).toHaveCount(0);
    await expect(page.getByTestId('calendar-draft-task')).toHaveCount(0);

    const createdChip = page
      .getByTestId('calendar-task')
      .filter({ hasText: 'Sprint planning' });
    await expect(createdChip).toBeVisible();
    await expect(createdChip).toHaveAttribute('data-date', startDate);
    await expect(createdChip).toHaveAttribute('data-end-date', endDate);
  });

  test.describe('mobile swipe actions', () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

    test('swipe down opens quick add and dragging left/right pages the tab carousel', async ({
      page,
    }) => {
      const root = page.locator('[data-swipe-root]');
      const surface = page.locator('[data-swipe-surface]');
      const track = page.locator('[data-carousel-track]');
      const downCue = page.locator('[data-swipe-cue="down"]');
      const nextSlide = page.locator('[data-carousel-slide="next"]');
      const prevSlide = page.locator('[data-carousel-slide="prev"]');

      await openFresh(page);

      // Horizontal tabs use a carousel, not action-preview cues.
      await expect(page.locator('.swipe-cue-layer .swipe-cue')).toHaveCount(1);
      await expect(page.locator('[data-swipe-cue="left"]')).toHaveCount(0);
      await expect(page.locator('[data-swipe-cue="right"]')).toHaveCount(0);

      // A short horizontal nudge follows the finger then springs back to the current tab.
      await swipeOnPage(page, 30, 0, async () => {
        const transform = await track.evaluate((el) => (el as HTMLElement).style.transform);
        expect(transform).toMatch(/translate3d\(-\d+\.?\d*px/);
        await expect(page.locator('[data-carousel-slide="current"] h1')).toContainText('Inbox');
      });
      await expect(page.getByRole('heading', { level: 1, name: 'Inbox' })).toBeVisible();
      await expect(nextSlide).toBeEmpty();
      await expect(prevSlide).toBeEmpty();

      // Swiping down follows the finger, lights up the add-task cue, then opens quick add.
      await swipeOnPage(page, 0, 140, async () => {
        await expect(root).toHaveAttribute('data-swipe-direction', 'down');
        await expect(root).toHaveAttribute('data-swipe-ready', 'true');
        const transform = await surface.evaluate((el) => (el as HTMLElement).style.transform);
        expect(transform).toContain('translate3d(0px');
        await expect(downCue).toContainText('Release to add task');
        await expect
          .poll(() => downCue.evaluate((el) => Number(getComputedStyle(el).opacity)))
          .toBeGreaterThan(0.5);
      });
      const quickAdd = page.getByTestId('quick-add');
      await expect(quickAdd).toBeVisible();
      await expect(page.getByLabel('Task title')).toBeFocused();
      await page.getByRole('button', { name: 'Close quick add' }).click();
      await expect(quickAdd).toHaveCount(0);

      // Dragging left moves the track one-to-one and brings the next tab in alongside it.
      await swipeOnPage(page, -110, 0, async () => {
        const transform = await track.evaluate((el) => (el as HTMLElement).style.transform);
        expect(transform).toMatch(/translate3d\(-\d+\.?\d*px/);
        await expect(nextSlide).toContainText('All tasks');
        await expect(root).not.toHaveAttribute('data-swipe-direction', /left|right/);
      });
      await expect(page.getByRole('heading', { level: 1, name: 'All tasks' })).toBeVisible();
      await expect(nextSlide).toBeEmpty();
      await swipeOnPage(page, -110, 0);
      await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();

      // Dragging right goes back, and wraps from Inbox to Completed.
      await swipeOnPage(page, 110, 0);
      await expect(page.getByRole('heading', { level: 1, name: 'All tasks' })).toBeVisible();
      await swipeOnPage(page, 110, 0);
      await expect(page.getByRole('heading', { level: 1, name: 'Inbox' })).toBeVisible();
      await swipeOnPage(page, 110, 0, async () => {
        await expect(prevSlide).toContainText('Insights');
      });
      await expect(page.getByRole('heading', { level: 1, name: 'Insights' })).toBeVisible();

      // Dragging left wraps forward from Insights to Inbox.
      await swipeOnPage(page, -110, 0);
      await expect(page.getByRole('heading', { level: 1, name: 'Inbox' })).toBeVisible();
    });

    test('rapid consecutive swipes stay responsive', async ({ page }) => {
      await openFresh(page);

      // Start the second swipe before the first transition has settled.
      await swipeOnPage(page, -110, 0);
      await swipeOnPage(page, -110, 0);
      await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();

      await swipeOnPage(page, 110, 0);
      await swipeOnPage(page, 110, 0);
      await expect(page.getByRole('heading', { level: 1, name: 'Inbox' })).toBeVisible();
    });
  });
});
