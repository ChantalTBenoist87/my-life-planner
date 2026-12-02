// Private events stay in memory for the active session; no AI context or backup includes them.
let appleState={list:null,id:'',events:[],month:'',status:'',generation:0};
function resetApple(){appleState={list:null,id:'',events:[],month:'',status:'',generation:appleState.generation+1};}
function chooseApple(id){
  if(id)data.privateCalendar7=id;else delete data.privateCalendar7;
  loadApple(id);save('Updated private calendar selection');
}
function restoreAppleSelection(){
  if(!session||!baseline||!['Today','Calendar','Ahead'].includes(tab))return;
  const id=data.privateCalendar7;
  if(!id){if(appleState.id)resetApple();return;}
  const key=(tab==='Calendar'?eventDate(month):day()).slice(0,7);
  if(appleState.id!==id||appleState.month!==key)loadApple(id);
}
async function loadApple(id=''){
  const seq=++appleState.generation,owner=session?.user.id;
  if(!owner)return;
  const key=(tab==='Calendar'?eventDate(month):day()).slice(0,7);
  Object.assign(appleState,{id,events:[],month:key,status:'Loading iCloud…'});render();
  try{
    const res=await fetch('/api/calendar',{method:'POST',headers:{Authorization:'Bearer '+await tokenCloud(),'Content-Type':'application/json'},body:JSON.stringify(id?{id,month:key}:{})});
    const body=await res.json();
    if(!res.ok)throw Error(body.error||'Calendar unavailable.');
    if(seq!==appleState.generation||session?.user.id!==owner)return;
    if(body.calendars)appleState.list=body.calendars;
    if(id)appleState.events=body.events;
    appleState.status=id?'':body.calendars.length?'Choose a private calendar.':'No calendars found.';
  }catch(e){if(seq===appleState.generation)appleState.status=e.message;}
  finally{if(seq===appleState.generation)render();}
}
function appleDay(raw){
  const match=/^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)(Z)?)?$/.exec(raw);
  if(!match)return '';
  const [,y,m,d,h,min,s,z]=match;
  if(z)return eventDate(new Date(y+'-'+m+'-'+d+'T'+h+':'+min+':'+s+'Z'));
  return y+'-'+m+'-'+d;
}
function appleOn(e,key){
  const start=appleDay(e.start),end=appleDay(e.end);
  if(!start||key<start)return false;
  if(key===start)return true;
  if(e.end.length===8)return key<end;
  if(key===end&&/T000000$/.test(e.end))return false;
  if(key===end&&e.end.endsWith('Z')){
    const time=new Date(e.end.replace(/^(....)(..)(..)T(..)(..)(..)Z$/,'$1-$2-$3T$4:$5:$6Z'));
    return time.getHours()+time.getMinutes()+time.getSeconds()>0;
  }
  return key<=end;
}
function appleTime(e){
  if(e.start.length===8)return 'All day';
  if(e.start.endsWith('Z'))return new Date(e.start.replace(/^(....)(..)(..)T(..)(..)(..)Z$/,'$1-$2-$3T$4:$5:$6Z')).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'});
  return e.start.slice(9,11)+':'+e.start.slice(11,13)+(e.zone?' '+e.zone:'');
}
function applePanel(){
  let a=appleState;
  return '<section class="card"><h2>iCloud Calendar</h2>'+(!a.list?'<button onclick="loadApple()">Open private calendars</button>':
    '<label>Calendar <select onchange="chooseApple(this.value)"><option value="">Choose a calendar</option>'+a.list.map(c=>'<option value="'+esc(c.id)+'" '+(a.id===c.id?'selected':'')+'>'+esc(c.name)+'</option>').join('')+'</select></label>')+
    '<small role="status">'+esc(a.status)+'</small>'+(a.id?'<button onclick="loadApple(appleState.id)">Refresh</button>':'')+'</section>';
}
function appleEntries(dayKey){
  return appleState.events.filter(e=>dayKey?appleOn(e,dayKey):appleDay(e.start).slice(0,7)===appleState.month||appleOn(e,appleState.month+'-01'))
    .sort((a,b)=>a.start.localeCompare(b.start)).map(e=>'<article class="card"><small>iCloud · '+esc(appleDay(e.start))+' · '+esc(appleTime(e))+'</small><div>'+esc(e.title)+'</div></article>').join('');
}
let copyDestination=null;
function openAppleCopy(row){
  const event=data.sheets['Events Calendar'][row],destination=appleState.list?.find(c=>c.id===appleState.id);
  if(!session||!destination||!event)return;
  copyDestination={id:destination.id,owner:session.user.id};
  $('appleDestination').textContent=destination.name+' · '+Intl.DateTimeFormat().resolvedOptions().timeZone;
  $('appleTitle').value=event[1]||'';
  $('appleStartDay').value=$('appleEndDay').value=eventDate(event[0]);
  $('appleStartTime').value=$('appleEndTime').value='';
  $('appleNotes').value=event[3]||'';
  $('appleCopyStatus').textContent='Check the dates and times before copying. Later planner edits stay in the planner.';
  $('appleCopyDialog').showModal();
}
async function confirmAppleCopy(e){
  e.preventDefault();
  const button=$('appleCopyConfirm'),dest=copyDestination;
  if(button.disabled||!dest||dest.owner!==session?.user.id||dest.id!==appleState.id)return;
  const time=$('appleStartTime').value,endTime=$('appleEndTime').value,allDay=!time;
  const first=$('appleStartDay').value,last=$('appleEndDay').value;
  button.disabled=true;
  try{
    if(Boolean(time)!==Boolean(endTime))throw Error('Enter both times, or clear both for an all-day event.');
    const endDay=new Date(last+'T00:00:00Z');endDay.setUTCDate(endDay.getUTCDate()+1);
    const start=allDay?first:new Date(first+'T'+time).toISOString();
    const end=allDay?endDay.toISOString().slice(0,10):new Date(last+'T'+endTime).toISOString();
    if(end<=start)throw Error('Choose an end after the start.');
    const event={title:$('appleTitle').value.trim(),notes:$('appleNotes').value,allDay,start,end};
    const response=await fetch('/api/calendar',{method:'POST',headers:{Authorization:'Bearer '+await tokenCloud(),'Content-Type':'application/json'},
      body:JSON.stringify({operation:'copy',confirmed:true,id:dest.id,event})});
    const result=await response.json();
    if(!response.ok)throw Error(result.error||'Apple did not confirm the copy.');
    if(dest.owner!==session?.user.id)return;
    $('appleCopyDialog').close();await loadApple(dest.id);
    appleState.status=result.alreadyPresent?'An identical copy was already sent to this calendar.':'Event copied to iCloud.';render();
  }catch(error){$('appleCopyStatus').textContent=error.message;}
  finally{button.disabled=false;}
}
// This script is loaded after the dialog markup and before the main planner.
document.getElementById('appleCopyForm').onsubmit=confirmAppleCopy;
