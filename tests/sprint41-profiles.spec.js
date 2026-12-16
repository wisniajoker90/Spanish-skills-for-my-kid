'use strict';
const {test,expect}=require('@playwright/test');
const {DatabaseSync}=require('node:sqlite');
const {readFileSync}=require('node:fs');
const path=require('node:path');
const {ready,progressKey}=require('./helpers');
const PROD='https://franka-family-sync.wisniajoker90.workers.dev';
const TEST='https://franka-family-sync-test.wisniajoker90.workers.dev';
const legacy='00000000-0000-4000-8000-000000000037';
const token={parent:'11'.repeat(32),learner:'22'.repeat(32),learner2:'33'.repeat(32)};
const fixtures=path.join(__dirname,'../family-sync/sprint41');

async function openParent(page){
 await page.locator('button[data-s15-view=progress]').click();
 const parent=page.locator('.s15-parentfold>summary');
 if(!await parent.evaluate(s=>s.parentElement.open))await parent.click();
 await page.locator('#s40ParentResults').click();
 if(await page.locator('#hf192NewPin').isVisible()){
  await page.locator('#hf192NewPin').fill('1467');
  await page.locator('#hf192RepeatPin').fill('1467');
  await page.locator('#hf192SetPin').click();
 }
 await expect(page.locator('#hf192dashboard')).toBeVisible();
 await page.getByText('Zarządzaj profilami',{exact:true}).click();
}
async function openSync(page){
 await page.locator('button[data-s15-view=progress]').click();
 const parent=page.locator('.s15-parentfold>summary');
 if(!await parent.evaluate(s=>s.parentElement.open))await parent.click();
 await page.locator('#fs37Launch').click();
}
function sqliteFixture(){
 const raw=new DatabaseSync(':memory:');
 raw.exec(readFileSync(path.join(fixtures,'schema.sql'),'utf8'));
 const family='family-production';
 raw.prepare('INSERT INTO families VALUES(?,?)').run(family,1);
 for(const [role,key] of Object.entries(token)){
  const digest=require('node:crypto').createHash('sha256').update(key).digest('hex');
  raw.prepare('INSERT INTO devices(id,family_id,name,role,token_hash,created_at) VALUES(?,?,?,?,?,?)').run(role,family,role,role==='parent'?'parent':'learner',digest,1);
 }
 const snapshot={schema:1,data:{kind:'learning-v1',originId:'legacy-s41',applied:[],records:{[progressKey]:JSON.stringify({points:108})}}};
 raw.prepare('INSERT INTO profiles(id,family_id,name,revision,snapshot_json,updated_at) VALUES(?,?,?,?,?,?)').run(legacy,family,'Franek TEST',1,JSON.stringify(snapshot),1);
 function prepare(sql,values=[]){
  return {sql,values,bind(...v){return prepare(sql,v)},async first(){return raw.prepare(sql).get(...values)||null},
   async all(){return {results:raw.prepare(sql).all(...values)}},
   async run(){return {meta:{changes:Number(raw.prepare(sql).run(...values).changes)}}}};
 }
 const env={SYNC_ENABLED:'true',FAMILY_SETUP_KEY:'fictional-sprint41-test-key-00000000',DB:{prepare,async batch(statements){
  raw.exec('BEGIN');try{const results=statements.map(x=>({meta:{changes:Number(raw.prepare(x.sql).run(...x.values).changes)}}));raw.exec('COMMIT');return results}
  catch(e){raw.exec('ROLLBACK');throw e}
 }}};
 return {raw,env};
}
async function connect(context,role,fixture,{bind=false}={}){
 const {default:productionWorker}=await import('../family-sync/sprint41/worker.mjs');
 const {default:testWorker}=await import('../family-sync/sprint41/worker-test.mjs');
 await context.addInitScript(({role,key,legacy,progressKey,bind})=>{
  if(localStorage.getItem('s41:fixture'))return;
  localStorage.setItem('s41:fixture','1');
  for(const deviceKey of ['family-sync-production37','family-sync-pilot37'])localStorage.setItem(deviceKey,JSON.stringify({token:key,role:role==='parent'?'parent':'learner',name:role,events:[],pending:[]}));
  if(role==='parent'||bind){
   const profile='franek',base={[progressKey]:JSON.stringify({points:108})};
   localStorage.setItem('hf18:meta',JSON.stringify({schema:1,active:profile,profiles:[{id:profile,name:'Franek TEST'}]}));
   localStorage.setItem('hf18:p:'+profile+':'+progressKey,base[progressKey]);
   for(const prefix of ['hf37','hf37prod'])localStorage.setItem(prefix+':learning:'+profile,JSON.stringify({remoteId:legacy,revision:1,base,pending:null}));
  }
 },{role,key:token[role],legacy,progressKey,bind});
 for(const origin of [PROD,TEST])await context.route(origin+'/**',async route=>{
  const q=route.request(),url=new URL(q.url()),headers=new Headers(await q.allHeaders());
  const worker=origin===PROD?productionWorker:testWorker;
  headers.set('Origin',origin===PROD?'https://wisniajoker90.github.io':'https://hiszpanski-franka-test.pages.dev');
  const response=await worker.fetch(new Request(origin+url.pathname+url.search,{headers,method:q.method(),body:q.postDataBuffer()||undefined}),fixture.env);
  const responseHeaders=Object.fromEntries(response.headers);
  responseHeaders['access-control-allow-origin']='*';
  await route.fulfill({status:response.status,headers:responseHeaders,body:Buffer.from(await response.arrayBuffer())});
 });
}
test('PIN panel edits and removes an inactive local profile without changing Franek’s results',async({page})=>{
 await ready(page);
 await page.evaluate(k=>{frankaStore.setItem(k,JSON.stringify({points:24}));hfProfiles19.createProfile('Próba','🐼')},progressKey);
 await page.waitForLoadState();
 await page.waitForFunction(()=>window.hfProfiles19?.getMeta().profiles.length===2);
 const testId=await page.evaluate(()=>hfProfiles19.getMeta().active);
 await page.evaluate(()=>hfProfiles19.switchTo('franek'));
 await page.waitForLoadState();
 await page.waitForFunction(()=>window.hfProfiles19?.getMeta().active==='franek');
 await openParent(page);
 await page.locator('#s41LocalProfile').selectOption(testId);
 await page.locator('#s41LocalActions').getByLabel('Imię').fill('Zmieniony');
 await Promise.all([page.waitForEvent('load'),page.getByRole('button',{name:'Zapisz profil'}).click()]);
 await expect.poll(()=>page.evaluate(()=>hfProfiles19.getMeta().profiles.at(-1).name)).toBe('Zmieniony');
 await openParent(page);
 await page.locator('#s41LocalProfile').selectOption(testId);
 page.once('dialog',d=>d.accept());
 await Promise.all([page.waitForEvent('load'),page.getByRole('button',{name:'Usuń z tego urządzenia'}).click()]);
 await expect.poll(()=>page.evaluate(()=>hfProfiles19.getMeta().profiles.length)).toBe(1);
 expect(await page.evaluate(k=>JSON.parse(frankaStore.getItem(k)).points,progressKey)).toBe(24);
});
test('two devices choose separate profiles and update only the selected remote record',async({page,context,browser,baseURL})=>{
 const fixture=sqliteFixture();
 await connect(context,'parent',fixture);
 await ready(page);
 await page.evaluate(()=>hfProfiles19.createProfile('Michał TEST','⚽'));
 await page.waitForLoadState();
 await page.waitForFunction(()=>window.hfProfiles19?.getMeta().active!=='franek' && !!window.frankaStore);
 await page.evaluate(k=>frankaStore.setItem(k,JSON.stringify({points:27})),progressKey);
 await openSync(page);
 await page.locator('#fs37LearningConfirm').check();
 await Promise.all([page.waitForEvent('load'),page.locator('#fs37LearningPublish').click()]);
 await expect.poll(()=>page.evaluate(()=>!!window.hf37IsProfileLinked?.(hfProfiles19.getMeta().active))).toBe(true);
 const secondary=await browser.newContext({baseURL});
 try{
  await connect(secondary,'learner',fixture);
  const other=await secondary.newPage();
  await ready(other);await openSync(other);
  await other.locator('#fs37LearningDownload').click();
  await expect(other.getByRole('button',{name:'Pobierz: Franek TEST'})).toBeVisible();
  await Promise.all([other.waitForEvent('load'),other.getByRole('button',{name:'Pobierz: Michał TEST'}).click()]);
  await expect.poll(()=>other.evaluate(k=>JSON.parse(frankaStore.getItem(k)||'{}').points,progressKey)).toBe(27);
  await other.evaluate(k=>frankaStore.setItem(k,JSON.stringify({points:29})),progressKey);
  await openSync(other);
  await other.locator('#fs37LearningSync').click();
  await expect.poll(()=>{
   const rows=fixture.raw.prepare("SELECT name,snapshot_json FROM profiles").all();
   return Object.fromEntries(rows.map(row=>[row.name,JSON.parse(JSON.parse(row.snapshot_json).data.records[progressKey]).points]));
  }).toEqual({'Franek TEST':108,'Michał TEST':29});
 }finally{await secondary.close();fixture.raw.close()}
});

