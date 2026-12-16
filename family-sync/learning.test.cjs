const test=require('node:test'),assert=require('node:assert/strict');
// Exercise the exact production browser journal and merge code, not a second copy.
const html=require('node:fs').readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8');
function embedded(marker){
 const start=html.indexOf(marker);
 assert.notEqual(start,-1,'embedded module missing: '+marker);
 const end=html.indexOf("})(typeof window==='object'?window:globalThis);",start);
 assert.notEqual(end,-1,'embedded module incomplete: '+marker);
 const module={exports:{}};
 new Function('module',html.slice(start,end+"})(typeof window==='object'?window:globalThis);".length))(module);
 return module.exports;
}
const C=embedded('/* Family Sync learning merge: three-way deltas, no writes or network. */'),S=embedded('/* Crash-recoverable local application. Journal is removed only after all values verify. */');
const P='hiszpanskiFrankaProgressV1',A='hiszpanskiFrankaA1Practice39V1',PATH='hiszpanskiFrankaPath10V2';
const records=(obj,k=P)=>({[k]:JSON.stringify(obj)}),read=(r,k=P)=>JSON.parse(r[k]);
test('two equal offline increments are both preserved, baseline counted once',()=>{const b=records({points:108,quizTotal:11}),l=records({points:109,quizTotal:12}),r=records({points:109,quizTotal:12});assert.deepEqual(read(C.merge(b,l,r)),{points:110,quizTotal:13});});
test('unchanged local values never overwrite remote gains',()=>{const b=records({points:108});assert.equal(read(C.merge(b,b,records({points:111}))).points,111);});
test('independent field additions merge; unknown concurrent edits stop safely',()=>{const b=records({words:{}}),l=records({words:{a:'learned'}}),r=records({words:{b:'review'}});assert.deepEqual(read(C.merge(b,l,r)).words,{a:'learned',b:'review'});assert.throws(()=>C.merge(records({unknown:'a'}),records({unknown:'b'}),records({unknown:'c'})),/Obie kopie/);});
test('decreasing counters stop rather than subtract remote progress',()=>{assert.throws(()=>C.merge(records({points:108}),records({points:0}),records({points:109})));});
test('concurrent mastery preserves counts and uses conservative scheduling',()=>{const row={right:3,wrong:0,streak:3,level:3,due:100,last:1};const b=records({mastery:{hola:row}}),l=records({mastery:{hola:{...row,right:4,streak:4,level:4,due:500,last:2}}}),r=records({mastery:{hola:{...row,wrong:1,streak:0,level:0,due:10,last:3}}});const x=read(C.merge(b,l,r)).mastery.hola;assert.equal(x.right,4);assert.equal(x.wrong,1);assert.equal(x.streak,0);assert.equal(x.due,10);});
test('completion and trophy remain when another device finishes a different step',()=>{const b=records({'1':{old:{done:true},'finale-v1':{done:true}}},PATH),l=records({'1':{old:{done:true},'finale-v1':{done:true},new:{done:true}}},PATH),r=records({'1':{old:{done:true},'finale-v1':{done:true}},'2':{other:{done:true}}},PATH);const x=read(C.merge(b,l,r),PATH);assert(x['1']['finale-v1'].done);assert(x['1'].new.done);assert(x['2'].other.done);});
test('trimmed task histories do not reset lifetime counts or erase old remote evidence',()=>{const b=records({schema:1,tasks:{O1:{count:20,history:[{id:'old'}]}}},A),l=records({schema:1,tasks:{O1:{count:21,history:[{id:'left'}]}}},A),r=records({schema:1,tasks:{O1:{count:21,history:[{id:'old'},{id:'right'}]}}},A);const x=read(C.merge(b,l,r),A).tasks.O1;assert.equal(x.count,22);assert.deepEqual(x.history.map(x=>x.id).sort(),['left','old','right']);});
test('same history identity with changed payload fails instead of silently replacing',()=>{assert.throws(()=>C.merge(records({tasks:{O1:{history:[]}}},A),records({tasks:{O1:{history:[{id:'x',at:1}]}}},A),records({tasks:{O1:{history:[{id:'x',at:2}]}}},A)));});
test('legacy duplicate history entries survive merging',()=>{const k='hiszpanskiFrankaLevel14V1',old={day:'2026-01-01',kind:'word'},b=records({events:[old,old]},k),l=records({events:[old,old,{id:'left',day:'2026-01-02'}]},k),r=records({events:[old,old,{id:'right',day:'2026-01-02'}]},k);assert.equal(read(C.merge(b,l,r),k).events.length,4);});
test('pending activities and navigation stay local while shared progress transfers',()=>{const local={...records({points:108,unit:3,index:5}),...records({schema:1,tasks:{},pending:{id:'unfinished'}},A),hiszpanskiFrankaLastActivityV1:'{"unit":3}'};const shared=C.shared(local);assert.equal(read(shared).unit,undefined);assert.equal(read(shared,A).pending,undefined);assert.equal(shared.hiszpanskiFrankaLastActivityV1,undefined);const sameDevice=C.materialize(shared,local);assert.equal(read(sameDevice).unit,3);assert.equal(read(sameDevice,A).pending.id,'unfinished');assert.equal(read(C.materialize(shared),A).pending,null);});
test('malformed or unknown data fails validation',()=>{assert.throws(()=>C.shared({futureKey:'{}'}));assert.throws(()=>C.shared({[P]:'{"__proto__":{}}'}));assert.throws(()=>C.shared({[P]:'{"points":-1}'}));assert.throws(()=>C.shared({[P]:'['}));});
function memory(){const m=new Map([['existing','old']]);return {m,getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)};}
test('local transaction commits all keys and preserves unrelated profiles',()=>{const s=memory();S.commit(s,{profile:'new',binding:'new'});assert.equal(s.getItem('existing'),'old');assert.equal(s.getItem('profile'),'new');assert.equal(s.getItem('hf37prod:learning-transaction'),null);});
test('quota failure rolls back earlier writes and binding',()=>{const s=memory(),set=s.setItem;s.setItem=(k,v)=>{if(k==='binding')throw Error('quota');set(k,v)};assert.throws(()=>S.commit(s,{existing:'changed',profile:'new',binding:'new'}));assert.equal(s.getItem('existing'),'old');assert.equal(s.getItem('profile'),null);});
test('startup recovery restores interrupted write and removes new profile keys',()=>{const s=memory();s.setItem('hf37prod:learning-transaction',JSON.stringify({before:[['existing','old'],['profile',null]]}));s.setItem('existing','partial');s.setItem('profile','partial');assert(S.recover(s));assert.equal(s.getItem('existing'),'old');assert.equal(s.getItem('profile'),null);assert.equal(s.getItem('hf37prod:learning-transaction'),null);});
test('local trimming without any remote changes still preserves archived history',()=>{const b=records({tasks:{O1:{count:20,history:[{id:'old'}]}}},A),l=records({tasks:{O1:{count:21,history:[{id:'new'}]}}},A);const x=read(C.merge(b,l,b),A).tasks.O1;assert.equal(x.count,21);assert.deepEqual(x.history.map(x=>x.id).sort(),['new','old']);});
test('local counter reset fails even if remote has not changed',()=>{const b=records({points:108});assert.throws(()=>C.merge(b,records({points:0}),b));});
test('checkpoint and task history remain newest first',()=>{const k='hiszpanskiFrankaSprint6ProgressV1',b=records({school:{'1':{history:[{time:'2026-01-01',percent:50}]}}},k),l=records({school:{'1':{history:[{time:'2026-01-03',percent:100}]}}},k),r=records({school:{'1':{history:[{time:'2026-01-02',percent:70}]}}},k);assert.deepEqual(read(C.merge(b,l,r),k).school['1'].history.map(x=>x.percent),[100,70,50]);});
test('independent spoken attempts and foundation counters add without doubling baseline',()=>{const k='hiszpanskiFrankaSprint6ProgressV1',b=records({foundation:{food:{attempts:2,correct:1}}},k),l=records({foundation:{food:{attempts:3,correct:2}}},k);assert.deepEqual(read(C.merge(b,l,l),k).foundation.food,{attempts:4,correct:3});});

