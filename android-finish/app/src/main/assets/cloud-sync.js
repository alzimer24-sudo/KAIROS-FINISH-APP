/* KAIROS Cloud: explicit publication of one saved training, never automatic. */
(()=>{
'use strict';
const JOURNAL='kairos.finish.cloud.journal.v1';
const DIRECTORY='kairos.finish.cloud.directory.v1';
function cacheGroup(id,name,athletes){const old=JSON.parse(localStorage.getItem(DIRECTORY)||'{}');old[id]={id,name,downloaded_at:new Date().toISOString(),athletes:athletes.map(a=>({id:a.id,display_name:a.display_name,category:a.category,active:a.active}))};localStorage.setItem(DIRECTORY,JSON.stringify(old));window.dispatchEvent(new Event('kairos-cloud-directory'));}
const readJournal=()=>JSON.parse(localStorage.getItem(JOURNAL)||'{}');
const writeJournal=(id,entry)=>{const j=readJournal();j[id]=entry;localStorage.setItem(JOURNAL,JSON.stringify(j));};
const snapshot=()=>window.KAIROS_TRAININGS.cloudSnapshot(document.getElementById('training-select').value);
const buildPayload=(s,group,discipline,mappings)=>{
 if(!s||!Array.isArray(s.results)||!s.results.length||!group)throw Error('Seleziona un allenamento e un gruppo.');
 const ids=new Map(),used=new Set();
 for(const r of s.results){
   const athlete=r.cloud_athlete_id||mappings[String(r.bib)];
   if(r.cloud_athlete_id&&mappings[String(r.bib)]&&mappings[String(r.bib)]!==r.cloud_athlete_id)throw Error('Identità Cloud già registrata: non modificabile.');
   if(!athlete)throw Error('Associa il pettorale '+r.bib+' all’atleta Cloud.');
   if(ids.has(r.bib)&&ids.get(r.bib)!==athlete)throw Error('Associazione incoerente.');
   if(!ids.has(r.bib)&&used.has(athlete))throw Error('Uno stesso atleta Cloud è associato a più pettorali.');
   ids.set(r.bib,athlete);used.add(athlete);
 }
 if(s.group&&s.group!==group)throw Error('Gruppo diverso da quello registrato nell’allenamento.');
 return {p_group:group,p_local_id:s.id,p_title:s.title,p_date:s.date,p_discipline:discipline||null,p_results:s.results.map(({cloud_athlete_id,...r})=>({...r,athlete_id:cloud_athlete_id||mappings[String(r.bib)]})).sort((a,b)=>a.bib-b.bib||a.run_number-b.run_number||a.local_run_id.localeCompare(b.local_run_id))};
};
document.addEventListener('DOMContentLoaded',()=>{
 const root=document.getElementById('kairos-cloud-panel');
 if(!root||!window.AndroidCloud)return;
 const training=document.getElementById('training-select');
 root.innerHTML='<div style="border-top:1px solid #34779e;margin-top:14px;padding-top:12px"><h3>COLLEGAMENTO CLOUD</h3><p class="small">Accedi con l’account allenatore. Pubblica solo un allenamento concluso e controllato. I risultati pubblicati sono immutabili.</p><div id="kc-login"><label>Email<input id="kc-email" type="email" autocomplete="username"></label><label>Password<input id="kc-password" type="password" autocomplete="current-password"></label><button type="button" class="blue" id="kc-enter">ACCEDI AL CLOUD</button></div><div id="kc-work" hidden><button type="button" class="ghost" id="kc-exit">ESCI DAL CLOUD</button><label>Gruppo Cloud<select id="kc-group"></select></label><button type="button" class="blue" id="kc-load">SCARICA ANAGRAFICA DEL GRUPPO</button><label>Disciplina<select id="kc-discipline"><option value="">Non specificata</option><option>SL</option><option>GS</option><option>SG</option><option>DH</option><option>ALTRO</option></select></label><div id="kc-mapping"></div><button type="button" class="primary" id="kc-publish" disabled>PUBBLICA ALLENAMENTO SUL CLOUD</button><button type="button" class="blue" id="kc-retry" hidden>RIPROVA INVIO IDENTICO</button></div><p id="kc-status" class="small" role="status">Nessun invio automatico.</p></div>';
 const $=id=>root.querySelector('#kc-'+id);
 let busy=false,authenticated=false,mappedSnapshot=null,loadedGroup=null,athletes=[],activePublish=null,wasPending=false;
 const status=m=>$('status').textContent=m;
 function send(action,body={}){if(busy)return false;busy=true;render();try{window.AndroidCloud.request(action,JSON.stringify(body));return true;}catch(e){busy=false;render();status('Cloud non disponibile.');return false;}}
 function render(){
  const entry=readJournal()[training.value];
  $('login').hidden=authenticated;$('work').hidden=!authenticated;
  $('enter').disabled=busy;$('exit').disabled=busy;$('load').disabled=busy||!$('group').value;
  $('group').disabled=busy;$('discipline').disabled=busy;
  $('publish').hidden=!!entry;$('retry').hidden=entry?.state!=='pending';
  $('retry').disabled=busy;$('publish').disabled=busy||!mappedSnapshot||loadedGroup!==$('group').value;
  if(entry?.state==='published')status('PUBBLICATO · '+entry.count+' risultati · '+entry.published_at+'. Eventuali modifiche locali non cambiano la pubblicazione.');
  else if(entry?.state==='pending'&&!busy)status('Invio non confermato. Riprovare il pacchetto identico salvato (non una versione modificata).');
  root.querySelectorAll('#kc-mapping select').forEach(el=>el.disabled=busy||el.dataset.fixed==='true');
 }
 function option(value,label){const el=document.createElement('option');el.value=value;el.textContent=label;return el;}
 function clearMapping(){mappedSnapshot=null;loadedGroup=null;athletes=[];$('mapping').replaceChildren();render();}
 function showMapping(){
  const s=snapshot();if(s.group&&s.group!==$('group').value)throw Error('Scegli il gruppo originale dell’allenamento.');mappedSnapshot=s;loadedGroup=$('group').value;
  const seen=new Map();
  for(const r of s.results){
   if(seen.has(r.bib)&&seen.get(r.bib)!==r.athlete_name)throw Error('Nome incoerente per pettorale '+r.bib);
   seen.set(r.bib,r.athlete_name);
  }
  const holder=$('mapping');holder.replaceChildren();
  const note=document.createElement('p');note.className='small';note.textContent=s.title+' · '+s.date+' · '+s.results.length+' risultati. Gli atleti già collegati sono riconosciuti. Associa soltanto quelli mancanti.';holder.appendChild(note);
  for(const [bib,name] of [...seen].sort((a,b)=>a[0]-b[0])){
   const label=document.createElement('label');label.textContent='#'+bib+' · '+name;
   const select=document.createElement('select');select.dataset.bib=String(bib);select.appendChild(option('','Seleziona atleta Cloud'));
   for(const a of athletes)select.appendChild(option(a.id,a.display_name+(a.category?' · '+a.category:'')+(a.active?'':' · non attivo')+' · '+a.id.slice(-6)));
   const ids=[...new Set(s.results.filter(r=>r.bib===bib&&r.cloud_athlete_id).map(r=>r.cloud_athlete_id))];
   if(ids.length>1)throw Error('Identità incoerente nel pettorale '+bib);
   if(ids.length){if(!athletes.some(a=>a.id===ids[0]))throw Error('Atleta registrato non più associato al gruppo: verifica su Cloud.');select.value=ids[0];select.dataset.fixed='true';label.textContent+=' · ✓ già associato';}
   label.appendChild(select);holder.appendChild(label);
  }
  render();
 }
 $('enter').onclick=()=>{const email=$('email').value.trim(),password=$('password').value;$('password').value='';if(!email||!password){status('Inserisci email e password.');return;}status('Accesso in corso…');send('login',{email,password});};
 $('exit').onclick=()=>send('logout');
 $('group').onchange=()=>clearMapping();
 training.addEventListener('change',()=>{clearMapping();render();});
 $('load').onclick=()=>{clearMapping();if(!$('group').value)return;status('Lettura atleti del gruppo…');send('athletes',{group:$('group').value});};
 function startPublish(payload,prior){
  if(busy)return;
  // A retry sends precisely the saved payload, even after app restart.
  const s=snapshot();
  if(s.id!==payload.p_local_id)throw Error('Allenamento selezionato cambiato.');
  if(!confirm((prior?'Riprovare l’invio IDENTICO già salvato?':'Pubblicare definitivamente '+payload.p_results.length+' risultati di '+payload.p_title+' nel gruppo '+$('group').selectedOptions[0].textContent+'?')+' Gli utenti autorizzati potranno consultarli. La pubblicazione non sarà modificabile.'))return;
  writeJournal(payload.p_local_id,{state:'pending',payload});
  activePublish=payload;wasPending=prior;status('Invio in corso…');
  send('publish',payload);
 }
 $('publish').onclick=()=>{try{
   const fresh=snapshot();
   if(!mappedSnapshot||JSON.stringify(fresh)!==JSON.stringify(mappedSnapshot)||loadedGroup!==$('group').value)throw Error('L’allenamento è cambiato: ricarica gli atleti e le associazioni.');
   const map={};root.querySelectorAll('#kc-mapping select').forEach(el=>map[el.dataset.bib]=el.value);
   startPublish(buildPayload(fresh,loadedGroup,$('discipline').value,map),false);
  }catch(e){status(e.message);}};
 $('retry').onclick=()=>{try{const entry=readJournal()[training.value];if(entry?.state==='pending')startPublish(entry.payload,true);}catch(e){status(e.message);}};
 window.KAIROS_CLOUD_RESPONSE=raw=>{
  let r;try{r=JSON.parse(raw);}catch(e){busy=false;status('Risposta Cloud non valida.');render();return;}
  busy=false;
  try{
   if(r.status===401){authenticated=false;clearMapping();}
   if(r.action==='publish'&&activePublish){
    const p=activePublish;activePublish=null;
    const receipt=Array.isArray(r.data)?r.data[0]:null;
    if(r.status===200&&receipt?.session_id&&receipt?.published_at&&Number(receipt.result_count)===p.p_results.length){
     writeJournal(p.p_local_id,{state:'published',session_id:receipt.session_id,published_at:receipt.published_at,count:Number(receipt.result_count)});
     status('Pubblicazione confermata dal Cloud.');
    }else{
     // Only discard the journal after an unambiguous initial client rejection.
     // A timeout or retry may have committed; never create a different payload.
     if(!wasPending&&[400,401,403,422].includes(r.status)){const j=readJournal();delete j[p.p_local_id];localStorage.setItem(JOURNAL,JSON.stringify(j));}
     status(r.message||'Conferma incompleta: riprovare lo stesso pacchetto.');
    }
    render();return;
   }
   if(r.status!==200){render();status(r.message||'Errore Cloud');return;}
   if(r.action==='login'){authenticated=true;status('Accesso riuscito. Caricamento gruppi…');render();setTimeout(()=>send('groups'),100);return;}
   if(r.action==='groups'){$('group').replaceChildren(option('','Seleziona gruppo Cloud'));for(const g of r.data)$('group').appendChild(option(g.id,g.name+' · '+g.organization_id.slice(-6)));const t=window.KAIROS_TRAININGS.reportSnapshot(training.value);const linked=[...new Set((t?.runs||[]).filter(r=>r.cloud_athlete_id&&r.status!=='CANCELLED').map(r=>r.cloud_group_id))];if(linked.length===1&&r.data.some(g=>g.id===linked[0]))$('group').value=linked[0];status(r.data.length?'Seleziona il gruppo e scarica l’anagrafica.':'Nessun gruppo accessibile.');}
   if(r.action==='athletes'){athletes=r.data;cacheGroup($('group').value,$('group').selectedOptions[0].textContent,athletes);try{showMapping();status(athletes.length?'Anagrafica salvata offline. Verifica le associazioni mancanti.':'Nessun atleta associato al gruppo.');}catch(e){mappedSnapshot=null;loadedGroup=null;$('mapping').replaceChildren();status('Anagrafica salvata offline. Vai in Atleti e pettorali per preparare la lista. '+e.message);}}
   if(r.action==='logout'){authenticated=false;clearMapping();status('Disconnesso dal Cloud.');}
   render();
  }catch(e){render();status(e.message);}
 };
 try{render();}catch(e){status('Registro locale Cloud non leggibile. Nessun invio eseguito.');}
});
})();