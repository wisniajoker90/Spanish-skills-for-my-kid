'use strict';

const {test, expect} = require('@playwright/test');
const {ready, installTTS, stored, pathKey, progressKey} = require('./helpers');

const cards = [
  ['Esto es un tren', 'To jest pociąg'],
  ['Esto es un osito de peluche', 'To jest pluszowy miś'],
  ['Esto es una muñeca', 'To jest lalka'],
  ['Estos son unos bloques', 'To są klocki'],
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
  expect(lessons.map(lesson => lesson.raw.length)).toEqual([5, 4]);
  expect(lessons.flatMap(lesson => lesson.raw.map(card => card.slice(1)))).toEqual(cards);
  expect(lessons.every(lesson => lesson.kind === 'school')).toBe(true);
  for (const [word, meaning] of cards) {
    for (const pool of [snapshot.school, snapshot.flashcards]) {
      expect(pool.filter(card => card[1] === word).map(card => card[2])).toEqual([meaning]);
    }
  }
  const positions = lessons.map(lesson => snapshot.stages.indexOf(lesson));
  const progress = positions.map(position => position / (snapshot.stages.length - 1));
  expect(positions[1] - positions[0]).toBeGreaterThan(1);
  expect(progress[0]).toBeGreaterThanOrEqual(0.5);
  expect(progress[1]).toBeLessThanOrEqual(0.7);
  expect(Math.abs((progress[0] + progress[1]) / 2 - 0.6)).toBeLessThan(0.03);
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
  for (const [name, total] of [['Zabawki', 5], ['Boże Narodzenie', 4]]) {
    await page.getByRole('button', {name:'Podejrzyj: '+name, exact:true}).click();
    const lesson = page.locator('#s10Lesson');
    await expect(lesson).toBeVisible();
    for (let i=0; i<total; i++) {
      const phrase = await lesson.locator('.s10-question').textContent();
      const meaning = cards.find(card => card[0] === phrase)[1];
      await lesson.getByRole('button', {name:'Posłuchaj'}).click();
      expect(await page.evaluate(() => __ttsTest.calls.at(-1).text)).toBe(phrase);
      await lesson.getByRole('button', {name:'Spróbuję odpowiedzieć'}).click();
      await lesson.getByRole('button', {name:meaning, exact:true}).click();
      await lesson.getByRole('button', {name:i===total-1 ? /Zakończ etap/ : /Następne pytanie/}).click();
    }
    await expect(lesson).toContainText(total+'/'+total);
    await lesson.getByRole('button', {name:/Wróć do ścieżki/}).click();
  }
  expect(await Promise.all([pathKey, progressKey].map(key => stored(page, key)))).toEqual(before);
});
