'use strict';
const {test,expect}=require('@playwright/test');
const {ready,installTTS,progressKey}=require('./helpers');
const reviewKey='hiszpanskiFrankaSmart23V1';
async function seed(page){
 await page.addInitScript(({key})=>{
  const storage=localStorage;
  if(storage.getItem('s42TestSeed'))return;
  storage.setItem('s42TestSeed','1');
  storage.setItem('hf18:p:franek:'+key,JSON.stringify({points:108,mastery:Object.fromEntries(
   ['manzana','pera','uvas','hojas','árbol','calabaza','aguacate'].map(word=>['1|'+word,{right:1,wrong:2,due:1}])
  )}));
 },{key:progressKey});
}
test('oral review gives a model after a choice and records six words and two spoken turns without points',async({page})=>{
 await installTTS(page,{autoEnd:true});await seed(page);await ready(page);
 await page.setViewportSize({width:320,height:640});
 const launcher=page.locator('#hf23Start');
 await expect(page.locator('#hf23Home button').filter({hasText:'Pamiętam i mówię'})).toHaveCount(0);
 await launcher.click();
 const classic=page.locator('#hf23Modal');
 const next=classic.getByRole('button',{name:'Dalej: Pamiętam i mówię'});
 for(let i=0;i<10&&!await next.isVisible();i++){
  await classic.locator('.hf23-options button').first().click();
  await classic.locator('#hf23Next').click();
 }
 await expect(next).toBeVisible();
 const pointsBefore=await page.evaluate(key=>JSON.parse(frankaStore.getItem(key)).points,progressKey);
 await next.click();
 const modal=page.getByRole('dialog',{name:'Pamiętam i mówię'});
 await expect(modal.locator('.s42-model')).toHaveCount(0);
 await expect(modal.locator('input,textarea')).toHaveCount(0);
 await modal.getByRole('button',{name:'Potrzebuję wzoru'}).click();
 await expect(modal.locator('.s42-model')).toBeVisible();
 await expect(modal.getByRole('button',{name:'Powiedziałem sam',exact:true})).toHaveCount(0);
 await modal.getByRole('button',{name:'Posłuchaj wzoru'}).click();
 await expect.poll(()=>page.evaluate(()=>__ttsTest.calls.at(-1)?.lang)).toBe('es-ES');
 await modal.getByRole('button',{name:'Z pomocą',exact:true}).click();
 await modal.getByRole('button',{name:'Zamknij powtórkę'}).click();
 await expect(launcher).toBeFocused();
 await page.reload();await launcher.click();
 await expect(modal.locator('#s42Counter')).toHaveText('Słówko 2 z 6');
 for(let i=1;i<8;i++){
  if(i>=6)await expect(modal.locator('#s42Counter')).toHaveText('Rozmowa · '+(i-5)+' z 2');
  await modal.getByRole('button',{name:'Powiedziałem — pokaż wzór'}).click();
  await modal.getByRole('button',{name:'Powiedziałem sam',exact:true}).click();
 }
 await expect(modal.getByText('Powtórka zakończona')).toBeVisible();
 const result=await page.evaluate(({key,points})=>({review:JSON.parse(frankaStore.getItem(key)),points:JSON.parse(frankaStore.getItem(points)).points}),{key:reviewKey,points:progressKey});
 expect(result.review.oralPartial).toBeUndefined();
 expect(result.review.oralSessions).toHaveLength(1);
 expect(result.review.oralSessions[0].words).toHaveLength(6);
 expect(result.review.oralSessions[0].words[0].result).toBe('help');
 expect(result.review.oralSessions[0].dialogue).toHaveLength(2);
 expect(result.points).toBe(pointsBefore);
 expect(result.review.sessions).toHaveLength(1);
 await modal.getByRole('button',{name:'Zakończ i wróć'}).click();
 await Promise.all([page.waitForEvent('load'),page.evaluate(()=>hfProfiles19.createProfile('Inny uczeń','🐼'))]);
 expect(await page.evaluate(key=>frankaStore.getItem(key),reviewKey)).toBeNull();
 await Promise.all([page.waitForEvent('load'),page.evaluate(()=>hfProfiles19.switchTo('franek'))]);
 expect(await page.evaluate(key=>JSON.parse(frankaStore.getItem(key)).oralSessions.length,reviewKey)).toBe(1);
});
test('assisted answers return sooner and only immutable completed sessions sync',async({page})=>{
 await seed(page);await ready(page);
 const x=await page.evaluate(key=>{
  const now=Date.now(),oneDay=86400000;
  const session={id:'a',at:now-oneDay,words:[{key:'1|uvas',result:'help'},{key:'1|hojas',result:'independent'}]};
  const second={id:'b',at:now,words:[{key:'1|pera',result:'independent'}]};
  const local={[key]:JSON.stringify({oralPartial:{id:'local'},oralSessions:[session]})};
  const remote={[key]:JSON.stringify({oralSessions:[second]})};
  frankaStore.setItem(key,local[key]);
  const pick=hf42Review.select(now);
  const c=hf37LearningCore,sent=c.shared(local),merged=c.merge({},sent,remote);
  return {first:pick[0].key,hojas:pick.find(x=>x.key==='1|hojas')?.priority,
   sent:JSON.parse(sent[key]),merged:JSON.parse(c.materialize(merged,local)[key])};
 },reviewKey);
 expect(x.first).toBe('1|uvas');
 expect(x.hojas).toBeUndefined();
 expect(x.sent.oralPartial).toBeUndefined();
 expect(x.merged.oralPartial).toEqual({id:'local'});
 expect(x.merged.oralSessions.map(s=>s.id)).toEqual(['a','b']);
});
test('new profiles use the existing Master Review entry and have no separate oral launcher',async({page})=>{
 await ready(page);
 await expect(page.locator('#hf23Home button').filter({hasText:'Pamiętam i mówię'})).toHaveCount(0);
 await page.locator('#hf23Start').click();
 await expect(page.locator('#hf23Modal .hf23-options button').first()).toBeVisible();
 await expect(page.getByRole('dialog',{name:'Pamiętam i mówię'})).toBeHidden();
});