async function createFromChooser(page,name){
 await page.locator('#hf19Launcher').click();
 await page.getByRole('button',{name:/Nowy profil/}).click();
 await page.locator('#hf19Name').fill(name);
 await Promise.all([page.waitForEvent('load'),page.locator('#hf19Create').click()]);
 await expect(page.locator('#hf46NewProfile')).toContainText('Profil „'+name+'” zapisano tylko na tym urządzeniu');
}

test('S46 — a parent publishes from the new-profile guide and a learner downloads despite a same-name local copy',async({page,context,browser,baseURL})=>{
 const fixture=sqliteFixture();
 const peerContext=await browser.newContext({baseURL,viewport:{width:375,height:667}});
 try{
  await connect(context,'parent',fixture);
  await connect(peerContext,'learner',fixture);
  await ready(page);
  await createFromChooser(page,'Próba rodzinna');
  await page.evaluate(k=>frankaStore.setItem(k,JSON.stringify({points:27})),progressKey);
  await page.getByRole('button',{name:'Przejdź do udostępniania'}).click();
  await expect(page.locator('#fs37LearningBackup')).toBeFocused();
  await expect(page.locator('#fs37LearningPublish')).toBeVisible();
  await page.locator('#fs37LearningConfirm').check();
  await Promise.all([page.waitForEvent('load'),page.locator('#fs37LearningPublish').click()]);
  await expect(page.locator('#hf46NewProfile')).toHaveCount(0);

  const other=await peerContext.newPage();
  await ready(other);
  await createFromChooser(other,'Próba rodzinna');
  await other.evaluate(k=>frankaStore.setItem(k,JSON.stringify({points:7})),progressKey);
  await other.locator('#hf46NewProfile').getByRole('button',{name:'Pobierz profil rodzinny'}).click();
  const download=other.getByRole('button',{name:'Pobierz: Próba rodzinna',exact:true});
  await expect(download).toBeVisible();
  await expect(other.locator('#fs37LearningPublish')).toBeHidden();
  await Promise.all([other.waitForEvent('load'),download.click()]);
  await other.locator('#hf19Launcher').click();
  const local=other.locator('#hf19List [data-profile-scope=local]').filter({hasText:'Próba rodzinna'});
  const family=other.locator('#hf19List [data-profile-scope=family]').filter({hasText:'Próba rodzinna'});
  await expect(local).toContainText('Tylko na tym urządzeniu');
  await expect(family).toContainText('Aktywny · Profil rodzinny');
  expect(await other.evaluate(k=>JSON.parse(frankaStore.getItem(k)).points,progressKey)).toBe(27);
  await local.click();
  await Promise.all([other.waitForEvent('load'),other.locator('#hf19Go').click()]);
  expect(await other.evaluate(k=>JSON.parse(frankaStore.getItem(k)).points,progressKey)).toBe(7);
  await other.locator('#hf19Launcher').click();
  await other.locator('#hf46DownloadProfile').click();
  await expect(other.getByRole('button',{name:'Otwórz: Próba rodzinna',exact:true})).toBeVisible();
 }finally{await peerContext.close();fixture.raw.close();}
});

