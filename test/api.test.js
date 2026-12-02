const {test,afterEach}=require('node:test');
const assert=require('node:assert/strict');
const assistant=require('../api/assistant'),calendar=require('../api/calendar');
const {appleURL,eventList}=require('../lib/caldav');
Object.assign(process.env,{SUPABASE_URL:'https://test.invalid',SUPABASE_PUBLISHABLE_KEY:'fixture',PLANNER_OWNER_EMAIL:'owner@test.invalid',OPENAI_API_KEY:'fixture',ICLOUD_APPLE_ID:'fixture',ICLOUD_APP_PASSWORD:'fixture'});
const originalFetch=global.fetch;
afterEach(()=>{global.fetch=originalFetch});
function mock(...steps){
 const calls=[];
 global.fetch=async(url,init)=>{calls.push({url,init});const response=steps.shift();assert.ok(response,'unexpected fetch');return new Response(typeof response[1]==='string'?response[1]:JSON.stringify(response[1]),{status:response[0]});};
 return calls;
}
async function run(fn,body={},auth='Bearer fixture'){
 const res={setHeader(){},status(code){this.code=code;return this},json(data){this.data=data}};
 await fn({headers:{authorization:auth},method:'POST',body},res);return res;
}
const owner=[200,{id:'1',email:'owner@test.invalid'}],quota=[200,{allowed:true,total:30000}];
const req={message:'Plan this',context:{}},ok=[200,{status:'completed',output:[{content:[{type:'output_text',text:'{"reply":"Review","actions":[]}'}]}]}];
test('unauthenticated request never reaches a provider',async()=>{const calls=mock();assert.equal((await run(assistant,req,'')).code,401);assert.equal(calls.length,0);});
test('owner gate precedes quota and Apple access',async()=>{for(const fn of [assistant,calendar]){const calls=mock([200,{id:'2',email:'other'}]);assert.equal((await run(fn,req)).code,403);assert.equal(calls.length,1);}});
for(const [name,reply,code] of [['denied',[200,{allowed:false,total:0}],429],['malformed',[200,{allowed:'true',total:0}],429],['missing',[404,{}],503]]){
 test(name+' quota prevents upstream work',async()=>{const calls=mock(owner,reply);assert.equal((await run(assistant,req)).code,code);assert.equal(calls.length,2);});
}
test('oversized context and invalid attachment fail before reservation',async()=>{for(const [body,code] of [[{...req,context:{text:'x'.repeat(16000)}},413],[{...req,attachment:'https://example.org'},400]]){const calls=mock(owner);assert.equal((await run(assistant,body)).code,code);assert.equal(calls.length,1);}});
for(const [mode,fields,amount,model] of [['standard',{},3000,'gpt-4.1-nano'],['deep',{deep:true},30000,'gpt-4.1-mini'],['document',{attachment:'data:image/jpeg;base64,/9j/AAAA'},30000,'gpt-4.1-mini']]){
 test(mode+' request reserves first and forwards a bounded Responses payload',async()=>{const calls=mock(owner,quota,ok);assert.equal((await run(assistant,{...req,...fields})).code,200);
 assert.equal(JSON.parse(calls[1].init.body).amount,amount);const body=JSON.parse(calls[2].init.body);assert.equal(body.model,model);assert.equal(body.store,false);assert.equal(body.max_output_tokens,1600);
 if(fields.attachment)assert.equal(body.input[0].content[1].image_url,fields.attachment);
 });
}
test('incomplete response fails without retry',async()=>{const calls=mock(owner,quota,[200,{status:'incomplete'}]);assert.equal((await run(assistant,req)).code,502);assert.equal(calls.length,3);});
test('calendar redirect allowlist',()=>{assert.equal(appleURL('/abc/'),'https://caldav.icloud.com/abc/');for(const url of ['https://example.org','http://caldav.icloud.com','https://user@caldav.icloud.com','https://caldav.icloud.com:8000'])assert.throws(()=>appleURL(url));});
const envelope=body=>[207,'<d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:response>'+body+'</d:response></d:multistatus>'];
const discovery=[envelope('<d:current-user-principal><d:href>/p/</d:href></d:current-user-principal>'),envelope('<c:calendar-home-set><d:href>https://p12-caldav.icloud.com/home/</d:href></c:calendar-home-set>'),envelope('<d:href>/home/work/</d:href><d:displayname>School &amp; home</d:displayname><d:resourcetype><c:calendar/></d:resourcetype>')];
test('private calendar discovery, month report and folded event text',async()=>{const calls=mock(owner,...discovery,envelope('<c:calendar-data>BEGIN:VEVENT\nDTSTART;VALUE=DATE:20261201\nSUMMARY:School\n  play\nEND:VEVENT</c:calendar-data>'));const r=await run(calendar,{id:'https://p12-caldav.icloud.com/home/work/',month:'2026-12'});assert.equal(r.code,200);assert.equal(r.data.events[0].title,'School play');assert.equal(calls[4].init.method,'REPORT');assert.match(calls[4].init.body,/c:expand/);});
test('foreign calendar selection is rejected',async()=>{mock(owner,...discovery);assert.equal((await run(calendar,{id:'https://example.org'})).code,400);});
test('cancelled event and alarm titles stay out of display',()=>{assert.deepEqual(eventList('BEGIN:VEVENT\nDTSTART:20261201\nSTATUS:CANCELLED\nEND:VEVENT'),[]);assert.equal(eventList('BEGIN:VEVENT\nDTSTART:20261201\nSUMMARY:Meeting\nBEGIN:VALARM\nSUMMARY:Reminder\nEND:VALARM\nEND:VEVENT')[0].title,'Meeting');});
test('multiple PDF pages go in order in one reserved call',async()=>{const imgs=['data:image/jpeg;base64,/9j/AAAA','data:image/jpeg;base64,/9j/BBBB'];const calls=mock(owner,quota,ok);assert.equal((await run(assistant,{...req,attachment:imgs})).code,200);assert.deepEqual(JSON.parse(calls[2].init.body).input[0].content.slice(1).map(p=>p.image_url),imgs);assert.equal(calls.length,3);});
test('iCloud copy needs confirmation and targets only a discovered calendar',async()=>{
 const id='https://p12-caldav.icloud.com/home/work/';
 const event={title:'School, play',notes:'Hall\nDoors at 2',allDay:true,start:'2026-12-10',end:'2026-12-11'};
 let calls=mock(owner,...discovery);assert.equal((await run(calendar,{id,event,operation:'copy'})).code,400);assert.equal(calls.length,4);
 calls=mock(owner,...discovery,[201,'']);const req={id,event,operation:'copy',confirmed:true};
 assert.equal((await run(calendar,req)).data.copied,true);
 const first=calls[4];assert.equal(first.init.method,'PUT');assert.equal(first.init.headers['If-None-Match'],'*');assert.match(first.init.body,/DTEND;VALUE=DATE:20261211/);assert.match(first.init.body,/School\\, play/);
 calls=mock(owner,...discovery,[412,'']);assert.equal((await run(calendar,req)).data.alreadyPresent,true);assert.equal(calls[4].url,first.url);
});
