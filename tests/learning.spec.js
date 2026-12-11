'use strict';
const { test, expect } = require('@playwright/test');
const { ready, stored, missionKey, pathKey, progressKey } = require('./helpers');

async function openFirstLesson(page) {
  await page.evaluate(() => document.querySelector('#s10Steps button.s10-step:not([disabled])').click());
  await expect(page.locator('#s10Lesson')).toBeVisible();
}

async function chooseLessonAnswer(page, correct) {
  await page.locator('#s10LessonBody button').filter({ hasText: 'Spróbuję odpowiedzieć' }).click();
  const answer = await page.evaluate(() => {
    const q = document.querySelector('#s10LessonBody .s10-question')?.textContent;
    const stage = window.frankaPath10.stages(Number(document.querySelector('#uxUnit').value))[0];
    const card = stage.raw.find(c => c[1] === q);
    return card?.[2];
  });
  expect(answer, 'Lesson question should match the current stage').toBeTruthy();
  const grid = page.locator('#s10LessonBody .s10-answer-grid');
  const options = grid.getByRole('button');
  if (correct) {
    await grid.getByRole('button', { name: answer, exact: true }).click();
  } else {
    const wrong = (await options.allTextContents()).find(x => x.trim() !== answer);
    expect(wrong).toBeTruthy();
    await grid.getByRole('button', { name: wrong.trim(), exact: true }).click();
  }
  return answer;
}

test('L01 — journey presents a stable sequence with locked future stages', async ({ page }) => {
  await ready(page);
  const info = await page.evaluate(() => ({
    stages: window.frankaPath10.stages(1).map(x => ({ kind: x.kind, id: x.id })),
    buttons: [...document.querySelectorAll('#s10Steps button.s10-step')].map(b => ({ disabled: b.disabled, id: b.dataset.journeyStageId }))
  }));
  expect(info.stages.length).toBeGreaterThan(2);
  expect(info.stages[0].kind).toBe('school');
  expect(info.buttons[0]).toMatchObject({ disabled: false, id: info.stages[0].id });
  expect(info.buttons[1].disabled).toBe(true);
  expect(new Set(info.stages.map(x => x.id)).size).toBe(info.stages.length);
});

test('L02 — correct answer records mastery once', async ({ page }) => {
  await ready(page);
  await openFirstLesson(page);
  await chooseLessonAnswer(page, true);
  const data = await stored(page, progressKey);
  expect(data?.mastery).toBeTruthy();
  const attempts = Object.values(data.mastery).reduce((n, v) => n + (Number(v.right) || 0) + (Number(v.wrong) || 0), 0);
  expect(attempts).toBe(1);
  await expect(page.locator('#s10LessonFeedback')).toContainText('Świetnie');
});

test('L03 — completing a lesson unlocks the next stage after reload', async ({ page }) => {
  await ready(page);
  const id = await page.evaluate(() => window.frankaPath10.stages(1)[0].id);
  await openFirstLesson(page);
  const count = await page.evaluate(() => window.frankaPath10.stages(1)[0].raw.length);
  for (let i = 0; i < count; i++) {
    await chooseLessonAnswer(page, true);
    await page.locator('#s10LessonBody button.epic-primary').last().click();
  }
  await expect(page.locator('#s10LessonBody')).toContainText('Etap zaliczony');
  expect((await stored(page, pathKey))?.['1']?.[id]?.done).toBe(true);
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!window.frankaPath10)).toBe(true);
  const buttons = await page.evaluate(() => [...document.querySelectorAll('#s10Steps button.s10-step')].slice(0,2).map(x => x.disabled));
  expect(buttons).toEqual([false, false]);
});