test('S46 — the profile picker explains pairing on a new device',async({page})=>{
 await ready(page);
 await page.locator('#hf19Launcher').click();
 await page.getByRole('button',{name:'Pobierz profil rodzinny',exact:true}).click();
 await expect(page.locator('#fs37Status')).toContainText('Połącz urządzenie kodem QR lub kodem od rodzica');
 await expect(page.locator('#fs37PairInput')).toBeVisible();
 await expect(page.locator('#fs37Name')).toBeFocused();
 await page.locator('#fs37Close').click();
 await expect(page.locator('#hf19Launcher')).toBeFocused();
});

test('S46 — pending linked progress is visible and prevents local removal',async({page,context})=>{
 const fixture=sqliteFixture();
 try{
  await connect(context,'parent',fixture);
  await ready(page);
  await page.evaluate(k=>frankaStore.setItem(k,JSON.stringify({points:109})),progressKey);
  await Promise.all([page.waitForEvent('load'),page.evaluate(()=>hfProfiles19.createProfile('Drugi', '🦊'))]);
  await openParent(page);
  await page.locator('#s41LocalProfile').selectOption('franek');
  await expect(page.locator('#s41LocalActions')).toContainText('niewysłany postęp');
  await expect(page.getByRole('button',{name:'Usuń z tego urządzenia'})).toBeDisabled();
  await expect(page.getByRole('button',{name:'Pobierz kopię profilu'})).toBeEnabled();
  await page.getByRole('button',{name:'Pokaż profile rodzinne'}).click();
  await page.locator('#s41FamilyActions summary').getByText('Franek TEST',{exact:true}).click();
  await expect(page.locator('#s41FamilyActions')).toContainText('we wszystkich urządzeniach');
 }finally{fixture.raw.close();}
});

