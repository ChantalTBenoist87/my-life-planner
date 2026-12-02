const sax = require('./vendor/sax');
const origin = 'https://caldav.icloud.com/';
const dav='DAV:', cal='urn:ietf:params:xml:ns:caldav';
function appleURL(value, base=origin) {
  const url = new URL(value,base);
  if(url.protocol!=='https:' || !/^(?:p\d+-)?caldav\.icloud\.com$/.test(url.hostname) || url.port || url.username || url.password || url.search || url.hash)
    throw Error('Invalid Apple calendar address.');
  return url.href;
}
function xml(text) {
  const root={children:[]},stack=[root],parser=sax.parser(true,{xmlns:true});
  parser.ondoctype=()=>{throw Error('Unexpected document type');};
  parser.onopentag=tag=>{const node={name:tag.local,ns:tag.uri,text:'',children:[]};stack.at(-1).children.push(node);stack.push(node);};
  parser.ontext=parser.oncdata=value=>{stack.at(-1).text+=value;};
  parser.onclosetag=()=>stack.pop();parser.write(text).close();return root;
}
function nodes(node,ns,name) {
  return node.children.flatMap(c=>[...(c.name===name&&c.ns===ns?[c]:[]),...nodes(c,ns,name)]);
}
async function davRequest(address,method,body,depth='0') {
  const user=process.env.ICLOUD_APPLE_ID,pass=process.env.ICLOUD_APP_PASSWORD;
  if(!user||!pass)throw Object.assign(Error('Set the iCloud account and app-specific password in Preview settings.'),{status:503});
  let url=appleURL(address);
  for(let i=0;i<3;i++){
    const r=await fetch(url,{method,redirect:'manual',headers:{Depth:depth,'Content-Type':'application/xml',
      Authorization:'Basic '+Buffer.from(user+':'+pass).toString('base64')},body,signal:AbortSignal.timeout(8000)});
    if([301,302,307,308].includes(r.status)){url=appleURL(r.headers.get('location'),url);continue;}
    if(!r.ok)throw Error('Apple calendar request failed.');
    let length=0,parts=[];
    for await(const chunk of r.body){length+=chunk.length;if(length>2e6)throw Error('Calendar result too large.');parts.push(chunk);}
    return {doc:xml(Buffer.concat(parts).toString()),url};
  }
  throw Error('Apple calendar redirect limit reached.');
}
async function property(address,name,ns) {
  const {doc,url}=await davRequest(address,'PROPFIND',`<d:propfind xmlns:d="DAV:" xmlns:c="${cal}"><d:prop><${ns===dav?'d':'c'}:${name}/></d:prop></d:propfind>`);
  const prop=nodes(doc,ns,name)[0],href=prop&&nodes(prop,dav,'href')[0]?.text;
  if(!href)throw Error('Calendar discovery failed.');return appleURL(href,url);
}
async function calendars() {
  const principal=await property(origin,'current-user-principal',dav);
  const home=await property(principal,'calendar-home-set',cal);
  const {doc,url}=await davRequest(home,'PROPFIND',`<d:propfind xmlns:d="DAV:"><d:prop><d:displayname/><d:resourcetype/></d:prop></d:propfind>`,'1');
  return nodes(doc,dav,'response').filter(r=>nodes(r,cal,'calendar').length).map(r=>({
    id:appleURL(nodes(r,dav,'href')[0].text,url),name:nodes(r,dav,'displayname')[0]?.text||'Calendar'
  }));
}
function eventList(ics) {
  const result=[]; let item=null,level=0;
  for(const line of ics.replace(/\r?\n[ \t]/g,'').split(/\r?\n/)){
    if(line==='BEGIN:VEVENT'){item={};level=0;continue;}
    if(!item)continue;
    if(line==='END:VEVENT'){
      if(item.DTSTART&&item.STATUS!=='CANCELLED')result.push({start:item.DTSTART,end:item.DTEND||'',zone:item.zone||'',title:item.SUMMARY||'Busy'});
      item=null;continue;
    }
    if(line.startsWith('BEGIN:')){level++;continue;}if(line.startsWith('END:')){level--;continue;}if(level)continue;
    const i=line.indexOf(':');if(i<1)continue;
    const [key,...params]=line.slice(0,i).split(';');
    if(key==='RRULE')throw Error('Recurring events were not expanded by Apple.');
    if(!['DTSTART','DTEND','SUMMARY','STATUS'].includes(key))continue;
    item[key]=line.slice(i+1).replace(/\\([,;\\nN])/g,(_,c)=>c.toLowerCase()==='n'?'\n':c);
    if(key==='DTSTART')item.zone=(params.find(x=>x.startsWith('TZID='))||'').slice(5).replace(/^"|"$/g,'');
  }
  return result;
}
async function events(id,month){
  if(!/^\d{4}-(0[1-9]|1[012])$/.test(month))throw Object.assign(Error('Invalid month.'),{status:400});
  const start=new Date(month+'-01T00:00:00Z'),end=new Date(start);
  end.setUTCMonth(end.getUTCMonth()+1);start.setUTCDate(0);end.setUTCDate(2);
  const stamp=d=>d.toISOString().replace(/[-:]/g,'').slice(0,15)+'Z';
  const range=`start="${stamp(start)}" end="${stamp(end)}"`;
  const {doc}=await davRequest(id,'REPORT',`<c:calendar-query xmlns:c="${cal}" xmlns:d="DAV:"><d:prop><c:calendar-data><c:expand ${range}/></c:calendar-data></d:prop><c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VEVENT"><c:time-range ${range}/></c:comp-filter></c:comp-filter></c:filter></c:calendar-query>`,'1');
  return nodes(doc,cal,'calendar-data').flatMap(n=>eventList(n.text));
}
module.exports={calendars,events,appleURL,eventList,xml};