// The exact browser sync function, with a stubbed network and atomic local apply.
// The fixture matches the revision and points from the reported production failure.
async function recoveryFixture({ack=true,points=146,pending=true,generation=0,automatic=false}={}){
 const make=points=>C.shared(records({points}));
 let local=make(points),state={remoteId:'profile',generation:0,revision:204,base:make(138),pending:pending?{id:'already-accepted',before:make(138),after:make(146)}:null};
 let puts=0,applies=0;
 const remote={generation,revision:268,snapshot:{schema:1,data:{kind:'learning-v1',records:make(166),applied:ack?['already-accepted']:[]}}};
 const start=html.indexOf('async function sync(id,options={})'),end=html.indexOf('async function action(fn',start);
 assert(start>=0&&end>start);
 const sync=new Function('C','readState','saveState','ensureActive','request','readRemote','rememberAttempt','meta','autoEnabled','safeToRefresh','refreshBlocker','autoLabel','status','apply','window','fixStatuses','crypto',
 'let waitingForHome=false,diagnosticRemote; '+html.slice(start,end)+'; return sync;')(
 C,()=>state,(_,s)=>{state=s},()=>{},async(_,method)=>{if(method==='PUT')puts++;return remote},x=>x,()=>{},()=>({profiles:[{id:'id'}]}),()=>true,()=>false,()=> 'recent-interaction',()=>{},()=>{},(_,r,s)=>{local=r;state=s;applies++},{frankaStore:{dump:()=>local}},{412:'generation changed'},{randomUUID:()=> 'test-uuid'});
 let error;try{await sync('id',automatic?{automatic:true}:{recoverOnly:true})}catch(e){error=e.message}
 return {puts,applies,revision:state.revision,pending:!!state.pending,points:read(local).points,error};
}
test('S5153 acknowledged-only recovery applies current revision and does not send PUT',async()=>{
 assert.deepEqual(await recoveryFixture(),{puts:0,applies:1,revision:268,pending:false,points:166,error:undefined});
});
test('S5153 recovery refuses unacknowledged operation, preserving local pending data',async()=>{
 const x=await recoveryFixture({ack:false});assert.match(x.error,/nie potwierdził/);assert.deepEqual([x.puts,x.applies,x.revision,x.pending,x.points],[0,0,204,true,146]);
});
test('S5153 recovery refuses additional local progress, leaving it available for ordinary merge',async()=>{
 const x=await recoveryFixture({points:150});assert.match(x.error,/nowy postęp/);assert.deepEqual([x.puts,x.applies,x.revision,x.pending,x.points],[0,0,204,true,150]);
});
test('S5153 recovery refuses a restored server generation',async()=>{
 const x=await recoveryFixture({generation:1});assert.match(x.error,/generation changed/);assert.deepEqual([x.puts,x.applies,x.revision,x.pending,x.points],[0,0,204,true,146]);
});
test('S5153 automatic refresh blocker still protects learning view',async()=>{
 assert.deepEqual(await recoveryFixture({automatic:true}),{puts:0,applies:0,revision:204,pending:true,points:146,error:undefined});
});