test('S515 — three independent browsers converge after offline progress and repeat sync',async({browser,baseURL})=>{
 const fixture=sqliteFixture(),contexts=[],pages=[];
 try{
  for(const [role,viewport] of [['parent',{width:390,height:844}],['learner',{width:360,height:800}],['learner2',{width:1280,height:900}]]){
   const context=await browser.newContext({baseURL,viewport,serviceWorkers:'block'});contexts.push(context);
   await connect(context,role,fixture,{bind:true});
   const page=await context.newPage();pages.push(page);await ready(page);
   await expect.poll(()=>page.evaluate(k=>JSON.parse(frankaStore.getItem(k)).points,progressKey)).toBe(108);
  }
  for(const context of contexts)await context.setOffline(true);
  for(let i=0;i<pages.length;i++){
   await pages[i].evaluate(({k,i})=>{
    const p=JSON.parse(frankaStore.getItem(k));p.points+=10*(i+1);
    p.adaptive51={'2|hola':{['device'+i]:{kind:'recall',ok:true,at:1797000000000+i}}};
    frankaStore.setItem(k,JSON.stringify(p));
    const steps=frankaPath10.stages(2).filter(s=>s.kind==='school');
    frankaStore.setItem('hiszpanskiFrankaPath10V2',JSON.stringify({2:{[steps[i].id]:{done:true,date:'2026-12-11'}}}));
   },{k:progressKey,i});
  }
  for(const context of contexts)await context.setOffline(false);
  const remote=()=>JSON.parse(fixture.raw.prepare('SELECT snapshot_json FROM profiles WHERE id=?').get(legacy).snapshot_json).data.records;
  for(let i=0;i<pages.length;i++){
   const page=pages[i];await openSync(page);
   await page.locator('#fs37LearningSync').click();
   await expect.poll(()=>JSON.parse(remote()[progressKey]).points).toBe(108+10*(i+1)*(i+2)/2);
  }
  for(const page of pages){
   await page.reload();await openSync(page);await page.locator('#fs37LearningSync').click();
   await expect.poll(()=>page.evaluate(k=>JSON.parse(frankaStore.getItem(k)).points,progressKey)).toBe(168);
   await expect.poll(()=>page.evaluate(()=>Object.values(JSON.parse(frankaStore.getItem('hiszpanskiFrankaPath10V2'))[2]).filter(x=>x.done).length)).toBe(3);
   await expect.poll(()=>page.evaluate(k=>Object.keys(JSON.parse(frankaStore.getItem(k)).adaptive51['2|hola']).length,progressKey)).toBe(3);
   await page.reload();await openSync(page);await page.locator('#fs37LearningSync').click();
   await expect(page.locator('#fs37LearningStatus')).toContainText('Zapis na serwerze potwierdzony');
  }
  expect(JSON.parse(remote()[progressKey]).points).toBe(168);
  expect(Object.keys(JSON.parse(remote()[progressKey]).adaptive51['2|hola']).sort()).toEqual(['device0','device1','device2']);
 }finally{for(const context of contexts)await context.close();fixture.raw.close()}
});

