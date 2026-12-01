'use strict';

const {test, expect} = require('@playwright/test');
const {ready, installTTS, stored, pathKey, progressKey} = require('./helpers');

const key = 'hiszpanskiFrankaA1Practice39V1';

async function seasonPath(page, season) {
  await page.evaluate(season => {
    const select = document.getElementById('uxUnit');
    select.value = String(season);
    select.dispatchEvent(new Event('change'));
    frankaNav15_2.go('path');
  }, season);
}

test('S44 — one optional card between sentences and dialogue in each season', async ({page}) => {
  await ready(page);
  for (const season of [1, 2, 3, 4]) {
    await seasonPath(page, season);
    await page.getByRole('button', {name: /Pokaż wszystkie etapy/}).click();
    const card = page.locator('[data-reaction-practice]');
    await expect(card).toHaveCount(1);
    await expect(card).toBeDisabled();
    const neighbors = await card.evaluate(button => [
      button.previousElementSibling.dataset.journeyStageId,
      button.nextElementSibling.dataset.journeyStageId,
    ]);
    const stages = await page.evaluate(season => frankaPath10.stages(season), season);
    expect(neighbors).toEqual(['sentence', 'dialogue'].map(kind => stages.find(s => s.kind === kind).id));
  }
  expect(await stored(page, pathKey)).toBeNull();
});

test('S44 — each activity plays Spanish, gives feedback and reveals the oral model after a response', async ({page}) => {
  await installTTS(page, {autoEnd:true});
  await ready(page);
  for (const season of [1, 2, 3, 4]) {
    await seasonPath(page, season);
    const before = await Promise.all([key, pathKey, progressKey].map(k => stored(page, k)));
    await page.getByRole('button', {name: /TEST · Rozumiem i reaguję/}).click();
    const modal = page.locator('#s39Panel');
    const choices = modal.locator('.s39-choices button');
    await expect(choices.first()).toBeDisabled();
    await modal.getByRole('button', {name: '🔊 Posłuchaj', exact: true}).click();
    await modal.getByRole('button', {name: '🔊 Posłuchaj jeszcze raz', exact: true}).click();
    expect(await page.evaluate(() => __ttsTest.calls.at(-1).lang)).toBe('es-ES');
    if (season === 4) {
      await expect(choices).toHaveText(['🏖️ Plaża, 10:00','🏊 Basen, 11:00','🏊 Basen, 10:00']);
    }
    await choices.nth([1, 2, 1, 2][season - 1]).click();
    await expect(modal.locator('.s39-feedback')).toContainText('Zgadza się');
    await modal.getByRole('button', {name: 'Następne zadanie →'}).click();
    await expect(modal.locator('.s39-model')).toHaveCount(0);
    await expect(modal.locator('input,textarea,[contenteditable="true"]')).toHaveCount(0);
    const compare = modal.getByRole('button', {name: 'Powiedziałem — porównaj'});
    if (season !== 3) {
      await expect(compare).toBeDisabled();
      await modal.getByRole('button', {name: '🔊 Posłuchaj', exact: true}).click();
    }
    await compare.click();
    await modal.getByRole('button', {name: '🔊 Posłuchaj wzoru'}).click();
    await modal.getByRole('button', {name: season === 4 ? 'Z pomocą' : 'Odpowiedziałem sam', exact: true}).click();
    await modal.getByRole('button', {name: 'Zobacz podsumowanie →'}).click();
    await expect(modal).toContainText('Słuchanie: 1/1');
    await modal.getByRole('button', {name: 'Wróć do ścieżki', exact: true}).click();
    await expect(modal).toBeHidden();
    expect(await Promise.all([key, pathKey, progressKey].map(k => stored(page, k)))).toEqual(before);
  }
});

test('S44 — real practice resumes without replacing an older draft or changing path credit', async ({page}) => {
  await installTTS(page, {autoEnd:true});
  await ready(page);
  await page.evaluate(() => {
    frankaS39.open('O1');
    frankaS39.close();
    const stages = frankaPath10.stages(1);
    const sentence = stages.find(s => s.kind === 'sentence');
    frankaStore.setItem('hiszpanskiFrankaPath10V2', JSON.stringify({1:{[sentence.id]:{done:true}}}));
  });
  await page.reload();
  await seasonPath(page, 1);
  const card = page.locator('[data-reaction-practice]');
  const reveal = page.getByRole('button', {name: /Pokaż wszystkie etapy/});
  if (!(await card.count())) await reveal.click();
  const before = await stored(page, pathKey);
  const oldDraft = (await stored(page, key)).pending;
  await card.click();
  await page.getByRole('button', {name: '🔊 Posłuchaj', exact: true}).click();
  await page.locator('.s39-choices button').nth(1).click();
  await page.getByRole('button', {name: 'Następne zadanie →'}).click();
  await page.reload();
  await seasonPath(page, 1);
  if (!(await card.count())) await reveal.click();
  await card.click();
  const modal = page.locator('#s39Panel');
  await expect(modal).toContainText('Zadanie 2 z 2');
  await modal.getByRole('button', {name: '🔊 Posłuchaj', exact: true}).click();
  await modal.getByRole('button', {name: 'Powiedziałem — porównaj'}).click();
  await modal.getByRole('button', {name: 'Z pomocą', exact: true}).click();
  await modal.getByRole('button', {name: 'Zobacz podsumowanie →'}).click();
  await modal.getByRole('button', {name: 'Zapisz i wróć do ścieżki'}).click();
  await expect(card).toBeFocused();
  const record = await stored(page, key);
  expect(record.pending).toEqual(oldDraft);
  expect(record.reactionPending).toBeNull();
  expect(record.tasks['reaction-otono'].history[0].results).toMatchObject([
    {kind:'listen', correct:true},
    {kind:'oral', source:'self', quality:'help'},
  ]);
  expect(await stored(page, pathKey)).toEqual(before);
});
