import { chromium } from '@playwright/test';
const BASE = 'http://localhost:4173/tasks-ui/';
const OUT = '/tmp/opencode';
function iso(d) { return d.toISOString().slice(0, 10); }
function addDays(s, n) { const d = new Date(`${s}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return iso(d); }
const now = new Date();
const today = iso(now);
const stamp = now.toISOString();
function task(id, title, order, status) {
  return { id, title, description: '', tags: ['habits'], dueDate: today, endDate: null, parentId: null, status, completedAt: status === 'done' ? stamp : null, recurrence: null, createdAt: stamp, updatedAt: stamp, order };
}
function pattern(days, fn) { const dates = []; for (let i = 0; i < days; i += 1) { if (fn(i)) dates.push(addDays(today, -i)); } return dates.sort(); }
const data = {
  version: 3,
  tasks: [
    task('habit-water', 'Drink 8 glasses of water', 40, 'done'),
    task('habit-meditate', 'Meditate for 10 minutes', 30, 'doing'),
    task('habit-read', 'Read 20 pages', 20, 'doing'),
    task('habit-walk', 'Morning walk', 10, 'todo'),
  ],
  tagColors: {},
  habitCompletions: {
    'habit-water': pattern(140, (i) => i < 21 || (i > 30 && (i * 7) % 11 < 8)),
    'habit-meditate': pattern(140, (i) => (i >= 1 && i <= 9) || (i > 14 && (i * 5) % 9 < 6)),
    'habit-read': pattern(140, (i) => [1, 2, 4, 6, 8, 11, 13, 17, 19, 22].includes(i) || (i > 25 && (i * 3) % 8 < 5)),
  },
};
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(BASE);
await page.waitForSelector('[data-testid="sidebar"]');
await page.waitForTimeout(300);
await page.evaluate(async (seed) => {
  await new Promise((resolve, reject) => {
    const request = indexedDB.open('tasks-ui', 1);
    request.onupgradeneeded = () => { if (!request.result.objectStoreNames.contains('state')) request.result.createObjectStore('state'); };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction('state', 'readwrite');
      tx.objectStore('state').put(seed, 'app-data');
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => reject(tx.error);
    };
  });
}, data);
await page.evaluate(() => { window.location.hash = '#/habits'; });
await page.reload();
await page.waitForSelector('[data-testid="habits-view"]');
await page.waitForTimeout(300);
await page.click('[data-testid="habit-tab-monthly"]');
await page.waitForTimeout(350);
await page.screenshot({ path: `${OUT}/habits-monthly-fit.png` });
const info = await page.evaluate(() => {
  const cards = [...document.querySelectorAll('[data-testid="habit-card"]')];
  return cards.map((card) => {
    const cr = card.getBoundingClientRect();
    const cells = [...card.querySelectorAll('[data-testid="habit-heatmap-cell"]')];
    const xs = cells.map((el) => el.getBoundingClientRect());
    const minX = Math.min(...xs.map((r) => r.left));
    const maxX = Math.max(...xs.map((r) => r.right));
    const timeline = card.querySelector('[data-testid="habit-timeline-monthly"]').getBoundingClientRect();
    return {
      card: { x: Math.round(cr.left), width: Math.round(cr.width), height: Math.round(cr.height) },
      heatmap: { x: Math.round(minX), width: Math.round(maxX - minX) },
      timelineWidth: Math.round(timeline.width),
      cells: cells.length,
      square: xs.every((r) => Math.abs(r.width - r.height) <= 1),
    };
  });
});
console.log(JSON.stringify(info, null, 2));
console.log('errors', JSON.stringify(errors));
await browser.close();
