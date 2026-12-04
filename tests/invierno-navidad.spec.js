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

test('Invierno — both Memory games pair the new cards with meaningful pictures', async ({page}) => {
  await installTTS(page, {autoEnd:true});
  await ready(page);
  await page.evaluate(() => {
    const season = document.getElementById('uxUnit');
    season.value = '2';
    season.dispatchEvent(new Event('change'));
    frankaNav15_2.go('games');
    document.getElementById('epicUnit').value = '2';
  });
  const board = page.locator('#epicContent .epic-card');
  async function pickLastFirst(game) {
    await page.evaluate(game => {
      let first = true;
      const random = Math.random;
      Math.random = () => {
        if (!first) return 0.999999;
        first = false;
        return 0;
      };
      try {
        document.querySelector('[data-epic="'+game+'"]').click();
      } finally {
        Math.random = random;
      }
    },game);
    await board.nth(0).click();
    await board.nth(1).click();
    await expect(board.nth(0)).toHaveClass(/done/);
    await expect(board.nth(1)).toHaveClass(/done/);
  }
  await pickLastFirst('memory');
  await expect(board.nth(0)).toHaveText('Papá Noel');
  await expect(board.nth(1).getByRole('img', {name:'Rysunek: Święty Mikołaj'})).toHaveText('🎅');
  await page.locator('#epicExit').click();
  await pickLastFirst('sentence-memory');
  await expect(board.nth(0)).toHaveText('🎅');
  await expect(board.nth(1)).toHaveText('Veo a Papá Noel.');
});

test('Invierno — the school checkpoint includes both topics and its retry keeps new mistakes', async ({page}) => {
  await installTTS(page, {autoEnd:true});
  await ready(page);
  await page.evaluate(() => {
    const season = document.getElementById('uxUnit');
    season.value = '2';
    season.dispatchEvent(new Event('change'));
    Math.random = () => 0.999999;
    document.getElementById('s6SchoolStart').click();
  });
  const panel = page.locator('#s6TestingPanel');
  const found = [];
  for (let i=0; i<15; i++) {
    await expect(panel).toContainText('Pytanie '+(i+1)+' z 15');
    if (await panel.getByText(/fiszki Quizlet/).count()) {
      if (i%3===1) await panel.getByRole('button', {name:/Odtwórz słowo/}).click();
      found.push(i%3===1
        ? await page.evaluate(() => __ttsTest.calls.at(-1).text)
        : await panel.locator('.epic-prompt').textContent());
    }
    await panel.locator('.s6-answers button').first().click();
    await panel.locator('#s6TestActions button').last().click();
  }
  expect(found).toEqual(['To jest pociąg','Esto es un osito de peluche','un regalo','choinka']);
  await panel.getByRole('button', {name:/Poćwicz błędne odpowiedzi/}).click();
  await expect(panel.getByText(/Pytanie 1 z/)).toBeVisible();
  expect(await page.evaluate(() => {
    const tries = JSON.parse(frankaStore.getItem('hiszpanskiFrankaSprint6ProgressV1')).school[2].history;
    return tries[0].incorrect;
  })).toEqual(expect.arrayContaining(['Esto es un tren','un regalo']));
});

test('Invierno — the finale mixes old and new vocabulary and preserves an existing completion', async ({page}) => {
  await ready(page);
  await page.evaluate(pathKey => {
    frankaStore.setItem(pathKey,JSON.stringify({2:{'finale-v1':{done:true,correct:16,total:16}}}));
  },pathKey);
  await page.reload();
  await page.evaluate(() => {
    const season = document.getElementById('uxUnit');
    season.value = '2';
    season.dispatchEvent(new Event('change'));
    frankaNav15_2.go('path');
    Math.random = () => 0.999999;
  });
  const steps = page.locator('#s10Steps');
  await steps.getByRole('button', {name:/Pokaż wszystkie etapy/}).click();
  const finale = steps.locator('[data-journey-stage-id="finale-v1"]');
  await expect(finale).toContainText('Gotowe');
  await finale.click();
  const modal = page.locator('#s10Lesson');
  const words = [];
  for (let i=0; i<16; i++) {
    await expect(modal.locator('#s10LessonHeading')).toContainText((i+1)+'/16');
    words.push(await modal.locator('.s10-question').textContent());
    await modal.getByRole('button', {name:'Spróbuję odpowiedzieć'}).click();
    await modal.locator('.s10-answer-grid button').first().click();
    await modal.getByRole('button', {name:i===15?/Zakończ etap/:/Następne pytanie/}).click();
  }
  expect(words).toEqual(expect.arrayContaining([
    'Invierno','Esto es un tren','Esto es un osito de peluche','un regalo','un árbol de Navidad',
  ]));
  expect((await stored(page,pathKey))[2]['finale-v1'].done).toBe(true);
});
