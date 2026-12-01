'use strict';
const {test,expect}=require('@playwright/test');
const {ready,installTTS}=require('./helpers');
const key='hiszpanskiFrankaSprint6ProgressV1';
async function open(page){
 await page.locator('[data-s15-view="learning"]').click();
 const launch=page.getByRole('button',{name:/Sprawdź się w rozmowie A1/});
 await launch.click();
 return page.getByRole('dialog',{name:'Sprawdź się w rozmowie A1'});
}
test('four situations keep listening choices and spoken observation separate and resume safely',async({page})=>{
 await installTTS(page,{autoEnd:true});await ready(page);
 await page.setViewportSize({width:320,height:640});
 let box=await open(page);
 await box.getByRole('button',{name:'Z rodzicem'}).click();
 const labels=['Osiem','Szalik','Jeździć na rowerze','O dwa'];
 for(let i=0;i<4;i++){
  const choice=box.getByRole('button',{name:labels[i],exact:true});
  await expect(choice).toBeDisabled();
  await box.getByRole('button',{name:/Posłuchaj zdania/}).click();
  await expect.poll(()=>page.evaluate(()=>__ttsTest.calls.at(-1)?.lang)).toBe('es-ES');
  await choice.click();
  await expect(box.locator('.s43-model')).toHaveCount(0);
  await expect(box.locator('input,textarea')).toHaveCount(0);
  await box.getByRole('button',{name:i===0?'Potrzebuję wzoru':'Pokaż wzór po próbie'}).click();
  await expect(box.locator('.s43-model')).toBeVisible();
  if(i===0){
   await expect(box.getByRole('button',{name:'Samodzielnie',exact:true})).toHaveCount(0);
   await box.getByRole('button',{name:'Zamknij rozmowę'}).click();
   await page.reload();box=await open(page);
   await expect(box.locator('#s43Counter')).toHaveText('Sytuacja 1 z 4 · Mówię');
   await expect(box.getByRole('button',{name:'Samodzielnie',exact:true})).toHaveCount(0);
  }
  await box.getByRole('button',{name:i===0?'Z pomocą':'Samodzielnie',exact:true}).click();
 }
 await expect(box.getByText('Rozumienie ze słuchu: 4 z 4')).toBeVisible();
 await expect(box.getByText('Obserwacja rodzica: 3 samodzielnie, 1 z pomocą.')).toBeVisible();
 const results=await page.evaluate(key=>JSON.parse(frankaStore.getItem(key)),key);
 expect(results.a1TransferDraft).toBeUndefined();
 expect(results.a1TransferHistory).toHaveLength(1);
 const {answers}=results.a1TransferHistory[0];
 expect(answers.filter(x=>x.type==='listening').every(x=>x.correct&&x.source==='choice')).toBe(true);
 expect(answers.filter(x=>x.type==='speaking').every(x=>x.source==='parent-observation'&&x.correct===undefined)).toBe(true);
});
test('unfinished practice stays local and finished attempts merge without duplicating them',async({page})=>{
 await ready(page);
 const x=await page.evaluate(key=>{
  const a={id:'a',time:'2026-12-01T10:00:00Z',answers:[]},b={id:'b',time:'2026-12-01T11:00:00Z',answers:[]};
  const local={[key]:JSON.stringify({school:{1:{history:[{id:'school',time:a.time}]}},a1TransferHistory:[a],a1TransferDraft:{id:'local'}})};
  const remote={[key]:JSON.stringify({a1TransferHistory:[b,a]})};
  const c=hf37LearningCore,sent=c.shared(local),merged=c.merge({},sent,remote);
  return {sent:JSON.parse(sent[key]),merged:JSON.parse(c.materialize(merged,local)[key])};
 },key);
 expect(x.sent.a1TransferDraft).toBeUndefined();
 expect(x.merged.a1TransferDraft).toEqual({id:'local'});
 expect(x.merged.a1TransferHistory.map(s=>s.id)).toEqual(['a','b']);
 expect(x.merged.school['1'].history[0].id).toBe('school');
});