test('S5152 — stale revision with acknowledged pending operation and additional offline progress recovers without duplication',async({page,context})=>{
 const fixture=sqliteFixture();
 try{
  await connect(context,'parent',fixture);
  await ready(page);
  const old=await page.evaluate(k=>{
   const C=hf37LearningCore,P='hiszpanskiFrankaPath10V2',ids=frankaPath10.stages(2).filter(s=>s.kind==='school').slice(0,3).map(s=>s.id);
   const baseline=C.shared(frankaStore.dump());
   const main=JSON.parse(baseline[k]);
   const build=(points,steps)=>C.shared({...baseline,[k]:JSON.stringify({...main,points}),[P]:JSON.stringify({2:Object.fromEntries(steps.map(id=>[id,{done:true,date:'2026-12-09'}]))})});
   const before=build(140,[]),after=build(146,[ids[0]]),local=build(148,[ids[0],ids[1]]),remote=build(166,[ids[0],ids[2]]);
   for(const [key,value] of Object.entries(local))frankaStore.setItem(key,value);
   const binding={remoteId:'00000000-0000-4000-8000-000000000037',revision:204,base:before,pending:{id:'old-acknowledged',before,after},lastSync:1796832326613};
   for(const prefix of ['hf37','hf37prod'])localStorage.setItem(prefix+':learning:franek',JSON.stringify(binding));
   return {remote};
  },progressKey);
  const snapshot={schema:1,data:{kind:'learning-v1',originId:'legacy-s41',applied:['old-acknowledged'],records:old.remote}};
  fixture.raw.prepare('UPDATE profiles SET revision=?,snapshot_json=? WHERE id=?').run(268,JSON.stringify(snapshot),legacy);
  await openSync(page);
  await page.locator('#s515Diagnostics summary').click();
  await page.locator('#s515Check').click();
  await expect.poll(async()=>JSON.parse(await page.locator('#s515Report').textContent()).pendingAlreadyApplied).toBe(true);
  await page.locator('#s515Sync').click();
  await expect.poll(()=>page.evaluate(k=>JSON.parse(frankaStore.getItem(k)).points,progressKey)).toBe(168);
  await expect.poll(()=>page.evaluate(()=>hf41Profiles.localState('franek').revision)).toBe(269);
  expect(await page.evaluate(()=>hf41Profiles.localState('franek').pending)).toBeNull();
  const result=JSON.parse(fixture.raw.prepare('SELECT snapshot_json FROM profiles WHERE id=?').get(legacy).snapshot_json);
  expect(JSON.parse(result.data.records[progressKey]).points).toBe(168);
  expect(Object.keys(JSON.parse(result.data.records.hiszpanskiFrankaPath10V2)[2])).toHaveLength(3);
  await openSync(page);
  await page.locator('#s515Diagnostics summary').click();
  await page.locator('#s515Check').click();
  await expect.poll(async()=>JSON.parse(await page.locator('#s515Report').textContent()).checkedAt).not.toBeNull();
  const afterReload=JSON.parse(await page.locator('#s515Report').textContent());
  console.log('S5152 post-reload difference keys:',JSON.stringify(afterReload.differingKeys));
  // The first earned badge is generated by Level14 on reload, and must be uploaded, not discarded.
  const derived=await page.evaluate(()=>JSON.parse(frankaStore.getItem('hiszpanskiFrankaLevel14V1')).badges.first);
  expect(derived).toBeTruthy();
  await page.locator('#s515Sync').click();
  await expect.poll(()=>page.evaluate(k=>JSON.parse(frankaStore.getItem(k)).points,progressKey)).toBe(168);
  await expect.poll(()=>page.evaluate(()=>hf41Profiles.localState('franek').pending)).toBeNull();
  await page.reload();await openSync(page);await page.locator('#s515Diagnostics summary').click();await page.locator('#s515Check').click();
  await expect.poll(async()=>JSON.parse(await page.locator('#s515Report').textContent()).identical).toBe(true);
  const stable=fixture.raw.prepare('SELECT revision,snapshot_json FROM profiles WHERE id=?').get(legacy);
  expect(stable.revision).toBeGreaterThanOrEqual(269);expect(stable.revision).toBeLessThanOrEqual(270);
  expect(JSON.parse(JSON.parse(stable.snapshot_json).data.records.hiszpanskiFrankaLevel14V1).badges.first).toEqual(derived);
  await page.locator('#s515Sync').click();
  await expect(page.locator('#fs37LearningStatus')).toContainText('Zapis na serwerze potwierdzony');
  expect(fixture.raw.prepare('SELECT revision FROM profiles WHERE id=?').get(legacy).revision).toBe(stable.revision);
 }finally{fixture.raw.close()}
});