function limited(initial,limit){
 const m=new Map(Object.entries(initial));const used=()=>[...m].reduce((n,[k,v])=>n+k.length+v.length,0);
 return {m,used,getItem:k=>m.get(k)??null,removeItem:k=>m.delete(k),setItem(k,v){const n=used()-(m.has(k)?k.length+m.get(k).length:0)+k.length+v.length;if(n>limit){const e=Error('quota');e.name='QuotaExceededError';throw e;}m.set(k,v);}};
}
test('S5154 lossless codec handles Unicode, marker, prefix and long histories',()=>{
 const raw=JSON.stringify(Array.from({length:5000},(_,i)=>({id:i,word:'¡Hola! żółć 🦊 \uE000',day:'2026-12-09',done:true})));
 assert(S.pack(raw).length<raw.length/2);for(const x of [raw,'hf37lz1:literal','\uE000','😀'.repeat(50000),''])assert.equal(S.unpack(S.pack(x)),x);
});
test('S5154 near-quota commit compacts journal and writes shrinking binding first',()=>{
 const history=JSON.stringify(Array.from({length:1500},(_,i)=>({id:i,kind:'school',day:'2026-12-09',done:true})));
 const oldBinding=JSON.stringify({revision:204,base:history,pending:{before:history,after:history}});
 const nextBinding=JSON.stringify({revision:268,base:history,pending:null});
 const initial={profile:history,binding:oldBinding,backup:history,unrelated:'immutable'};
 const initialSize=Object.entries(initial).reduce((n,[k,v])=>n+k.length+v.length,0);
 const rawJournal=JSON.stringify({before:Object.entries(initial).filter(([k])=>k!=='unrelated')});
 const limit=initialSize+S.pack(rawJournal).length+100;
 const store=limited(initial,limit);
 assert.throws(()=>store.setItem('hf37prod:learning-transaction',rawJournal),{name:'QuotaExceededError'});
 S.compactBackup(store,'backup');assert.equal(S.unpack(store.getItem('backup')),history);
 S.commit(store,{profile:history+' ',binding:nextBinding,backup:S.pack(history)});
 assert.equal(store.getItem('binding'),nextBinding);assert.equal(store.getItem('profile'),history+' ');assert.equal(S.unpack(store.getItem('backup')),history);
 assert.equal(store.getItem('unrelated'),'immutable');assert.equal(store.getItem('hf37prod:learning-transaction'),null);
});
test('S5154 genuinely full storage fails closed without modifying any user records',()=>{
 const initial={profile:'original',binding:'old',unrelated:'keep'},s=limited(initial,40);
 assert.throws(()=>S.commit(s,{profile:'x'.repeat(1000),binding:'new'}),{name:'QuotaExceededError'});
 assert.deepEqual(Object.fromEntries(s.m),initial);
});
test('S5154 rollback restores exact bytes when a later growth exceeds quota',()=>{
 const initial={profile:'old',binding:'x'.repeat(10000),backup:'old backup',unrelated:'keep'},s=limited(initial,11000);
 assert.throws(()=>S.commit(s,{profile:'q'.repeat(20000),binding:'new',backup:'new backup'}),{name:'QuotaExceededError'});
 assert.deepEqual(Object.fromEntries(s.m),initial);
});
test('S5154 restart recovers compressed journal, including Unicode and prior archive',()=>{
 const s=memory(),before=[['profile','¡Hola! 🦊'.repeat(5000)],['backup',S.pack('old'.repeat(1000))],['new-key',null]];
 s.setItem('profile','partial');s.setItem('backup','partial');s.setItem('new-key','partial');
 s.setItem('hf37prod:learning-transaction',S.pack(JSON.stringify({before})));
 assert(S.recover(s));assert.equal(s.getItem('profile'),before[0][1]);assert.equal(s.getItem('backup'),before[1][1]);assert.equal(s.getItem('new-key'),null);assert.equal(s.getItem('hf37prod:learning-transaction'),null);
});

test('S5154 multi-megabyte journal round trips and malformed references fail closed',()=>{
 const rows=Array.from({length:6000},(_,i)=>({id:i,word:'¡Hola! żółć 🦊',day:'2026-12-09',correct:i%4!==0}));
 const history=JSON.stringify(rows),raw=JSON.stringify({before:[['profile',history],['binding',JSON.stringify({base:history,pending:{before:history,after:history}})],['archive',history]]});
 assert(raw.length>2000000);const compressed=S.pack(raw);assert(compressed.length<raw.length/2);assert.equal(S.unpack(compressed),raw);
 assert.throws(()=>S.unpack('hf37lz1:\uE000'),/Uszkodzona/);
 assert.throws(()=>S.unpack('hf37lz1:\uE000'+String.fromCharCode(33,36)),/Uszkodzona/);
});
