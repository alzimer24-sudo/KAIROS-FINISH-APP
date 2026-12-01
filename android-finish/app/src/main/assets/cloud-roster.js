/* Offline group directory; explicit identity confirmation before timing. */
(()=>{
'use strict';
const KEY='kairos.finish.cloud.directory.v1';
const read=()=>JSON.parse(localStorage.getItem(KEY)||'{}');
const normal=s=>String(s||'').trim().normalize('NFC').replace(/\s+/g,' ').toLocaleLowerCase('it');
function suggest(a,athletes){const matches=athletes.filter(x=>x.active&&normal(x.display_name)===normal(a.name));return matches.length===1?matches[0].id:'';}
document.addEventListener('DOMContentLoaded',()=>{
 const root=document.getElementById('cloud-roster-prep'),T=window.KAIROS_TRAININGS;
 if(!root||!T||!window.KAIROS_LOCAL?.real)return;
 root.innerHTML='<h3>ANAGRAFICA CLOUD OFFLINE</h3><p class="small">Scarica una volta il gruppo in KAIROS CLOUD. Qui prepari i presenti e i pettorali di ogni allenamento, anche senza Internet. I risultati registrano l’identità Cloud, non soltanto il numero.</p><label>Gruppo scaricato<select id="cr-group"></select></label><p id="cr-date" class="small"></p><button id="cr-refresh" class="blue" type="button">PREPARA / AGGIORNA LISTA ATTUALE</button><div id="cr-rows"></div><div id="cr-add" hidden><label>Atleta Cloud<select id="cr-athlete"></select></label><label>Pettorale di oggi<input id="cr-bib" type="number" min="1" max="99999" inputmode="numeric"></label><button id="cr-insert" class="blue" type="button">+ AGGIUNGI PRESENTE</button><button id="cr-save" class="primary" type="button">SALVA LISTA E ASSOCIAZIONI</button></div><p id="cr-msg" class="small" role="status"></p><button id="cr-clear" class="ghost" type="button">CANCELLA ANAGRAFICHE SCARICATE</button>';
 const $=id=>root.querySelector('#cr-'+id),msg=s=>$('msg').textContent=s;
 let draft=null,base=null,group=null;
 const opt=(v,l)=>{const o=document.createElement('option');o.value=v;o.textContent=l;return o;};
 const roster=()=>window.KAIROS_LOCAL.roster();
 const signature=list=>JSON.stringify(list);
 function refresh(){const old=$('group').value;let all={};try{all=read();}catch(e){msg('Anagrafica locale non leggibile.');}const groups=Object.values(all);$('group').replaceChildren(opt('','Seleziona gruppo'));for(const g of groups)$('group').appendChild(opt(g.id,g.name));const linked=[...new Set([...roster(),...window.KAIROS_LOCAL.runs()].filter(r=>r.cloud_athlete_id&&r.status!=='CANCELLED').map(r=>r.cloud_group_id))];$('group').value=groups.some(g=>g.id===old)?old:linked.length===1&&all[linked[0]]?linked[0]:groups.length===1?groups[0].id:'';$('refresh').disabled=!groups.length;if(!groups.length)msg('Nessuna anagrafica: apri KAIROS CLOUD, accedi e scarica il gruppo.');}
 function draw(){
  const list=$('rows');list.replaceChildren();if(!draft||!group)return;
  $('date').textContent='Scaricata il '+new Date(group.downloaded_at).toLocaleString('it-IT');
  for(const a of draft){
   const line=document.createElement('div');line.style.cssText='border-top:1px solid #34779e;padding:10px 0';
   const label=document.createElement('label');label.textContent='#'+a.bib+' · '+a.name;const s=document.createElement('select');s.appendChild(opt('','Solo locale / non associato'));
   for(const x of group.athletes)if(x.active||x.id===a.cloud_athlete_id)s.appendChild(opt(x.id,x.display_name+(x.category?' · '+x.category:'')+' · '+x.id.slice(-6)));
   s.value=a.cloud_athlete_id||suggest(a,group.athletes);const fixed=window.KAIROS_LOCAL.runs().some(r=>r.status!=='CANCELLED'&&r.cloud_athlete_id===a.cloud_athlete_id&&Number(r.bib)===a.bib&&r.cloud_athlete_id);
   if(a.cloud_athlete_id&&!group.athletes.some(x=>x.id===a.cloud_athlete_id)){s.appendChild(opt(a.cloud_athlete_id,'Identità salvata · non presente nel gruppo scaricato'));s.value=a.cloud_athlete_id;}
   s.disabled=!!fixed;label.appendChild(s);line.appendChild(label);
   const rm=document.createElement('button');rm.type='button';rm.textContent='RIMUOVI DAI PRESENTI';rm.className='ghost';rm.onclick=()=>{collect();draft=draft.filter(x=>x!==a);draw();};line.appendChild(rm);line.dataset.bib=a.bib;list.appendChild(line);
  }
  $('athlete').replaceChildren(opt('','Seleziona atleta'));for(const a of group.athletes.filter(x=>x.active))$('athlete').appendChild(opt(a.id,a.display_name+(a.category?' · '+a.category:'')+' · '+a.id.slice(-6)));$('add').hidden=false;
 }
 function collect(){if(!draft)return;for(const row of $('rows').children){const a=draft.find(x=>x.bib===Number(row.dataset.bib)),id=row.querySelector('select').value;if(a){a.cloud_athlete_id=id||null;a.cloud_group_id=id?group.id:null;}}}
 function reset(){draft=null;base=null;group=null;$('rows').replaceChildren();$('add').hidden=true;$('date').textContent='';}
 $('group').onchange=reset;
 $('refresh').onclick=()=>{try{group=read()[$('group').value];if(!group)throw Error('Seleziona un gruppo scaricato.');const old=roster();const linked=[...new Set([...old,...window.KAIROS_LOCAL.runs()].filter(r=>r.cloud_athlete_id&&r.status!=='CANCELLED').map(r=>r.cloud_group_id))];if(linked.some(id=>id!==group.id))throw Error('La lista contiene identità di un altro gruppo. Crea una nuova lista locale vuota prima di cambiare gruppo; le prove già registrate rimangono nel gruppo originale.');base=signature(old);draft=JSON.parse(base);draw();msg('Controlla le proposte (omonimi mai associati automaticamente), aggiungi i presenti e salva.');}catch(e){reset();msg(e.message);}};
 $('insert').onclick=()=>{if(!draft||!group)return;collect();const id=$('athlete').value,bib=Number($('bib').value),a=group.athletes.find(x=>x.id===id&&x.active);if(!a||!Number.isInteger(bib)||bib<1||bib>99999){msg('Scegli atleta e pettorale valido.');return;}if(draft.some(x=>x.bib===bib||x.cloud_athlete_id===id)){msg('Pettorale o atleta già presente.');return;}draft.push({bib,name:a.display_name,cat:a.category||'',cloud_athlete_id:id,cloud_group_id:group.id});$('bib').value='';draw();};
 $('save').onclick=async()=>{try{if(!draft||!group)return;if(signature(roster())!==base)throw Error('Lista cambiata: premi PREPARA / AGGIORNA.');collect();const ids=new Set();for(const a of draft){if(a.cloud_athlete_id){if(ids.has(a.cloud_athlete_id))throw Error('Stesso atleta associato a due pettorali.');ids.add(a.cloud_athlete_id);}}if(!confirm('Salvare '+draft.length+' presenti, '+ids.size+' associati a identità Cloud? Verifica nomi e pettorali.'))return;if(await T.saveCloudRoster(draft)){reset();msg('Lista salvata. Gli identificativi verranno registrati a ogni partenza.');}}catch(e){msg(e.message);}};
 $('clear').onclick=()=>{if(confirm('Cancellare solo le anagrafiche scaricate? Allenamenti e identità già salvate nei risultati restano invariati.')){localStorage.removeItem(KEY);reset();refresh();}};
 window.addEventListener('kairos-cloud-directory',()=>{reset();refresh();});
 refresh();
});
})();