test('S5153 — acknowledged PROD-shaped pending operation is recovered while auto refresh is deferred without any server write',async({page,context})=>{
 const fixture=sqliteFixture();
 try{
  await connect(context,'parent',fixture);
  await ready(page);
  await openSync(page);
  await page.locator('#s515Diagnostics summary').click();
  const remote=await page.evaluate(k=>{
   const C=hf37LearningCore,baseline=C.shared(frankaStore.dump()),main=JSON.parse(baseline[k]);
   const build=points=>C.shared({...baseline,[k]:JSON.stringify({...main,points})});
   const before=build(138),after=build(146),remote=build(166);
   frankaStore.setItem(k,after[k]);
   const binding={remoteId:'00000000-0000-4000-8000-000000000037',revision:204,base:before,pending:{id:'ack-204',before,after},lastSync:1796832326613};
   for(const prefix of ['hf37','hf37prod'])localStorage.setItem(prefix+':learning:franek',JSON.stringify(binding));
   return remote;
  },progressKey);
  const snapshot={schema:1,data:{kind:'learning-v1',originId:'legacy-s41',applied:['ack-204'],records:remote}};
  fixture.raw.prepare('UPDATE profiles SET revision=?,snapshot_json=? WHERE id=?').run(268,JSON.stringify(snapshot),legacy);
  await page.locator('#fs37LearningAuto').check();
  await expect.poll(async()=>{const r=JSON.parse(await page.locator('#s515Report').textContent());return r.waitingForHome&&r.pendingAlreadyApplied},{timeout:20000}).toBe(true);
  await expect.poll(()=>page.evaluate(()=>hf41Profiles.localState('franek').revision)).toBe(204);
  await Promise.all([page.waitForEvent('load'),page.locator('#s515Recover').click()]);
  await page.waitForFunction(()=>window.hf41Profiles?.localState('franek')?.revision===268);
  expect(await page.evaluate(()=>hf41Profiles.localState('franek').pending)).toBeNull();
  expect(await page.evaluate(k=>JSON.parse(frankaStore.getItem(k)).points,progressKey)).toBe(166);
  expect(fixture.raw.prepare('SELECT revision FROM profiles WHERE id=?').get(legacy).revision).toBe(268);
  expect(JSON.parse(fixture.raw.prepare('SELECT snapshot_json FROM profiles WHERE id=?').get(legacy).snapshot_json).data.applied).toEqual(['ack-204']);
  await openSync(page);
  await page.locator('#s515Diagnostics summary').click();
  await page.locator('#s515Check').click();
  await expect.poll(async()=>JSON.parse(await page.locator('#s515Report').textContent()).identical).toBe(true);
  await expect.poll(async()=>JSON.parse(await page.locator('#s515Report').textContent()).lastManualAttempt?.phase).toMatch(/appl/);
 }finally{fixture.raw.close()}
});