// A user-confirmed copy uses a content-derived resource name. Repeating the
// identical request can never overwrite the first copy or create a second one.
async function copyEvent(calendar,event){
  const {createHash}=require('node:crypto');
  const text=(v,n)=>typeof v==='string'&&v.length<=n&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(v);
  const isoDay=v=>typeof v==='string'&&/^\d{4}-\d\d-\d\d$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
  const instant=v=>typeof v==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.000Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
  if(!event||!text(event.title,250)||!event.title.trim()||!text(event.notes,1500)||
    typeof event.allDay!=='boolean'||![event.start,event.end].every(event.allDay?isoDay:instant)||event.end<=event.start){
    throw Object.assign(Error('Check the event title and start and end times.'),{status:400});
  }
  const {title,notes,allDay,start,end}=event;
  const digest=createHash('sha256').update(JSON.stringify([calendar,title,notes,allDay,start,end])).digest('hex');
  const name='my-life-planner-'+digest;
  const prop=v=>v.replace(/\\/g,'\\\\').replace(/\r\n|\r|\n/g,'\\n').replace(/[,;]/g,c=>'\\'+c);
  const date=v=>v.replace(/[-:]/g,'').replace(/\.\d{3}Z$/,'Z');
  const value=allDay?';VALUE=DATE':'';
  const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//My Life Planner//Calendar//EN','BEGIN:VEVENT','UID:'+name+'@my-life-planner',
    'DTSTAMP:'+date(new Date().toISOString()),'DTSTART'+value+':'+date(start),'DTEND'+value+':'+date(end),'SUMMARY:'+prop(title),'DESCRIPTION:'+prop(notes),'END:VEVENT','END:VCALENDAR'];
  // RFC 5545 folds at 75 octets without splitting a Unicode code point.
  const fold=line=>{let length=0,out='';for(const char of line){const n=Buffer.byteLength(char);if(length+n>75){out+='\r\n ';length=1;}out+=char;length+=n;}return out;};
  const target=appleURL(calendar.replace(/\/$/,'')+'/'+name+'.ics');
  const result=await fetch(target,{method:'PUT',redirect:'error',signal:AbortSignal.timeout(10000),
    headers:{'If-None-Match':'*','Content-Type':'text/calendar; charset=utf-8',
      Authorization:'Basic '+Buffer.from(process.env.ICLOUD_APPLE_ID+':'+process.env.ICLOUD_APP_PASSWORD).toString('base64')},
    body:lines.map(fold).join('\r\n')+'\r\n'});
  if(result.status===412)return {copied:false,alreadyPresent:true};
  if(!result.ok)throw Error('Apple declined the copy.');
  return {copied:true};
}
module.exports.copyEvent=copyEvent;
