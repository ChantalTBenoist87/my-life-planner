"""Runs the release frontend in WebKitGTK using a test-only loopback HTTP service."""
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit,parse_qs
from reportlab.pdfgen import canvas
from PIL import Image
import threading,subprocess,json,io,os
root=Path(__file__).resolve().parents[1]
row=None
finished=threading.Event()
outcome=None
script=r"""
(async()=>{
 const frame=document.querySelector('iframe');
 const check=(v,msg)=>{if(!v)throw Error(msg)};
 async function until(fn,why){for(let i=0;i<180;i++){if(fn())return;await new Promise(r=>setTimeout(r,50))}throw Error('Timeout: '+why)}
 async function run(width){
 frame.style.width=width+'px';frame.style.height='700px';
 frame.src='/index.html?size='+width;
 await new Promise(r=>frame.onload=r);
 const w=frame.contentWindow,d=frame.contentDocument,$=id=>d.getElementById(id);
 const state=expr=>w.eval(expr);
 w.alert=m=>{window.lastAlert=m};w.confirm=()=>true;w.prompt=()=> '1';
 if(width===390){
 check(!$('welcome6').hidden,'welcome');$('cloudemail').value='owner@test.invalid';$('cloudpass').value='test';
 $('loginform').requestSubmit();
 }
 await until(()=>$('syncbadge').textContent.includes('Synced'),'signed in');
 const nav=t=>[...$('nav').querySelectorAll('button')].find(b=>b.textContent===t).click();
 nav('Assistant');check($('aiMessage5'),'chat');
 if(width===390){
 for(const name of ['screenshot.png','letter.pdf']){
 const blob=await(await fetch('/fixture/'+name)).blob();
 const dt=new w.DataTransfer();dt.items.add(new w.File([blob],name,{type:blob.type}));
 const picker=d.querySelector('.filepick input');picker.files=dt.files;picker.dispatchEvent(new w.Event('change'));
 await until(()=>d.querySelector('.attachment')?.textContent.includes(name),'attach '+name+' '+(window.lastAlert||''));
 }
 $('aiMessage5').value='Extract the school letter';$('aiMessage5').dispatchEvent(new w.Event('input'));
 d.querySelector('[onclick="send5(false)"]').click();await until(()=>d.querySelector('[onclick="approve5()"]'),'proposal');
 check(state('data.tasks.length')===0,'premature changes');
 check($('chatFeed51').textContent.includes('suggested action'),'date approval');
 d.querySelector('[onclick="approve5()"]').click();check(state('data.tasks.length')===1,'task creation');
 d.querySelector('.memory-suggestion52 button').click();d.querySelector('#profileDialog52 button.primary').click();
 check(state('data.profile52.personal').includes('School forms'),'memory review');
 frame.style.height='435px';await new Promise(r=>setTimeout(r,100));
 await until(()=>{const rect=$('aiMessage5').getBoundingClientRect();return rect.top>=0 && rect.bottom<=w.innerHeight},'resized composer bounds');
 const rect=$('aiMessage5').getBoundingClientRect();
 check(rect.top>=0&&rect.bottom<=w.innerHeight,'composer outside resized viewport '+JSON.stringify({top:rect.top,bottom:rect.bottom,height:w.innerHeight,vv:w.visualViewport.height,main:d.querySelector('main').getBoundingClientRect().toJSON(),feed:$('chatFeed51').getBoundingClientRect().toJSON()}));
 check(d.documentElement.scrollWidth<=w.innerWidth,'horizontal overflow');
 nav('Today');d.querySelector('.task input').click();check(!d.querySelector('.done6').open,'completed group');
 nav('Planning ahead');check($('view').textContent.includes('School play'),'ahead event');
 await until(()=>state('canonical(data)===synced'),'cloud save');
 }else{
 d.querySelector('[onclick="openHistory52()"]').click();$('search52').value='school letter';$('search52').dispatchEvent(new w.Event('input'));
 check(d.querySelectorAll('.history-item52').length===1,'history search');
 w.prompt=()=> 'School letters';d.querySelector('[onclick^="renameThread52"]').click();
 check(d.querySelector('.history-item52').textContent.includes('School letters'),'thread rename');d.querySelector('.history-item52').click();
 check($('chatFeed51').textContent.includes('letter.pdf'),'persisted conversation');
 nav('Today');d.querySelector('[onclick="setTab(\'Calendar\')"]').click();d.querySelector('[onclick="loadApple()"]').click();
 await until(()=>d.querySelector('#view select'),'calendars');const select=d.querySelector('#view select');select.value='family';select.dispatchEvent(new w.Event('change'));
 await until(()=>$('view').textContent.includes('Private event'),'calendar');check(!state("JSON.stringify(data).includes('Private event')"),'private calendar leakage');
 if(!d.querySelector('[onclick^="openAppleCopy"]'))w.moveMonth(1);
 await until(()=>d.querySelector('[onclick^="openAppleCopy"]'),'calendar copy control');
 const copy=d.querySelector('[onclick^="openAppleCopy"]');copy.closest('details').open=true;copy.click();
 check($('appleCopyDialog').open && $('appleTitle').value==='School play','calendar copy review');
 $('appleCopyConfirm').click();await until(()=>$('view').textContent.includes('Event copied to iCloud.'),'confirmed copy');
 }
 }
 try{await run(390);await run(1360);await fetch('/result',{method:'POST',body:JSON.stringify({ok:true})});}
 catch(e){await fetch('/result',{method:'POST',body:JSON.stringify({error:String(e),alert:window.lastAlert,stack:e.stack})});}
})();
"""
class Handler(SimpleHTTPRequestHandler):
    def __init__(self,*args,**kw):super().__init__(*args,directory=str(root/'public'),**kw)
    def log_message(self,*a): pass
    def reply(self,body,kind='application/json'):
        if kind=='application/json':body=json.dumps(body)
        if isinstance(body,str):body=body.encode()
        self.send_response(200);self.send_header('Content-Type',kind);self.send_header('Content-Length',str(len(body)));self.end_headers();self.wfile.write(body)
    def do_GET(self):
        p=urlsplit(self.path).path
        if p=='/run':self.reply('<iframe></iframe><script>'+script+'</script>','text/html')
        elif p=='/config.js':self.reply('window.plannerConfig={url:location.origin,key:"test"}','text/javascript')
        elif p=='/rest/v1/planner_data':self.reply([row] if row else [])
        elif p.startswith('/fixture/'):
            buf=io.BytesIO()
            if p.endswith('.pdf'):
                doc=canvas.Canvas(buf);doc.drawString(30,600,'School play on Friday');doc.showPage();doc.drawString(30,600,'Return slip by Thursday');doc.showPage();doc.save();self.reply(buf.getvalue(),'application/pdf')
            else:Image.new('RGB',(640,480),'green').save(buf,'PNG');self.reply(buf.getvalue(),'image/png')
        else:super().do_GET()
    def do_POST(self):
        global row,outcome
        b=json.loads(self.rfile.read(int(self.headers.get('Content-Length',0))) or '{}')
        p=urlsplit(self.path).path
        if p=='/auth/v1/token':self.reply({'user':{'id':'fixture','email':'owner@test.invalid'},'refresh_token':'refresh','access_token':'fixture','expires_in':3600})
        elif p=='/rest/v1/planner_data':row=b;self.reply([row])
        elif p=='/api/calendar':
            if b.get('operation')=='copy':
                assert b['confirmed'] and b['event']['title']=='School play' and b['event']['allDay']
                return self.reply({'copied':True})
            self.reply({'events':[{'title':'Private event','start':__import__('datetime').date.today().strftime('%Y%m')+'05','end':'','zone':''}]} if b.get('id') else {'calendars':[{'id':'family','name':'Family'}]})
        elif p=='/api/assistant':
            assert len(b['attachment'])==2 and all(page.startswith('data:image/jpeg;base64,/9j/') for page in b['attachment'])
            self.reply({'reply':'Review school letter','actions':[{'type':'add_task','title':'Slip','space':'Personal','actionDate':b['date'],'due':'2099-01-01'},{'type':'add_row','sheet':'Events Calendar','values':[( __import__('datetime').date.fromisoformat(b['date'])+__import__('datetime').timedelta(days=1)).isoformat(),'School play','Confirmed','14:30']}],'memorySuggestions':[{'text':'School forms early','section':'personal'}]})
        elif p=='/result':outcome=b;self.reply({});finished.set()
        else:self.send_error(404)
    do_PATCH=do_POST
server=ThreadingHTTPServer(('127.0.0.1',0),Handler)
threading.Thread(target=server.serve_forever,daemon=True).start()
proc=subprocess.Popen([os.environ.get('WEBKIT_BROWSER','/usr/lib/x86_64-linux-gnu/webkit2gtk-4.1/MiniBrowser'),f'http://127.0.0.1:{server.server_port}/run'])
try:
    if not finished.wait(45): raise RuntimeError('WebKit test timed out')
    assert outcome.get('ok'),outcome
    print('PASS WebKit mobile and desktop UI, real PDF and PNG preparation, approvals, memory, restored session, history, calendar and composer bounds')
finally:
    proc.terminate();server.shutdown()