test('S5154 — near-quota browser recovers acknowledged operation with compact rollback and keeps unrelated data',async({page,context})=>{
 const fixture=sqliteFixture();
 try{
  await connect(context,'parent',fixture);
  await context.addInitScript(()=>{
   const original=Storage.prototype.setItem;
   Storage.prototype.setItem=function(k,v){
    if(this===localStorage&&sessionStorage.getItem('s5154:limit')){
     k=String(k);v=String(v);let used=0;for(let i=0;i<this.length;i++){const key=this.key(i);used+=key.length+this.getItem(key).length;}
     const old=this.getItem(k);if(used-(old===null?0:k.length+old.length)+k.length+v.length>Number(sessionStorage.getItem('s5154:limit')))throw new DOMException('Simulated Safari quota','QuotaExceededError');
    }
    return original.call(this,k,v);
   };
  });
  await ready(page);await openSync(page);await page.locator('#s515Diagnostics summary').click();
  const data=await page.evaluate(k=>{
   const C=hf37LearningCore,baseline=C.shared(frankaStore.dump()),main=JSON.parse(baseline[k]);
   const build=points=>C.shared({...baseline,[k]:JSON.stringify({...main,points})});
   const before=build(138),after=build(146),remote=build(166);
   frankaStore.setItem(k,after[k]);
   const binding={remoteId:'00000000-0000-4000-8000-000000000037',revision:204,base:before,pending:{id:'quota-ack',before,after},lastSync:1796832326613};
   for(const prefix of ['hf37','hf37prod'])localStorage.setItem(prefix+':learning:franek',JSON.stringify(binding));
   const previous=JSON.stringify({format:'hiszpanski-franka-backup',history:Array.from({length:3500},(_,i)=>({id:i,word:'¡Hola! żółć 🦊',day:'2026-12-09',done:true}))});
   localStorage.setItem('hf37prod:last-backup:franek',previous);localStorage.setItem('s5154:unrelated','do not change');
   let used=0;for(let i=0;i<localStorage.length;i++){const key=localStorage.key(i);used+=key.length+localStorage.getItem(key).length;}
   sessionStorage.setItem('s5154:limit',String(used+8000));
   let oldJournalRejected=false;try{localStorage.setItem('hf37prod:learning-transaction',JSON.stringify({before:[['hf37prod:last-backup:franek',previous]]}));}catch(e){oldJournalRejected=e.name==='QuotaExceededError';}
   return {remote,oldJournalRejected};
  },progressKey);
  expect(data.oldJournalRejected).toBe(true);
  fixture.raw.prepare('UPDATE profiles SET revision=?,snapshot_json=? WHERE id=?').run(268,JSON.stringify({schema:1,data:{kind:'learning-v1',originId:'legacy-s41',applied:['quota-ack'],records:data.remote}}),legacy);
  await page.locator('#s515Check').click();
  await expect.poll(async()=>JSON.parse(await page.locator('#s515Report').textContent()).pendingAlreadyApplied).toBe(true);
  await Promise.all([page.waitForEvent('load'),page.locator('#s515Recover').click()]);
  await page.waitForFunction(()=>window.hf41Profiles?.localState('franek')?.revision===268);
  expect(await page.evaluate(()=>hf41Profiles.localState('franek').pending)).toBeNull();
  expect(await page.evaluate(k=>JSON.parse(frankaStore.getItem(k)).points,progressKey)).toBe(166);
  expect(await page.evaluate(()=>localStorage.getItem('s5154:unrelated'))).toBe('do not change');
  expect(await page.evaluate(()=>localStorage.getItem('hf37prod:learning-transaction'))).toBeNull();
  const backup=await page.evaluate(k=>JSON.parse(JSON.parse(hf37LearningStorage.unpack(localStorage.getItem('hf37prod:last-backup:franek'))).data['franek-sync'][k]).points,progressKey);
  expect(backup).toBe(146);
  expect(fixture.raw.prepare('SELECT revision FROM profiles WHERE id=?').get(legacy).revision).toBe(268);
  await openSync(page);await page.locator('#s515Diagnostics summary').click();await page.locator('#s515Check').click();
  await expect.poll(async()=>JSON.parse(await page.locator('#s515Report').textContent()).identical).toBe(true);
 }finally{fixture.raw.close()}
});
