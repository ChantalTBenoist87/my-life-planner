// Private events stay in memory for the active session; no AI context or backup includes them.
let appleState={list:null,id:'',events:[],month:'',status:'',generation:0};
function resetApple(){appleState={list:null,id:'',events:[],month:'',status:'',generation:appleState.generation+1};}
function chooseApple(id){
  if(id)data.privateCalendar7=id;else delete data.privateCalendar7;
  loadApple(id);save('Updated private calendar selection');
}
function restoreAppleSelection(){
  if(!session||!baseline||!['Today','Calendar','Ahead','Tasks'].includes(tab))return;
  const id=data.privateCalendar7;
  if(!id){if(appleState.id)resetApple();return;}
  const key=(tab==='Calendar'?eventDate(month):day()).slice(0,7);
  if(appleState.id!==id||appleState.month!==key||appleState.agendaMonth!==extraAgendaMonth())loadApple(id);
}
async function loadApple(id=''){
  const seq=++appleState.generation,owner=session?.user.id;
  if(!owner)return;
  const key=(tab==='Calendar'?eventDate(month):day()).slice(0,7);
  const agendaMonth=extraAgendaMonth();
  Object.assign(appleState,{id,events:[],extraEvents:[],agendaMonth,month:key,status:'Loading iCloud…'});render();
  try{
    const res=await fetch('/api/calendar',{method:'POST',headers:{Authorization:'Bearer '+await tokenCloud(),'Content-Type':'application/json'},body:JSON.stringify(id?{id,month:key}:{})});
    const body=await res.json();
    if(!res.ok)throw Error(body.error||'Calendar unavailable.');
    if(seq!==appleState.generation||session?.user.id!==owner)return;
    if(body.calendars)appleState.list=body.calendars;
    if(id)appleState.events=body.events;
    if(id && agendaMonth){
      const extra=await fetch('/api/calendar',{method:'POST',headers:{Authorization:'Bearer '+await tokenCloud(),'Content-Type':'application/json'},body:JSON.stringify({id,month:agendaMonth})});
      if(seq!==appleState.generation||session?.user.id!==owner)return;
      if(!extra.ok)throw Error('Could not load next month. Refresh Calendar to try again.');
      const next=await extra.json();
      if(seq!==appleState.generation||session?.user.id!==owner)return;
      appleState.extraEvents=next.events.filter(e=>appleDay(e.start).slice(0,7)===agendaMonth);
    }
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
function householdActive(){return !!data.privateCalendar7 && scope5!=='Work';}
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
  const event=row===undefined?[selected||day(),'','','']:data.sheets['Events Calendar'][row];
  const destination=appleState.list?.find(c=>c.id===data.privateCalendar7);
  if(!session||!event)return;
  if(!destination){alert('Open your household calendar and wait for its name to load before saving.');return;}
  copyDestination={id:destination.id,owner:session.user.id,row,snapshot:JSON.stringify(event)};
  $('appleDestination').textContent=destination.name+' · '+Intl.DateTimeFormat().resolvedOptions().timeZone;
  $('appleTitle').value=event[1]||'';
  $('appleStartDay').value=$('appleEndDay').value=eventDate(event[0]);
  $('appleStartTime').value=$('appleEndTime').value='';
  $('appleNotes').value=event[3]||'';
  $('appleCopyStatus').textContent='Check the dates and times. People sharing this calendar will see the event once you save.';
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
    const rows=data.sheets['Events Calendar'];
    if(dest.row!==undefined&&JSON.stringify(rows[dest.row])===dest.snapshot){
      rows.splice(dest.row,1);save('Moved reviewed event to household calendar');
    }
    month=new Date(Number(first.slice(0,4)),Number(first.slice(5,7))-1,1);selected=first;
    $('appleCopyDialog').close();await loadApple(dest.id);
    appleState.status=result.alreadyPresent?'An identical copy was already sent to this calendar.':'Event saved to the household calendar.';render();
  }catch(error){$('appleCopyStatus').textContent=error.message;}
  finally{button.disabled=false;}
}
// This script is loaded after the dialog markup and before the main planner.
document.getElementById('appleCopyForm').onsubmit=confirmAppleCopy;

