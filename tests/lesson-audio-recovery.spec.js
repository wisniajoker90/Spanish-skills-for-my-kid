'use strict';

const { test, expect } = require('@playwright/test');
const { ready, installTTS } = require('./helpers');

test('An idle synthesizer receives speech directly from both lesson buttons', async ({ page }) => {
  await installTTS(page, { autoEnd: true });
  await ready(page);
  await page.evaluate(() => {
    const synth = window.__ttsTest;
    const speak = synth.speak.bind(synth);
    synth.speak = utterance => {
      if (synth.cancellations === 0) speak(utterance);
    };
    frankaNav15_2.go('path');
  });
  await page.locator('#s10Steps .s10-step').first().click();
  await page.locator('#s10LessonBody .epic-listen').click();
  await expect.poll(() => page.evaluate(() => __ttsTest.calls.length)).toBe(1);
  await page.locator('#s10LessonClose').click();
  await page.evaluate(() => frankaS39.open('O1', true));
  await page.getByRole('button', { name: 'Posłuchaj: ¿Cómo te llamas?', exact: true }).click();
  await expect.poll(() => page.evaluate(() => __ttsTest.calls.at(-1)?.text)).toBe('¿Cómo te llamas?');
});

test('The A1 lesson falls back to the default voice and reports a subsequent failure', async ({ page }) => {
  await installTTS(page);
  await ready(page);
  await page.evaluate(() => {
    window.voiceAttempts = [];
    __ttsTest.speak = utterance => {
      voiceAttempts.push(utterance.voice?.name || 'default');
      queueMicrotask(() => utterance.onerror({error:'voice-unavailable'}));
    };
    frankaS39.open('O2', true);
  });
  await page.getByRole('button', { name: 'Spróbuję sam →', exact: true }).click();
  await page.getByRole('button', { name: '🔊 Posłuchaj', exact: true }).click();
  await expect(page.locator('#s39Status')).toContainText('Nie udało się odtworzyć dźwięku');
  await expect(page.locator('.s39-choices button').first()).toBeDisabled();
  expect(await page.evaluate(() => voiceAttempts)).toEqual(['Spanish test voice', 'default']);
  expect(await page.evaluate(() => hf27bAudio.owner)).toBeNull();
});

test('A silent engine is retried and releases the lesson audio owner', async ({ page }) => {
  await installTTS(page);
  await page.clock.install();
  await ready(page);
  await page.evaluate(() => frankaS39.open('O1', true));
  await page.getByRole('button', { name: 'Posłuchaj: ¿Cómo te llamas?', exact: true }).click();
  await page.clock.runFor(7200);
  await expect(page.locator('#s39Status')).toContainText('Nie udało się odtworzyć dźwięku');
  expect(await page.evaluate(() => ({
    attempts: __ttsTest.calls.map(call => call.text), owner: hf27bAudio.owner
  }))).toEqual({ attempts: ['¿Cómo te llamas?', '¿Cómo te llamas?'], owner: null });
});
