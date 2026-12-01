/* Unified attendance editor. Directory != today's roster. */
(()=>{
'use strict';
const DIRECTORY='kairos.finish.cloud.directory.v1',CSV_LIBRARY='kairos.finish.csv.library.v1';
const read=(key,fallback)=>JSON.parse(localStorage.getItem(key)||JSON.stringify(fallback));
const normal=s=>String(s||'').trim().normalize('NFC').replace(/\s+/g,' ').toLocaleLowerCase('it');
const samePerson=(a,b)=>a.cloud_athlete_id&&b.cloud_athlete_id?a.cloud_athlete_id===b.cloud_athlete_id:!!(a.local_library_id&&a.local_library_id===b.local_library_id);
function addPresent(existing,runs,selected){
 const result=existing.map(a=>({...a})),added=[],used=new Set([...existing,...runs].map(a=>Number(a.bib)).filter(Number.isInteger));
 const groups=new Set([...existing,...runs.filter(r=>r.status!=='CANCELLED')].filter(a=>a.cloud_athlete_id).map(a=>a.cloud_group_id));
 let next=1;
 for(const raw of selected){
  if(!raw||!String(raw.name||'').trim())throw Error('Nome atleta mancante.');
  if(result.some(a=>samePerson(a,raw)))continue;
  if(raw.cloud_athlete_id){if(!raw.cloud_group_id)throw Error('Gruppo Cloud mancante.');groups.add(raw.cloud_group_id);if(groups.size>1)throw Error('I risultati Cloud di un allenamento appartengono a un solo gruppo. Usa un altro allenamento per un gruppo diverso.');}
  const historical=runs.filter(r=>samePerson(r,raw)&&r.status!=='CANCELLED');
  let bib;
  if(historical.length){
   const old=historical[0];bib=Number(old.bib);
   if(historical.some(r=>Number(r.bib)!==bib)||result.some(a=>Number(a.bib)===bib))throw Error('Pettorale storico non disponibile per '+raw.name+'.');
   raw.name=old.name;raw.cat=old.cat||'';
  }else{
   while(used.has(next)&&next<=99999)next++;
   if(next>99999)throw Error('Non ci sono altri pettorali disponibili.');
   bib=next++;
  }
  const athlete={...raw,name:String(raw.name).trim(),cat:String(raw.cat||'').trim(),bib};used.add(bib);result.push(athlete);added.push(athlete);
 }
 return {roster:result,added};
}
function parseCsv(text){
 text=String(text||'').replace(/^\uFEFF/,'');
 if(text.length>2000000)throw Error('CSV troppo grande.');
 const first=text.split(/\r?\n/).find(l=>l.trim())||'';
 const delim=first.includes(';')?';':first.includes('\t')?'\t':',';
 const rows=[];let row=[],cell='',quoted=false;
 for(let i=0;i<text.length;i++){
  const c=text[i];
  if(c==='"'){if(quoted&&text[i+1]==='"'){cell+='"';i++;}else quoted=!quoted;}
  else if(!quoted&&c===delim){row.push(cell.trim());cell='';}
  else if(!quoted&&(c==='\n'||c==='\r')){if(c==='\r'&&text[i+1]==='\n')i++;row.push(cell.trim());if(row.some(Boolean))rows.push(row);row=[];cell='';}
  else cell+=c;
 }
 if(quoted)throw Error('CSV non valido: virgolette non chiuse.');
 row.push(cell.trim());if(row.some(Boolean))rows.push(row);
 if(!rows.length)throw Error('CSV vuoto.');
 const header=rows[0].map(normal),idx=(...names)=>header.findIndex(h=>names.includes(h));
 const full=idx('nome e cognome','nome cognome','cognome e nome','atleta','nominativo','athlete_name','display_name','name');
 const firstName=idx('nome','first_name'),surname=idx('cognome','last_name'),cat=idx('categoria','category','cat'),bib=idx('pettorale','bib','numero');
 const hasHeader=full>=0||firstName>=0||surname>=0||cat>=0||bib>=0;
 if(hasHeader)rows.shift();
 const people=rows.map((r,i)=>{
  let name,category;
  if(hasHeader){name=full>=0?r[full]:[firstName>=0?r[firstName]:'',surname>=0?r[surname]:''].filter(Boolean).join(' ');category=cat>=0?r[cat]:'';}
  else{const old=/^\d+$/.test(r[0]||'')&&r.length>1;name=r[old?1:0];category=r[old?2:1];}
  if(!name||!String(name).trim())throw Error('Nome mancante alla riga '+(i+1+(hasHeader?1:0))+'.');
  if(name.length>140||String(category||'').length>80)throw Error('Nome o categoria troppo lunghi alla riga '+(i+1+(hasHeader?1:0))+'.');
  return {name:String(name).trim(),cat:String(category||'').trim()};
 });
 if(!people.length||people.length>5000)throw Error('Il CSV deve contenere da 1 a 5000 atleti.');
 return people;
}
function suggestions(a,group){if(!group)return null;const matches=group.athletes.filter(x=>x.active&&normal(x.display_name)===normal(a.name));return matches.length===1?matches[0]:null;}
document.addEventListener('DOMContentLoaded',()=>{
 const root=document.getElementById('cloud-roster-prep'),T=window.KAIROS_TRAININGS,M=window.KAIROS_LOCAL;
 if(!root||!T||!M?.real)return;
 root.innerHTML='<style>#cloud-roster-prep{margin:0;padding:14px}#cloud-roster-prep .present-choice{display:grid;grid-template-columns:24px minmax(0,1fr);align-items:center;gap:12px;padding:12px 0;border-top:1px solid var(--race-border,#34779e)}#cloud-roster-prep .present-choice input[type=checkbox]{width:22px;height:22px;margin:0;padding:0;accent-color:#079e53}#cloud-roster-prep .present-choice span{overflow-wrap:anywhere}#cloud-roster-prep .present-choice small{display:block;color:var(--race-muted,#bad2e6);font-size:12px}#cloud-roster-prep .present-add{background:#087e39!important;color:#fff!important;border-color:#65ee99!important;width:100%;margin-top:8px}#cloud-roster-prep .present-block{padding:12px 0;border-top:1px solid var(--race-border,#34779e);margin-top:12px}#cloud-roster-prep .present-field{display:block;width:100%;margin:7px 0;min-height:48px}#cloud-roster-prep .present-list{max-height:52vh;overflow:auto}#cloud-roster-prep .present-row{display:flex;align-items:center;justify-content:space-between;gap:9px;padding:10px 0;border-top:1px solid var(--race-border,#34779e)}#cloud-roster-prep .present-row div{min-width:0;overflow-wrap:anywhere}#cloud-roster-prep .present-row button{flex:none;padding:8px;min-height:40px;font-size:12px}#cloud-roster-prep .present-tabs{display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px}#cloud-roster-prep .present-tabs button{font-size:12px;padding:8px;min-height:48px}#cloud-roster-prep .present-tabs button[aria-pressed=true]{border:2px solid var(--race-accent,#36e4ff);color:var(--race-accent,#36e4ff)}#cloud-roster-prep label{overflow-wrap:anywhere}#cloud-roster-prep [hidden]{display:none!important}</style>'+
 '<h3>ATLETI DELL’ALLENAMENTO</h3><p id="cr-session" class="small"></p><div id="cr-present"></div><button id="cr-export" type="button" class="ghost present-field">ESPORTA PRESENTI CSV</button>'+
 '<div class="present-block"><h3>+ AGGIUNGI ATLETI</h3><p class="small">Spunta i presenti. I pettorali vengono assegnati automaticamente, a partire dal primo numero libero. I presenti già inseriti non vengono sostituiti.</p><div class="present-tabs"><button id="cr-tab-cloud" type="button">DA CLOUD</button><button id="cr-tab-csv" type="button">DA CSV</button><button id="cr-tab-manual" type="button">MANUALE</button></div>'+
 '<div id="cr-cloud"><label>Gruppo Cloud scaricato<select id="cr-group" class="present-field"></select></label><p id="cr-cache" class="small"></p><button id="cr-open-cloud" type="button" class="ghost present-field">SCARICA ANAGRAFICA CLOUD</button></div>'+
 '<div id="cr-csv" hidden><label class="file-upload present-field">CARICA LISTA CSV<input id="cr-file" type="file" accept=".csv,text/csv,text/plain"></label><p id="cr-csv-info" class="small"></p><label>Collegamento Cloud per i nomi univoci (facoltativo)<select id="cr-match" class="present-field"></select></label><p class="small">Il CSV è un elenco da cui scegliere, non sostituisce i presenti. I pettorali del file vengono ignorati.</p></div>'+
 '<div id="cr-picker"><input id="cr-search" class="present-field" type="search" placeholder="Cerca atleta o categoria"><div class="form-row"><button id="cr-all" type="button" class="ghost">SPUNTA VISIBILI</button><button id="cr-none" type="button" class="ghost">DESELEZIONA TUTTI</button></div><div id="cr-list" class="present-list"></div><button id="cr-add-selected" class="present-add" type="button">AGGIUNGI PRESENTI (0)</button></div>'+
 '<div id="cr-manual" hidden><label>Nome e cognome<input id="cr-name" class="present-field" maxlength="140" autocomplete="off"></label><label>Categoria<input id="cr-cat" class="present-field" maxlength="80" autocomplete="off"></label><button id="cr-add-manual" class="present-add" type="button">+ AGGIUNGI ATLETA MANUALMENTE</button><p class="small">Nessun account Cloud necessario. Il numero viene assegnato automaticamente.</p></div><p id="cr-msg" role="status" class="small"></p></div>';
 const $=id=>root.querySelector('#cr-'+id),msg=s=>$('msg').textContent=s;
 const opt=(v,l)=>{const e=document.createElement('option');e.value=v;e.textContent=l;return e;};
 let source='manual',selected=new Set(),shown=[],busy=false;
 const roster=()=>M.roster(),runs=()=>M.runs();
 const directory=()=>read(DIRECTORY,{});
 const library=()=>read(CSV_LIBRARY,{name:'',people:[]});
 function activeGroup(){const ids=[...new Set([...roster(),...runs().filter(r=>r.status!=='CANCELLED')].filter(a=>a.cloud_athlete_id).map(a=>a.cloud_group_id))];return ids.length===1?ids[0]:'';}
 function refreshGroups(){
  const groups=Object.values(directory());
  for(const id of ['group','match']){const el=$(id),old=el.value;el.replaceChildren(opt('',id==='group'?'Seleziona gruppo':'Non collegare al Cloud'));for(const g of groups)el.appendChild(opt(g.id,g.name));el.value=groups.some(g=>g.id===old)?old:groups.some(g=>g.id===activeGroup())?activeGroup():id==='group'&&groups.length===1?groups[0].id:'';}
  const g=directory()[$('group').value];$('cache').textContent=g?'Anagrafica salvata offline · '+g.athletes.filter(a=>a.active).length+' atleti':'Nessun gruppo selezionato. Scarica l’anagrafica con Internet oppure usa CSV o Manuale.';
 }
 function candidates(){
  if(source==='cloud'){const g=directory()[$('group').value];return (g?.athletes||[]).filter(a=>a.active).map(a=>({key:'cloud:'+a.id,name:a.display_name,cat:a.category||'',cloud_athlete_id:a.id,cloud_group_id:g.id}));}
  if(source==='csv'){const g=directory()[$('match').value];return (library().people||[]).map(a=>{const link=suggestions(a,g);return {...a,key:'csv:'+a.local_library_id,...(link?{cloud_athlete_id:link.id,cloud_group_id:g.id}:{}),linkedName:link?.display_name||''};});}
  return [];
 }
 function refreshPresent(){
  const t=T.list().find(t=>t.active),list=roster();$('session').textContent=(t?t.name+' · '+t.date+' · ':'')+list.length+' presenti';
  const holder=$('present');holder.replaceChildren();
  if(!list.length){const p=document.createElement('p');p.className='small';p.textContent='Nessun atleta presente. Aggiungili qui sotto.';holder.appendChild(p);}
  for(const a of [...list].sort((a,b)=>a.bib-b.bib)){const row=document.createElement('div');row.className='present-row';const info=document.createElement('div');const name=document.createElement('strong');name.textContent='#'+a.bib+' · '+a.name;const meta=document.createElement('div');meta.className='small';meta.textContent=(a.cat||'')+(a.cloud_athlete_id?' · Cloud collegato':' · locale');info.append(name,meta);const remove=document.createElement('button');remove.type='button';remove.className='ghost';remove.textContent='RIMUOVI';remove.disabled=busy;remove.onclick=async()=>{if(busy||!confirm('Rimuovere '+a.name+' dai presenti? Le prove registrate rimangono salvate.'))return;await save(roster().filter(x=>x.bib!==a.bib),'Atleta rimosso dai presenti.');};row.append(info,remove);holder.appendChild(row);}
 }
 function draw(){
  const all=candidates(),filter=normal($('search').value),current=roster(),holder=$('list');holder.replaceChildren();
  for(const key of [...selected])if(!all.some(a=>a.key===key)||all.some(a=>a.key===key&&current.some(x=>samePerson(x,a))))selected.delete(key);
  shown=all.filter(a=>!filter||normal(a.name+' '+a.cat).includes(filter));
  for(const a of shown){const label=document.createElement('label');label.className='present-choice';const ch=document.createElement('input');ch.type='checkbox';const present=current.find(x=>samePerson(x,a));ch.checked=!!present||selected.has(a.key);ch.disabled=!!present||busy;ch.onchange=()=>{if(ch.checked)selected.add(a.key);else selected.delete(a.key);updateCount();};const text=document.createElement('span');text.textContent=a.name;const sub=document.createElement('small');sub.textContent=[a.cat,present?'Già presente · #'+present.bib:a.linkedName?'Cloud: '+a.linkedName:''].filter(Boolean).join(' · ');text.appendChild(sub);label.append(ch,text);holder.appendChild(label);}
  if(!shown.length){const p=document.createElement('p');p.className='small';p.textContent=all.length?'Nessun atleta corrispondente.':'Nessun atleta in questa lista.';holder.appendChild(p);}
  updateCount();
 }
 function updateCount(){$('add-selected').textContent='AGGIUNGI PRESENTI ('+selected.size+')';$('add-selected').disabled=busy||!selected.size;$('add-manual').disabled=busy;}
 function refresh(){refreshGroups();const lib=library();$('csv-info').textContent=lib.people.length?lib.name+' · '+lib.people.length+' atleti disponibili':'Nessun CSV caricato.';refreshPresent();draw();}
 function setSource(s){source=s;selected.clear();$('search').value='';for(const id of ['cloud','csv','manual']){$('tab-'+id).setAttribute('aria-pressed',String(id===s));$(id).hidden=id!==s;}$('picker').hidden=s==='manual';refresh();}
 async function save(list,message){if(busy)return false;busy=true;updateCount();try{const ok=await T.saveCloudRoster(list);if(ok){selected.clear();msg(message);return true;}msg('Concludi la prova in corso prima di cambiare i presenti.');return false;}catch(e){msg(e.message);return false;}finally{busy=false;refresh();}}
 async function append(people){
  if(busy)return false;
  try{
   const fresh=roster(),history=runs();
   // Warn about possible duplicate names across sources; do not merge identities by name.
   const uncertain=people.filter(a=>!fresh.some(x=>samePerson(x,a))&&fresh.some(x=>normal(x.name)===normal(a.name)&&!(x.cloud_athlete_id&&a.cloud_athlete_id&&x.cloud_athlete_id!==a.cloud_athlete_id)));
   if(uncertain.length&&!confirm('Possibili omonimi o doppioni: '+uncertain.map(a=>a.name).join(', ')+'. Aggiungerli comunque come atleti distinti?'))return false;
   const result=addPresent(fresh,history,people.map(({key,linkedName,...a})=>({...a})));
   if(!result.added.length){msg('Gli atleti selezionati sono già presenti.');return false;}
   return await save(result.roster,'Aggiunti '+result.added.length+' atleti: '+result.added.map(a=>'#'+a.bib+' '+a.name).join(', ')+'.');
  }catch(e){msg(e.message);return false;}
 }
 $('tab-cloud').onclick=()=>setSource('cloud');$('tab-csv').onclick=()=>setSource('csv');$('tab-manual').onclick=()=>setSource('manual');
 $('group').onchange=()=>{selected.clear();refresh();};$('match').onchange=()=>{selected.clear();draw();};$('search').oninput=draw;
 $('all').onclick=()=>{for(const a of shown)if(!roster().some(x=>samePerson(x,a)))selected.add(a.key);draw();};
 $('none').onclick=()=>{selected.clear();draw();};
 $('add-selected').onclick=()=>append(candidates().filter(a=>selected.has(a.key)));
 $('add-manual').onclick=async()=>{const name=$('name').value.trim(),cat=$('cat').value.trim();if(!name){msg('Inserisci nome e cognome.');return;}if(await append([{name,cat}])){$('name').value='';$('cat').value='';}};
 $('file').onchange=async e=>{const f=e.target.files?.[0];if(!f)return;try{const parsed=parseCsv(await f.text()),old=library();if(old.people.length&&!confirm('Sostituire soltanto l’elenco CSV di riferimento? I presenti e i risultati non cambiano.'))return;const same=JSON.stringify(parsed)===JSON.stringify(old.people.map(({name,cat})=>({name,cat})));const batch=Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,10);localStorage.setItem(CSV_LIBRARY,JSON.stringify({name:f.name,people:same?old.people:parsed.map((a,i)=>({...a,local_library_id:'csv-'+batch+'-'+i}))}));selected.clear();refresh();msg('CSV caricato. Spunta gli atleti presenti, poi AGGIUNGI PRESENTI.');}catch(e){msg(e.message);}finally{e.target.value='';}};
 $('export').onclick=()=>document.getElementById('export-roster')?.click();
 $('open-cloud').onclick=()=>{if(typeof window.KAIROS_OPEN_CLOUD==='function')window.KAIROS_OPEN_CLOUD();else msg('Apri KAIROS CLOUD dal menu gestionale.');};
 window.addEventListener('kairos-cloud-directory',()=>{selected.clear();refresh();});
 window.KAIROS_PRESENTS_REFRESH=()=>{try{refresh();}catch(e){msg('Errore di lettura anagrafica: '+e.message);}};
 try{setSource(Object.keys(directory()).length?'cloud':library().people.length?'csv':'manual');document.getElementById('legacy-roster-controls').hidden=true;}catch(e){msg(e.message);}
});
})();