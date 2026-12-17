// This checker is entirely local. No form submission, storage or analytics events.
const checker=document.getElementById('photo-check');
if(window.crypto?.subtle&&window.File?.prototype.arrayBuffer){
  const inputs=[...checker.querySelectorAll('input')],status=checker.querySelector('[role=status]');
  const details=checker.querySelector('details'),list=checker.querySelector('dl'),clear=checker.querySelector('button');
  let revision=0;
  async function fingerprint(file){
    const digest=await crypto.subtle.digest('SHA-256',await file.arrayBuffer());
    return Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
  }
  async function compare(){
    const current=++revision;
    const files=inputs.map(input=>input.files[0]);
    list.replaceChildren();
    details.hidden=true;
    details.open=false;
    clear.hidden=!files.some(Boolean);
    status.textContent='';
    if(files.some(file=>file&&(!file.size||file.size>32*1024*1024))){
      status.textContent='Choose a non-empty file up to 32 MiB for each photo. For larger files, use a checksum tool on your device.';
      return;
    }
    if(!files.every(Boolean)){
      if(!clear.hidden)status.textContent=files[0]?'Choose the downloaded photo next.':'Choose the original photo next.';
      return;
    }
    status.textContent='Comparing files…';
    try{
      const original=await fingerprint(files[0]);
      if(current!==revision)return;
      const copy=await fingerprint(files[1]);
      if(current!==revision)return;
      for(const [i,hash] of [original,copy].entries()){
        const label=document.createElement('dt'),value=document.createElement('dd');
        label.textContent=(i?'Download':'Original')+' · '+files[i].size.toLocaleString()+' bytes';
        value.textContent=hash;
        list.append(label,value);
      }
      details.hidden=false;
      status.textContent=original===copy
        ?'The files match. Check that you chose the original and its separate download.'
        :'These files differ. Keep your original and check that you downloaded the full file instead of saving a preview.';
    }catch{
      if(current===revision)status.textContent='The browser couldn’t read both files. Clear them and choose two local copies again.';
    }
  }
  checker.addEventListener('change',compare);
  clear.addEventListener('click',()=>{
    for(const input of inputs)input.value='';
    compare();
    inputs[0].focus();
  });
  document.getElementById('manual-check').hidden=true;
  checker.hidden=false;
  compare();
}
