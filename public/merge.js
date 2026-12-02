// Three-way merge for snapshots descended from a known cloud checkpoint.
// Unknown arrays (including sheet rows) are indivisible: never guess row identity.
function mergePlanner(base, local, remote) {
  const equal = (a,b) => canonical(a) === canonical(b);
  const object = v => v && typeof v === 'object' && !Array.isArray(v);
  function merge(b,l,r,path) {
    if (equal(l,r) || equal(b,r)) return l;
    if (equal(b,l)) return r;
    if (object(l) && object(r) && (object(b)||b===undefined)) {
      const out=Object.create(null);
      for (const k of new Set([...Object.keys(l),...Object.keys(r)])) {
        const v=merge(b?.[k],l[k],r[k],path ? path+'.'+k : k);
        if(v!==undefined) out[k]=v;
      }
      return out;
    }
    if (Array.isArray(l) && Array.isArray(r) && (b===undefined || Array.isArray(b))) {
      const key={tasks:x=>x.id,chatThreads52:x=>x.id,projectsV5:x=>JSON.stringify([x.space,x.path]),
        chatV5:x=>x.id||canonical(x),log:x=>canonical(x)}[path];
      if(key){
        const index=xs=>{const m=new Map(xs.map(x=>[key(x),x]));if(m.size!==xs.length)throw Error('Ambiguous '+path);return m;};
        const [old,left,right]=[b||[],l,r].map(index),out=[];
        for(const id of new Set([...right.keys(),...left.keys()])){
          const v=merge(old.get(id),left.get(id),right.get(id),path+'[]');if(v!==undefined)out.push(v);
        }
        if(path==='log')out.sort((a,b)=>b.date.localeCompare(a.date));
        if(path==='chatV5')out.sort((a,b)=>a.at.localeCompare(b.at));
        return out;
      }
    }
    if(path==='chatThreads52[].updated')return [l,r].sort().at(-1);
    throw Error('Concurrent changes to '+path);
  }
  return merge(base,local,remote,'');
}
