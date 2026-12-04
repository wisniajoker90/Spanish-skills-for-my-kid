'use strict';

const {test, expect} = require('@playwright/test');
const {ready, installTTS, stored, pathKey, progressKey} = require('./helpers');

const cards = [
  ['Esto es un tren', 'To jest pociąg'],
  ['Esto es un osito de peluche', 'To jest pluszowy miś'],
  ['Esto es una muñeca', 'To jest lalka'],
  ['un coche', 'samochód'],
  ['un regalo', 'prezent'],
  ['un árbol de Navidad', 'choinka'],
  ['un reno', 'renifer'],
  ['Papá Noel', 'Święty Mikołaj'],
];

test('Invierno — the supplied cards are available once in the school pool and in two interleaved lessons', async ({page}) => {
  await ready(page);
  const snapshot = await page.evaluate(() => ({
    stages: frankaPath10.stages(2),
    otherSeasons: [1, 3, 4].flatMap(season => frankaPath10.stages(season)),
    school: frankaSeasons8.school[2],
    flashcards: units[2].cards,
  }));
  const lessons = snapshot.stages.filter(stage => stage.id.startsWith('school:invierno-navidad-'));
  expect(lessons.map(lesson => lesson.raw.length)).toEqual([4, 4]);
  expect(lessons.flatMap(lesson => lesson.raw.map(card => card.slice(1)))).toEqual(cards);
  expect(lessons.every(lesson => lesson.kind === 'school')).toBe(true);
  for (const [word, meaning] of cards) {
    for (const pool of [snapshot.school, snapshot.flashcards]) {
      expect(pool.filter(card => card[1] === word).map(card => card[2])).toEqual([meaning]);
    }
  }
  expect(snapshot.stages.indexOf(lessons[0])).toBeGreaterThan(0);
  expect(snapshot.stages.indexOf(lessons[1])).toBeLessThan(snapshot.stages.findIndex(stage => stage.kind === 'sentence'));
  expect(snapshot.otherSeasons.some(stage => stage.id.includes('invierno-navidad'))).toBe(false);
});

test('Invierno — the Christmas previews speak Spanish and leave progress untouched', async ({page}) => {
  await installTTS(page, {autoEnd:true});
  await ready(page);
  await page.evaluate(() => {
    const season = document.getElementById('uxUnit');
    season.value = '2';
    season.dispatchEvent(new Event('change'));
    frankaNav15_2.go('path');
  });
  const before = await Promise.all([pathKey, progressKey].map(key => stored(page, key)));
  for (const name of ['Zabawki', 'Boże Narodzenie']) {
    await page.getByRole('button', {name:'Podejrzyj: '+name, exact:true}).click();
    const lesson = page.locator('#s10Lesson');
    await expect(lesson).toBeVisible();
    for (let i=0; i<4; i++) {
      const phrase = await lesson.locator('.s10-question').textContent();
      const meaning = cards.find(card => card[0] === phrase)[1];
      await lesson.getByRole('button', {name:'Posłuchaj'}).click();
      expect(await page.evaluate(() => __ttsTest.calls.at(-1).text)).toBe(phrase);
      await lesson.getByRole('button', {name:'Spróbuję odpowiedzieć'}).click();
      await lesson.getByRole('button', {name:meaning, exact:true}).click();
      await lesson.getByRole('button', {name:i===3 ? /Zakończ etap/ : /Następne pytanie/}).click();
    }
    await expect(lesson).toContainText('4/4');
    await lesson.getByRole('button', {name:/Wróć do ścieżki/}).click();
  }
  expect(await Promise.all([pathKey, progressKey].map(key => stored(page, key)))).toEqual(before);
});
