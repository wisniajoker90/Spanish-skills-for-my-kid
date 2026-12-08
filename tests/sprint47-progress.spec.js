'use strict';

const { test, expect } = require('@playwright/test');
const { ready, stored, pathKey } = require('./helpers');

test('S47-A01 — mobile summary uses saved stage counts and shows one gallery', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await ready(page);
  const { total, saved, next } = await page.evaluate(key => {
    const stages = window.frankaPath10.stages(1);
    const saved = { 1: { [stages[0].id]: { done: true, date: '2026-12-01' }, 'finale-v1': { done: true, date: '2026-12-01' } } };
    window.frankaStore.setItem(key, JSON.stringify(saved));
    return { total: stages.length, saved, next: stages[1].title };
  }, pathKey);
  await page.reload();
  await page.locator('[data-s15-view=progress]').click();
  await expect(page.locator('#s47StageCount')).toHaveText(`Ukończone etapy: 2 z ${total}`);
  await expect(page.locator('#s47Next')).toHaveText('Następny etap: ' + next);
  await expect(page.locator('#points')).toBeVisible();
  await expect(page.locator('#s12Skills')).toBeHidden();
  await expect(page.getByText('Równowaga nauki', { exact: true })).not.toBeVisible();
  await page.getByText('🏅 Odznaki i puchary', { exact: true }).click();
  await expect(page.locator('#s14Showcase')).toHaveCount(1);
  await expect(page.locator('#s14Trophies').getByText('Zdobyty', { exact: true })).toHaveCount(1);
  await expect(page.locator('#s14Badges')).toContainText('Pierwsze kroki');
  await expect(page.locator('#hf24Collection')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await page.getByRole('button', { name: 'Przejdź do ścieżki', exact: true }).click();
  await expect(page.locator('#s10Steps')).toBeVisible();
  expect(await stored(page, pathKey)).toEqual(saved);
});

test('S47-A02 — activity, listening and speaking use the appropriate dated evidence', async ({ page }) => {
  await ready(page);
  await page.evaluate(() => {
    const write = (key, value) => window.frankaStore.setItem(key, JSON.stringify(value));
    const date = ago => { const day = new Date(); day.setDate(day.getDate() - ago); return day; };
    const recent = date(2), older = date(12), expired = date(32), future = date(-1);
    const day = value => value.toLocaleDateString('sv-SE');
    write('hiszpanskiFrankaInsights25V1', { events: [{ day: day(recent), kind: 'sentence', correct: true }] });
    write('hiszpanskiFrankaSprint6ProgressV1', { a1TransferHistory: [
      { id: 'check', time: recent.toISOString(), answers: [
        { type: 'listening', correct: true },
        { type: 'speaking', source: 'self', outcome: 'independent' },
        { type: 'speaking', source: 'parent-observation', outcome: 'help' }
      ] },
      { id: 'expired', time: expired.toISOString(), answers: [{ type: 'listening', correct: true }] },
      { id: 'future', time: future.toISOString(), answers: [{ type: 'listening', correct: true }] }
    ] });
    write('hiszpanskiFrankaA1Practice39V1', { tasks: { I1: { history: [
      { id: 'practice', at: older.toISOString(), results: [
        { kind: 'listen', correct: false },
        { kind: 'sentence-order', correct: true }
      ] }
    ] } } });
    write('hiszpanskiFrankaSmart23V1', { oralSessions: [
      { id: 'oral', at: older.getTime(), words: [{ result: 'help' }], dialogue: [] }
    ] });
  });
  await page.reload();
  await page.locator('#hf19Launcher').click();
  await page.locator('#hf193Parent').click();
  await page.locator('#hf192NewPin').fill('1234');
  await page.locator('#hf192RepeatPin').fill('1234');
  await page.locator('#hf192SetPin').click();
  const panel = page.locator('#hf25Panel');
  const count = label => panel.locator('.hf25-tile').filter({ hasText: label }).locator('strong');
  await expect(count('Aktywne dni · 7 dni')).toHaveText('1');
  await expect(count('Aktywne dni · 30 dni')).toHaveText('2');
  const week = panel.locator('details').filter({ hasText: 'Ostatnie 7 dni' });
  await week.locator('summary').click();
  await expect(week.getByText('1 z 1 poprawnych odpowiedzi')).toBeVisible();
  await expect(week.getByText('Samodzielnie: 1 · Z pomocą: 0')).toBeVisible();
  const month = panel.locator('details').filter({ hasText: 'Ostatnie 30 dni' });
  await month.locator('summary').click();
  await expect(month.getByText('1 z 2 poprawnych odpowiedzi')).toBeVisible();
  await expect(month.getByText('Samodzielnie: 1 · Z pomocą: 1')).toBeVisible();
});