window.addEventListener('focus',()=>{
  if(session&&tab==='Calendar'&&householdActive()&&!document.querySelector('dialog[open]')&&appleState.status!=='Loading iCloud…')loadApple(data.privateCalendar7);
});

function weekEnd() {
  const date=new Date();
  date.setDate(date.getDate()+6);
  return eventDate(date);
}
function extraAgendaMonth(){
  const end=weekEnd().slice(0,7);
  return ['Tasks','Today'].includes(tab)&&end!==day().slice(0,7)?end:'';
}
function calendarAgenda(brief){
  const today=day(), end=weekEnd(), rows=data.sheets['Events Calendar'];
  const entries=rows.slice(1).filter(row=>visibleEvent7(rows,row)&&(!householdActive()||eventSpace7(rows,row)==='Work'))
    .map(row=>({date:eventDate(row[0]),title:row[1],time:''}));
  if(householdActive()&&appleState.id===data.privateCalendar7){
    const first=appleState.events;
    for(const e of [...first,...(appleState.extraEvents||[]).filter(next=>!first.some(x=>canonical(x)===canonical(next)))]){
      entries.push({date:appleOn(e,today)?today:appleDay(e.start),title:e.title,time:appleTime(e)});
    }
  }
  const soon=entries.filter(e=>e.title&&e.date>=today&&e.date<=end).sort((a,b)=>a.date.localeCompare(b.date)||a.time.localeCompare(b.time));
  if(!soon.length)return '';
  return '<section class="card"><h2>'+(brief?'Coming up · preparation':'Calendar · next 7 days')+'</h2>'+
    (brief?soon.slice(0,3):soon).map(e=>`<article><strong>${esc(e.title)}</strong><br><small>${esc(e.date)} ${esc(e.time)}</small>
      <button type="button" data-title="${esc(e.title)}" data-date="${esc(e.date)}" onclick="planForEvent(this)">Help me prepare</button></article>`).join('')+'</section>';
}
function planForEvent(button){
  if(sending5||pending5||preparingFile){alert('Finish reviewing the current conversation first.');return;}
  if(draft5.trim()&&!confirm('Replace your unsent message with a question about this event?'))return;
  draft5='Help me prepare for '+button.dataset.title+' on '+button.dataset.date+'. What, if anything, should I do beforehand?';
  setTab('Assistant');
}
let plannerEventEdit=null;
function openPlannerEvent(index){
  const rows=data.sheets['Events Calendar'], row=rows[index];
  plannerEventEdit={index,owner:session?.user.id,snapshot:JSON.stringify(row),space:scope5==='Work'?'Work':'Personal'};
  $('plannerEventTitle').value=row?.[1]||'';
  $('plannerEventDay').value=row?eventDate(row[0]):selected||day();
  $('plannerEventNotes').value=row?.[3]||'';
  $('plannerEventStatus').textContent='';
  $('plannerEventDialog').showModal();
}
document.getElementById('plannerEventForm').onsubmit=e=>{
  e.preventDefault();
  const edit=plannerEventEdit,rows=data.sheets['Events Calendar'],title=$('plannerEventTitle').value.trim();
  if(!edit||!session||edit.owner!==session.user.id||!title)return;
  if(JSON.stringify(rows[edit.index])!==edit.snapshot){$('plannerEventStatus').textContent='This event changed. Reopen it before editing.';return;}
  const date=$('plannerEventDay').value;
  const row=rows[edit.index]||Array(rows[0].length).fill('');
  if(edit.index===undefined){
    const col=eventSpaceColumn7(rows,edit.space);
    if(col>=0)row[col]=edit.space;
    rows.push(row);
  }
  if(!row[2]||eventDate(row[0])!==date)row[2]=date?'Confirmed':'To confirm';
  row[0]=date;row[1]=title;row[3]=$('plannerEventNotes').value;
  if(date){month=new Date(date+'T12:00:00');selected=date;}
  $('plannerEventDialog').close();save('Saved calendar event: '+title);
};
for(const id of ['plannerEventDay','appleStartDay','appleEndDay']){
  document.getElementById(id).addEventListener('click',function(){try{this.showPicker?.();}catch{}});
}
document.getElementById('appleStartDay').addEventListener('change',()=>{
  if($('appleEndDay').value<$('appleStartDay').value)$('appleEndDay').value=$('appleStartDay').value;
});
