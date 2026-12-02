let attachedPage=null;
let preparingFile=false;
async function chooseAttachment(file) {
  if(!file || preparingFile || sending5 || pending5)return;
  const scope=scope5,thread=current52().id,owner=session?.user.id;
  let pdf,bitmap;
  preparingFile=true;
  try {
    if(file.size>15*1024*1024)throw Error('Choose a file smaller than 15 MB.');
    const canvas=document.createElement('canvas');
    let label=file.name;
    const images=[];
    if(file.type==='application/pdf'||/\.pdf$/i.test(label)){
      const lib=await import('/vendor/pdf/pdf.min.mjs');
      lib.GlobalWorkerOptions.workerSrc='/vendor/pdf/pdf.worker.min.mjs';
      pdf=await lib.getDocument({data:await file.arrayBuffer(),isEvalSupported:false,
        standardFontDataUrl:'/vendor/pdf/standard_fonts/',cMapUrl:'/vendor/pdf/cmaps/',cMapPacked:true,wasmUrl:'/vendor/pdf/wasm/'}).promise;
      let first=1,last=pdf.numPages;
      if(last>6){
        const input=prompt('Choose up to six consecutive pages from this '+last+'-page PDF (for example 1-6).','1-6');
        if(input===null)return;
        const range=/^(\d+)(?:\s*-\s*(\d+))?$/.exec(input.trim());
        if(!range)throw Error('Enter a page number or a range such as 2-5.');
        first=Number(range[1]);last=Number(range[2]||range[1]);
        if(first<1||last>pdf.numPages||last<first||last-first>=6)throw Error('Choose up to six consecutive pages within the PDF.');
      }
      let size=0;
      for(let n=first;n<=last;n++){
        const page=await pdf.getPage(n),unit=page.getViewport({scale:1});
        const viewport=page.getViewport({scale:1800/Math.max(unit.width,unit.height)});
        canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
        await page.render({canvasContext:canvas.getContext('2d'),viewport}).promise;
        const image=canvas.toDataURL('image/jpeg',0.78);
        size+=image.length;
        if(size>2800000)throw Error('These pages are too large to send together. Split the PDF into smaller files.');
        images.push(image);page.cleanup();
      }
      label+=' · '+(first===last?'page '+first:'pages '+first+'–'+last)+' of '+pdf.numPages;
    }else{
      bitmap=await createImageBitmap(file);
      const scale=Math.min(1,1800/Math.max(bitmap.width,bitmap.height));
      canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
      const ctx=canvas.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
    }
    if(!images.length)images.push(canvas.toDataURL('image/jpeg',0.82));
    const image=images.length===1?images[0]:images;
    if(images[0].length>2800000)throw Error('Crop the image or choose a smaller page.');
    if(session?.user.id===owner && scope===scope5 && current52().id===thread && tab==='Assistant')attachedPage={label,image};
  } catch(e){alert(e.message||'Could not read file. Try a PDF, JPEG or PNG.');}
  finally{bitmap?.close();await pdf?.destroy();preparingFile=false;render();}
}
