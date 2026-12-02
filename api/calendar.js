const {authorize}=require('../lib/owner');
const {calendars,events,copyEvent}=require('../lib/caldav');
module.exports=async function(req,res){
  res.setHeader('Cache-Control','private, no-store');
  if(req.method!=='POST')return res.status(405).json({error:'POST required.'});
  try {
    await authorize(req);
    const list=await calendars(),{id,month}=req.body||{};
    if(!id)return res.status(200).json({calendars:list});
    if(!list.some(c=>c.id===id))return res.status(400).json({error:'Select an available calendar.'});
    if(req.body.operation==='copy'&&req.body.confirmed===true)return res.status(200).json(await copyEvent(id,req.body.event));
    if(req.body.operation)return res.status(400).json({error:'Confirm the event before copying.'});
    return res.status(200).json({calendars:list,events:await events(id,month)});
  }catch(e){return res.status(e.status||502).json({error:e.status?e.message:'Apple did not confirm the calendar request. Check access and refresh the calendar.'});}
};
