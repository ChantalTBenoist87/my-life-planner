const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'../public');
const seed=JSON.parse(fs.readFileSync(path.join(root,'index.html'),'utf8').match(/window.SEED=(.*?);<\/script>/)[1]);
const clone=structuredClone;
function newCloud(){return {row:null,tokens:0,posts:0,requests:[],reply:{reply:'Review',actions:[]}};}
function client(cloud,storage=new Map()){
 const nodes=new Map();
 function node(id){
   if(!nodes.has(id))nodes.set(id,{id,value:'',dataset:{},style:{setProperty(){}},textContent:'',innerHTML:'',classList:{toggle(){},remove(){}},
     append(child){child.parentElement=this},prepend(child){child.parentElement=this},insertAdjacentHTML(pos,html){this.innerHTML+=html;},
     addEventListener(){},focus(){},showModal(){this.open=true},close(){this.open=false},setAttribute(){}});
   return nodes.get(id);
 }
 const errors=[],result=(data,status=200)=>new Response(JSON.stringify(data),{status});
 const fetch=async(address,opts={})=>{
   const url=new URL(address,'https://planner.test'),body=opts.body?JSON.parse(opts.body):null;
   if(url.pathname==='/auth/v1/token'){cloud.tokens++;return result({user:{id:'fixture',email:'owner@test'},access_token:'token',refresh_token:'r'+cloud.tokens,expires_in:3600});}
   if(url.pathname==='/api/assistant'){cloud.requests.push(body);return result(cloud.reply);}
   if(url.pathname==='/rest/v1/planner_data'){
     if(opts.method==='PATCH' && url.searchParams.get('updated_at')!=='eq.'+cloud.row?.updated_at)return result([]);
     if(opts.method==='POST'&&cloud.row)return result({},409);
     if(opts.method==='POST'||opts.method==='PATCH'){cloud.row=clone(body);cloud.posts++;}
     return result(cloud.row?[cloud.row]:[]);
   }
   throw Error('Unexpected fetch: '+url.pathname);
 };
 const context=vm.createContext({crypto:globalThis.crypto,setTimeout(){},clearTimeout(){},setInterval(){},requestAnimationFrame(){},
   navigator:{},console,fetch,structuredClone,TextEncoder,AbortSignal,confirm:()=>true,alert:m=>errors.push(m),SEED:clone(seed),
   document:{getElementById:node,querySelector:q=>q==='main'?node('main'):null,querySelectorAll:()=>[],addEventListener(){},documentElement:node('html'),body:node('body')},
   localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},
   addEventListener(){},plannerConfig:{url:'https://preview.test',key:'fake'}});
 context.window=context;
 for(const file of ['merge','attachments','calendar','planner'])vm.runInContext(fs.readFileSync(path.join(root,file+'.js'),'utf8'),context,{filename:file+'.js'});
 return {run:s=>vm.runInContext(s,context),errors,storage,node,login:()=>vm.runInContext('loginCloud({preventDefault(){}})',context)};
}
const task={id:'old-1',area:'Home',due:'',title:'V5 task',done:false,priority:'Medium',notes:''};
test('empty account initializes, then session restores and refreshes once',async()=>{
 const cloud=newCloud(),a=client(cloud);assert.equal(a.node('welcome6').hidden,false);
 await a.login();assert.equal(cloud.posts,1);assert.equal(cloud.row.data.tasks.length,0);assert.equal(a.node('welcome6').hidden,true);
 const b=client(cloud,a.storage);assert.equal(b.node('welcome6').hidden,true);
 await b.run('session.expires_at=1;Promise.all([tokenCloud(),tokenCloud()])');assert.equal(cloud.tokens,2);
});
test('existing server snapshot hydrates a new device, legacy fields survive save',async()=>{
 const cloud=newCloud();cloud.row={updated_at:'2025-01-01T12:00:00Z',data:{...clone(seed),tasks:[task],custom:{preserve:true},chatV5:[{scope:'All',role:'user',text:'Original history',at:'2025'}]}};
 const a=client(cloud);await a.login();assert.equal(a.run('current52().messages[0].text'),'Original history');
 a.run("toggle('old-1')");await a.run('syncNow()');assert.equal(cloud.row.data.tasks[0].done,true);assert.equal(cloud.row.data.custom.preserve,true);
});
test('concurrent independent changes and chat messages survive two device saves',async()=>{
 const cloud=newCloud(),a=client(cloud),b=client(cloud);await a.login();await b.login();
 a.run("data.tasks.push("+JSON.stringify(task)+");data.chatV5=[chatStamp52('user','From phone')]");
 b.run("data.profile52={personal:'School forms early'};data.chatV5=[chatStamp52('user','From desktop')]");
 await a.run('syncNow()');await b.run('syncNow()');await a.run('syncNow()');
 assert.equal(a.run('data.chatV5.length'),2);assert.equal(a.run('data.profile52.personal'),'School forms early');assert.equal(cloud.row.data.tasks[0].id,'old-1');
});
test('same-field conflict pauses and preserves both versions',async()=>{
 const cloud=newCloud();cloud.row={updated_at:'2025-01-01T00:00:00Z',data:{...clone(seed),tasks:[clone(task)]}};
 const a=client(cloud),b=client(cloud);await a.login();await b.login();a.run("data.tasks[0].title='A'");b.run("data.tasks[0].title='B'");
 await a.run('syncNow()');await b.run('syncNow()');assert.equal(b.run('conflict'),true);assert.equal(b.run('data.tasks[0].title'),'B');assert.equal(cloud.row.data.tasks[0].title,'A');
});
test('approval, discard, stale proposal and separate memory review',async()=>{
 const cloud=newCloud(),a=client(cloud);await a.login();cloud.reply={reply:'Review',actions:[{type:'add_task',title:'School slip',space:'Personal',due:'2026-12-10',actionDate:'2026-12-08'},{type:'add_row',sheet:'Events Calendar',values:['2026-12-10','Nativity','Confirmed','2 pm']}],memorySuggestions:[{section:'personal',text:'Allow two days.'}]};
 const send=()=>a.run("draft5='School letter';send5(false)");
 await send();assert.equal(a.run('data.tasks.length'),0);assert.equal(a.run("data.sheets['Events Calendar'].length"),1);assert.equal(a.run('data.profile52'),undefined);
 assert.match(a.run('actionLabel5(pending5.actions[0])'),/suggested action 2026-12-08/);a.run('discard5()');assert.equal(a.run('data.tasks.length'),0);
 await send();a.run("data.tasks.push("+JSON.stringify(task)+");approve5()");assert.equal(a.run('data.tasks.length'),1);assert.ok(a.errors.pop().includes('Planner changed'));
 a.run('discard5()');await send();a.run('approve5()');assert.equal(a.run("data.sheets['Events Calendar'].length"),2);
 a.run("reviewMemory52(1,0);saveProfile52({preventDefault(){}})");assert.match(a.run("request52('plan',false).context.personalProfile.personal"),/Allow two days/);
});
test('attachment uses regular approval path and raw file is excluded from stored data',async()=>{
 const cloud=newCloud(),a=client(cloud);await a.login();await a.run("attachedPage={label:'School.pdf · page 1',image:'data:image/jpeg;base64,/9j/AAAA'};send5(false)");
 assert.ok(cloud.requests[0].attachment);assert.equal(a.run("JSON.stringify(data).includes('base64')"),false);assert.ok(a.run("data.chatV5[0].text.includes('School.pdf')"));assert.equal(a.run('attachedPage'),null);
});
test('date sections, completion, search and calendar date boundaries',async()=>{
 const cloud=newCloud(),a=client(cloud);await a.login();a.run("data.tasks.push({..."+JSON.stringify(task)+",actionDate:day()})");
 assert.match(a.run('daily6(false)'),/V5 task/);assert.doesNotMatch(a.run('daily6(true)'),/V5 task/);
 a.run("toggle('old-1')");assert.match(a.run('daily6(false)'),/<details class="done6"><summary>Completed \(1\)/);
 assert.equal(a.run("appleOn({start:'20261201',end:'20261203'},'2026-12-03')"),false);
 assert.equal(a.run("appleOn({start:'20261201',end:'20261203'},'2026-12-02')"),true);
});
test('approved correction replaces just the reviewed preference line',async()=>{
 const a=client(newCloud());await a.login();a.run("data.profile52={general:'One day\nKeep evenings free'}".replace('\n','\\n'));
 a.run("data.chatV5=[{scope:'All',role:'assistant',text:'Correction',at:'2026',memorySuggestions:[{section:'general',replaces:'One day',text:'Two days'}]}];reviewMemory52(0,0)");
 assert.ok(a.run("data.profile52.general.startsWith('One day')"));a.run("saveProfile52({preventDefault(){}})");
 assert.equal(a.run('data.profile52.general'),'Two days\nKeep evenings free');
});
test('a pending proposal can be reviewed and approved from a second device',async()=>{
 const cloud=newCloud(),a=client(cloud),b=client(cloud);await a.login();
 cloud.reply={reply:'Review',actions:[{type:'add_task',title:'New task',space:'Personal'}]};
 await a.run("draft5='Add a task';send5(false)");await a.run('syncNow()');await b.login();
 assert.equal(b.run('data.tasks.length'),0);await b.run('reviewProposal7(1)');b.run('approve5()');await b.run('syncNow()');
 assert.equal(cloud.row.data.tasks.length,1);assert.equal(cloud.row.data.chatV5[1].proposal7.status,'applied');
 await a.run('syncNow()');assert.equal(a.run('pending5'),null);
});
test('approved Work event preserves existing rows and stays out of Personal context',async()=>{
 const a=client(newCloud());await a.login();
 a.run("data.sheets['Events Calendar'].push(['2026-12-02','School','','']);scope5='Work';applyActions5(data,[{type:'add_event',title:'Forecast review',space:'Work',date:'2026-12-10',notes:'14:00'}])");
 assert.equal(a.run("data.sheets['Events Calendar'][1].length"),4);assert.match(a.run('daily6(true)+daily6(false)+calendarView()'),/Forecast review/);
 a.run("scope5='Personal'");assert.doesNotMatch(a.run('JSON.stringify(taskContext5())'),/Forecast review/);
});