test('L04 — unsuccessful lesson does not unlock the next stage', async ({ page }) => {
  await ready(page);
  await openFirstLesson(page);
  const count = await page.evaluate(() => window.frankaPath10.stages(1)[0].raw.length);
  for (let i = 0; i < count; i++) {
    await chooseLessonAnswer(page, false);
    await page.locator('#s10LessonBody button.epic-primary').last().click();
  }
  await expect(page.locator('#s10LessonBody')).toContainText('Poćwiczmy jeszcze trochę');
  const result = await page.evaluate(() => ({
    nextDisabled: document.querySelectorAll('#s10Steps button.s10-step')[1].disabled,
    progress: document.querySelector('#s10PathProgress').textContent
  }));
  expect(result.nextDisabled).toBe(true);
  expect(result.progress).toMatch(/^0\//);
});

test('L05 — path completion belongs to the chosen season', async ({ page }) => {
  await ready(page);
  const id = await page.evaluate(() => window.frankaPath10.stages(1)[0].id);
  await page.evaluate(({ key, id }) => window.frankaStore.setItem(key, JSON.stringify({ 1: { [id]: { done: true, date: '2026-11-12' } } })), { key: pathKey, id });
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!window.frankaPath10)).toBe(true);
  await expect(page.locator('#s10PathProgress')).toContainText('1/');
  // The select is intentionally hidden in the current UI. Use the same programmatic
  // value update + change event that the visible season buttons use in the application.
  await page.evaluate(() => {
    const season = document.querySelector('#uxUnit');
    season.value = '2';
    season.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await expect(page.locator('#uxUnit')).toHaveValue('2');
  await expect(page.locator('#s10PathProgress')).toContainText('0/');
  await page.evaluate(() => {
    const season = document.querySelector('#uxUnit');
    season.value = '1';
    season.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await expect(page.locator('#uxUnit')).toHaveValue('1');
  await expect(page.locator('#s10PathProgress')).toContainText('1/');
});

test('L06 — daily mission starts with ten items and four stages', async ({ page }) => {
  await ready(page);
  await expect(page.locator('#hf201Shade')).toBeAttached();
  await page.evaluate(() => window.hfDailyMission20.start());
  const s = await stored(page, missionKey);
  expect(s).toMatchObject({ schema: 1, profileId: 'franek', stage: 0, step: 0, attempts: 0, completed: false });
  expect(s.items).toHaveLength(10);
  await expect(page.locator('#hf201Shade')).toHaveClass(/hf201-visible/);
  await expect(page.locator('#hf201Step')).toContainText('1/4');
});

test('L07 — daily answer counted once and resumes at next question', async ({ page }) => {
  await ready(page);
  await expect(page.locator('#hf201Shade')).toBeAttached();
  await page.evaluate(() => window.hfDailyMission20.start());
  const mission = await stored(page, missionKey);
  expect(mission.adaptive).toBe(51);
  const item = mission.items[0];
  const content = page.locator('#hf201Content');
  const actions = page.locator('#hf201Actions');
  await expect(content.getByRole('heading', { name: item.pl, exact: true })).toBeVisible();
  await expect(content.locator('.s51-answer')).toHaveCount(0);
  await expect(content.locator('.hf201-choices')).toHaveCount(0);
  const reveal = actions.getByRole('button', { name: 'Sprawdź odpowiedź', exact: true });
  await reveal.click();
  await expect(content.locator('.s51-answer')).toHaveText(item.es);
  const recall = actions.getByRole('button', { name: 'Pamiętam', exact: true });
  const help = actions.getByRole('button', { name: 'Jeszcze ćwiczę', exact: true });
  await expect(help).toBeVisible();
  const before = await stored(page, progressKey);
  const key = await page.evaluate(x => trainingKey(x.u, x.es), item);
  const beforeEvidence = Object.keys(before?.adaptive51?.[key] || {}).length;
  // Dispatch a second click on the original control even after it is detached.
  // This checks the pending guard rather than relying only on UI removal.
  await recall.evaluate(button => { button.click(); button.click(); });
  const first = await stored(page, missionKey);
  expect(first).toMatchObject({ attempts: 1, correct: 1, pending: true, stage: 0, step: 0 });
  await expect(recall).toHaveCount(0);
  await expect(help).toHaveCount(0);
  const after = await stored(page, progressKey);
  const evidence = Object.values(after.adaptive51[key]);
  expect(evidence).toHaveLength(beforeEvidence + 1);
  expect(evidence).toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'recall', ok: true })]));
  expect(after.mastery[key].right).toBe((before?.mastery?.[key]?.right || 0) + 1);
  expect(after.quizTotal).toBe((before?.quizTotal || 0) + 1);
  await page.locator('#hf201Close').click();
  await expect.poll(async () => (await stored(page, missionKey)).step).toBe(1);
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!window.hfDailyMission20 && !!document.querySelector('#hf201Shade'))).toBe(true);
  await page.evaluate(() => window.hfDailyMission20.start());
  const resumed = await stored(page, missionKey);
  expect(resumed).toMatchObject({ attempts: 1, correct: 1, pending: false, step: 1, stage: 0 });
  expect(resumed.items).toEqual(mission.items);
  await expect(content.getByRole('heading', { name: mission.items[1].pl, exact: true })).toBeVisible();
  await expect(content.locator('.s51-answer')).toHaveCount(0);
  expect((await stored(page, progressKey)).adaptive51[key]).toEqual(after.adaptive51[key]);
});
