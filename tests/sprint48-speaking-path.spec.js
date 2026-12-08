'use strict';

const { test, expect } = require('@playwright/test');
const { ready, installTTS, stored, pathKey } = require('./helpers');
const practiceKey = 'hiszpanskiFrankaA1Practice39V1';

async function seedJourney(page, legacy = false) {
  return page.evaluate(({ pathKey, practiceKey, legacy }) => {
    const stages = frankaPath10.stages(1);
    const index = stages.findIndex(stage => stage.taskId === 'O3');
    const before = stages.slice(0, index);
    const path = {};
    const tasks = {};
    for (const stage of before) {
      if (stage.kind === 'speaking-practice') {
        const task = frankaS39.catalog.find(item => item.id === stage.taskId);
        tasks[task.id] = { count: 1, history: [{
          id: task.id, at: '2026-12-01T10:00:00Z', variant: 0,
          results: task.variants[0].map(item => ({ kind: item.kind, source: 'self', quality: 'independent' }))
        }] };
      } else {
        path[stage.id] = { done: true, date: '2026-12-01', ...(!legacy && { requiredSpeaking: true }) };
      }
    }
    // A counter by itself, without a finished attempt, grants no stage credit.
    tasks.O3 = { count: 2, history: [] };
    frankaStore.setItem(pathKey, JSON.stringify({ 1: path }));
    frankaStore.setItem(practiceKey, JSON.stringify({ schema: 1, tasks, pending: null }));
    return { previous: stages[index-1].id, next: stages[index+1].id, done: before.length };
  }, { pathKey, practiceKey, legacy });
}

for (const help of [false, true]) {
  test(`S48 — Opowiedz o sobie unlocks the next stage after saving ${help ? 'assisted' : 'independent'} speech`, async ({ page }) => {
    await installTTS(page, { autoEnd: true });
    await ready(page);
    const { next, done } = await seedJourney(page);
    await page.reload();
    await page.locator('[data-s15-view=progress]').click();
    await expect(page.locator('#s47StageCount')).toContainText('Ukończone etapy: '+done+' z ');
    await expect(page.locator('#s47Next')).toHaveText('Następny etap: Opowiedz o sobie');
    await page.locator('#s47OpenPath').click();
    const card = page.locator('[data-a1-practice=O3]');
    const successor = page.locator(`[data-journey-stage-id="${next}"]`);
    await expect(card).toContainText('Start');
    await expect(successor).toBeDisabled();
    await card.click();
    await page.getByRole('button', { name: 'Spróbuję sam →', exact: true }).click();
    await page.getByRole('button', { name: '🔊 Posłuchaj', exact: true }).click();
    await page.locator('.s39-choices button').nth(1).click();
    await page.getByRole('button', { name: 'Następne zadanie →' }).click();
    await page.getByRole('button', { name: help ? 'Potrzebuję wzoru' : 'Powiedziałem — porównaj', exact: true }).click();
    await page.getByRole('button', { name: '🔊 Posłuchaj wzoru', exact: true }).click();
    await page.locator('#s39Close').click();
    await expect(card).toContainText('Start');
    await expect(successor).toBeDisabled();

    await page.reload();
    await page.evaluate(() => frankaNav15_2.go('path'));
    await card.click();
    await page.getByRole('button', { name: help ? 'Potrzebowałem pomocy' : 'Odpowiedziałem sam', exact: true }).click();
    await page.getByRole('button', { name: 'Następne zadanie →' }).click();
    for (let index = 0; index < 3; index++) await page.locator(`[data-token-index="${index}"]`).click();
    await page.getByRole('button', { name: 'Sprawdź kolejność', exact: true }).click();
    await page.getByRole('button', { name: 'Zobacz podsumowanie →' }).click();
    const save = page.getByRole('button', { name: 'Zapisz i wróć do ścieżki', exact: true });
    await save.click();
    await expect(card).toContainText('Gotowe');
    await expect(successor).toBeEnabled();
    const history = (await stored(page, practiceKey)).tasks.O3.history;
    expect(history).toHaveLength(1);
    expect(history[0].results[1].quality).toBe(help ? 'help' : 'independent');

    const synced = await page.evaluate(key => {
      const shared = hf37LearningCore.shared({ [key]: frankaStore.getItem(key) });
      const stage = frankaPath10.stages(1).find(item => item.taskId === 'O3');
      return frankaPath10.completion(1, stage, {}, JSON.parse(shared[key]));
    }, practiceKey);
    expect(synced.done).toBe(true);
    await page.reload();
    await page.evaluate(() => frankaNav15_2.go('path'));
    await expect(card).toContainText('Gotowe');
    await expect(successor).toBeEnabled();
  });
}

test('S48 — a legacy unlocked successor remains accessible and practice stays unfinished', async ({ page }) => {
  await ready(page);
  const { previous, next } = await seedJourney(page, true);
  await page.reload();
  await page.evaluate(() => frankaNav15_2.go('path'));
  const card = page.locator('[data-a1-practice=O3]');
  await expect(card).toContainText('Start');
  await expect(page.locator(`[data-journey-stage-id="${next}"]`)).toBeEnabled();
  expect((await stored(page, pathKey))[1][previous].requiredSpeaking).toBeUndefined();
});
