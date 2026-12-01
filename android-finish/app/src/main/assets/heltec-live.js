/* KAIROS FINISH V12: native Heltec Wi-Fi transport, local race register. */
(function(){
 'use strict';
 if (!window.KAIROS_LOCAL || !window.KAIROS_LOCAL.real) return;
 const M=window.KAIROS_LOCAL;
 const H=window.KAIROS_HELTEC={
  connected:false,state:null,pendingUs:null,ready:false,recorded:false,
  activeRunId:null,seenStart:false,startAtMs:null,lastSeenAt:0,lastError:'',bib:null
 };
 let screen,liveUs=0,visualStartMs=null;
 let lastNativeState=null,select,view,sub,controlBusy=false,permitView,confirmed=null,confirmedKey=null,consumedKey=null,manualBib=null;
 let lookupBib=null,lookupKey=null,lookupAt=0,lookupStatus='',lastTransition='',shortArrival=false;
 let permit=null,permitAt=0,permitMessage='Consenso da verificare',queuedPermit=null,saving=false;
 let trainingConfig=null,configAt=0,countdownRequest=null,configMessage='';
 H.countdown=null;
 // The visual clock is independent of every subsequent Wi-Fi sample. Only a hardware state transition ends it.
 const runningUs=()=>H.state===1&&visualStartMs!==null?Math.max(0,performance.now()-visualStartMs)*1000:liveUs;
 function showTimer(){
  if(!screen)return;
  const time=screen.querySelector('#kd-time');
  const shown=runningUs();
  time.textContent=(H.state===1||H.state===2)?fmt(shown).padStart(8,'0'):H.state===3?'—':'00:00.00';
  time.style.color=!H.connected?'#a9c2d7':H.state===1?'#54d9fb':H.state===2?'#4cf07b':'#f4f7ff';
 }
 function permitLabel(){
  return queuedPermit!==null||permitMessage==='Comando in attesa'?'Comando in attesa':!H.connected||permit===null||Date.now()-permitAt>7000?'Consenso non verificato · controlla collegamento':permit?'CONSENSO ATTIVO · non equivale a pista libera':'PARTENZE BLOCCATE · consenso disattivato';
 }
 function canConfigure(){
  return H.connected&&H.state!==null&&H.state!==1&&!H.ready&&!saving&&permit===false&&Date.now()-permitAt<7000&&trainingConfig!==null&&Date.now()-configAt<7000&&queuedPermit===null;
 }
 H.canSetCountdown=()=>canConfigure()&&!countdownRequest;
 H.countdownStatus=()=>countdownRequest?'Salvataggio / verifica in corso…':!H.connected||!trainingConfig||Date.now()-configAt>=7000?'Countdown Heltec non verificato':('Heltec FINISH: '+trainingConfig.seconds+' s · sicurezza '+trainingConfig.clearance+' s'+(configMessage?' · '+configMessage:permit===false?' · modifica disponibile':' · attiva STOP prima di modificare'));
 function completeCountdown(error){
  if(!countdownRequest)return;
  const req=countdownRequest;countdownRequest=null;clearTimeout(req.timeout);
  configMessage=error?'Salvataggio non confermato':'Salvato su FINISH · verifica il valore su START';
  if(error)req.reject(Error(error));else req.resolve(trainingConfig.seconds);
 }
 H.setCountdown=seconds=>new Promise((resolve,reject)=>{
  if(!Number.isInteger(seconds)||seconds<6||seconds>300){reject(Error('Countdown: da 6 a 300 secondi'));return;}
  if(!H.canSetCountdown()){reject(Error('Prima attiva STOP, concludi la prova e attendi la lettura Heltec'));return;}
  const req={seconds,phase:'queued',resolve,reject,timeout:null};countdownRequest=req;configMessage='';
  req.timeout=setTimeout(()=>{if(countdownRequest===req){completeCountdown('Tempo di risposta scaduto: verifica il valore sulla Heltec');refreshPermit();}},12000);
  refreshPermit();sendNext();
 });
 function refreshPermit(){
  if(permitView)permitView.textContent=permitLabel();
  if(screen){screen.querySelector('#kd-permit').textContent=permitLabel();screen.querySelector('#kd-go').disabled=!H.connected||H.state===null||H.state===1||H.ready||saving||Boolean(countdownRequest);screen.querySelector('#kd-countdown').textContent='COUNTDOWN START · '+(H.connected&&trainingConfig&&Date.now()-configAt<7000?trainingConfig.seconds+' s':'—');}
 }
 function sendNext(){
  if(controlBusy)return;
  if(queuedPermit===null){
   const req=countdownRequest;if(!req)return;
   if(req.phase==='queued'){
    if(!canConfigure()){completeCountdown('Consenso o collegamento cambiato: modifica non inviata');return;}
    req.clearance=trainingConfig.clearance;req.phase='post';controlBusy=true;
    try{control('training','countdown_sec='+req.seconds+'&clearance_sec='+req.clearance);}catch(e){controlBusy=false;completeCountdown('Comando non inviato');}
   }else if(req.phase==='verifyQueued'){
    req.phase='verify';controlBusy=true;
    try{control('training');}catch(e){controlBusy=false;completeCountdown('Impossibile verificare il valore');}
   }
   return;
  }
  const v=queuedPermit;queuedPermit=null;
  if(v===1&&(!H.connected||H.state===null||H.state===1||H.ready||saving||countdownRequest)){permitMessage='Consenso da verificare';refreshPermit();return;}
  controlBusy=true;permit=null;permitMessage='Comando in attesa';refreshPermit();
  try{control('training/permit','permit='+v);}catch(e){controlBusy=false;permitMessage='Consenso da verificare';refreshPermit();}
 }
 function setPermit(v){
  if(v===1&&(!H.connected||H.state===null||H.state===1||H.ready||saving||countdownRequest)){alert('Attendi la conclusione della prova e verifica che il tracciato sia libero.');return;}
  if(v===1&&!confirm('Hai verificato che la pista sia libera? Attivare il consenso alla prossima partenza?'))return;
  queuedPermit=v;permitMessage='Comando in attesa';refreshPermit();sendNext();
 }
 const control=(endpoint,body='')=>window.AndroidHeltec.requestControl(endpoint,body);
 window.KAIROS_CONTROL=function(raw){
  controlBusy=false;
  try{
   const r=JSON.parse(raw);
   if(r.status!==200){if(r.endpoint==='lookup'){lookupAt=0;}if(r.endpoint==='training'||r.endpoint==='training/permit'){permit=null;permitMessage='Consenso da verificare';}if(r.endpoint==='training'){configAt=0;if(countdownRequest&&(countdownRequest.phase==='post'||countdownRequest.phase==='verify'))completeCountdown('Risposta Heltec non valida: verifica il countdown');}return;}
   const d=JSON.parse(r.data);
   if(r.endpoint==='lookup'&&!r.post){
    lookupAt=Date.now();
    lookupBib=Number.isInteger(d.bib)&&d.bib>0?d.bib:null;
    lookupKey=lookupBib?String(d.session)+':'+String(d.nonce)+':'+String(lookupBib):null;
    lookupStatus=d.pending?'RICERCA IN CORSO':'ATTESA CONFERMA START';
    if(d.pending){
     confirmed=null;confirmedKey=null;
     const matches=M.roster().filter(a=>Number(a.bib)===d.bib);const a=matches.length===1?matches[0]:null;
     if(queuedPermit===null){controlBusy=true;control('lookup',new URLSearchParams({session:d.session,nonce:d.nonce,bib:d.bib,name:a?a.name:''}).toString());}
    }else if(d.confirmed_bib===d.bib&&d.confirmed_nonce===d.nonce&&Number.isInteger(d.bib)&&d.bib>0){
     confirmed=d.bib;confirmedKey=String(d.session)+':'+String(d.nonce)+':'+String(d.bib);lookupStatus='CONFERMATO DA START';
    }else{confirmed=null;confirmedKey=null;}
   }
   if(r.endpoint==='training'&&!r.post){
    permit=typeof d.permit==='boolean'?d.permit:null;permitAt=Date.now();permitMessage='Consenso da verificare';
    if(Number.isInteger(d.countdown_sec)&&d.countdown_sec>=6&&d.countdown_sec<=300&&Number.isInteger(d.clearance_sec)&&d.clearance_sec>=0&&d.clearance_sec<=120){
     trainingConfig={seconds:d.countdown_sec,clearance:d.clearance_sec};configAt=Date.now();H.countdown=d.countdown_sec;
    }else{trainingConfig=null;configAt=0;H.countdown=null;}
    if(countdownRequest?.phase==='verify')completeCountdown(trainingConfig&&trainingConfig.seconds===countdownRequest.seconds&&trainingConfig.clearance===countdownRequest.clearance?null:'Valore Heltec diverso da quello richiesto');
   }
   if(r.endpoint==='training'&&r.post&&countdownRequest?.phase==='post'){
    if(d.ok===true)countdownRequest.phase='verifyQueued';else completeCountdown('Configurazione rifiutata dalla Heltec');
   }
   if(r.endpoint==='training/permit'&&r.post){
    permit=null;permitMessage='Consenso da verificare';
    if(queuedPermit===null){controlBusy=true;control('training');}
   }
  }catch(e){controlBusy=false;permit=null;permitMessage='Consenso da verificare';if(countdownRequest&&(countdownRequest.phase==='post'||countdownRequest.phase==='verify'))completeCountdown('Risposta non interpretabile');}
  finally{refreshPermit();if(!controlBusy)sendNext();setView();}
 };
 const fmt=us=>{
  const cs=Math.round(us/10000);
  return Math.floor(cs/6000)+':'+String(Math.floor(cs/100)%60).padStart(2,'0')+'.'+String(cs%100).padStart(2,'0');
 };
 function setView(){
  if(screen)renderDisplay(); if (!view)return;
  if (!H.connected){
   view.textContent='HELTEC NON COLLEGATA · collega Wi-Fi KAIROS-FINISH';
  }else if(H.state===0){
   view.textContent='HELTEC PRONTA · in attesa di START';
  }else if(H.state===1){
   view.textContent='START RICEVUTO · cronometro indicativo in corso';
  }else if(H.state===2){
   view.textContent=H.recorded?'ARRIVO REGISTRATO: '+fmt(H.pendingUs):H.ready?'ARRIVO CANDIDATO: '+fmt(H.pendingUs)+(saving?' · salvataggio in corso':shortArrival?' · tempo molto breve, verifica prima di registrare':' · registra il tempo nel pannello gestione'):'ARRIVO RILEVATO: '+fmt(liveUs)+' · '+(H.bib?'verifica registro':'pettorale non associato');
  }else if(H.state===3){
   view.textContent='ARRIVO NON VALIDO · verifica sincronizzazione GPS/PPS';
  }
  if(sub)sub.textContent='GPS/PPS da validare.';
 }
 function renderDisplay(){
  if(!screen)return;
  const put=(id,v)=>{screen.querySelector('#'+id).textContent=v;};
  const bib=(H.state===1||H.state===2||H.state===3)?H.bib:null;
  const matches=M.roster().filter(a=>Number(a.bib)===bib);const a=matches.length===1?matches[0]:null;
  put('kd-link',H.connected?'FINISH COLLEGATO':'FINISH NON COLLEGATO · tempo finale non disponibile');
  put('kd-label',!H.connected?(H.state===1?'LIVE INDICATIVO · WIFI ASSENTE':'COLLEGAMENTO NON DISPONIBILE'):H.state===1?'CRONOMETRO IN CORSA':H.state===2?(H.recorded?'ARRIVO REGISTRATO':H.ready?(shortArrival?'ARRIVO ANOMALO · VERIFICA':'ARRIVO RILEVATO · SALVATAGGIO'):'ARRIVO RILEVATO · TEMPO HELTEC'):H.state===3?'ARRIVO NON VALIDO':H.state===0?'IN ATTESA DI START':'IN ATTESA DI DATI');
  put('kd-athlete',a?bib+' · '+a.name:bib?'#'+bib+' · pettorale non in lista':'—');
  showTimer();
  const lookupFresh=H.connected&&Date.now()-lookupAt<7000;
  const nextBib=lookupFresh&&lookupKey&&lookupKey!==consumedKey?lookupBib:null;
  const candidates=M.roster().filter(a=>Number(a.bib)===nextBib);
  put('kd-next',nextBib?'#'+nextBib+' · '+(candidates.length===1?candidates[0].name:candidates.length>1?'PETTORALE DUPLICATO':'Atleta non trovato'):manualBib?'#'+manualBib+' · associazione manuale':'—');
  put('kd-next-status',!H.connected?'Collegamento non disponibile':nextBib?lookupStatus:manualBib?'Associazione manuale · verifica prima dello START':!lookupFresh?'In attesa di dati START':'In attesa del prossimo pettorale');
  put('kd-diagnostic',lastTransition+(shortArrival?' · ARRIVO MOLTO BREVE: controlla sensore FINISH e dato Heltec':'')+(H.lastError?' · '+H.lastError:''));
  const runs=M.runs().filter(r=>r.status==='FINISHED'&&(r.elapsed_us>0||r.elapsed_ms>0));
  const last=runs[runs.length-1];
  put('kd-last',last?last.bib+' · '+last.name+'   '+fmt(last.elapsed_us||last.elapsed_ms*1000):'—');
  const rank=screen.querySelector('#kd-rank');rank.replaceChildren();
  const round=last?last.run_no:1;
  const sorted=runs.filter(r=>r.run_no===round).sort((a,b)=>(a.elapsed_us||a.elapsed_ms*1000)-(b.elapsed_us||b.elapsed_ms*1000));
  sorted.forEach((r,i)=>{const line=document.createElement('div');line.style.cssText='display:flex;justify-content:space-between;padding:10px 0;border-bottom:1px solid #35435a';const name=document.createElement('span');name.textContent=(i+1)+'. '+r.bib+' · '+r.name;const time=document.createElement('strong');time.textContent=fmt(r.elapsed_us||r.elapsed_ms*1000);line.append(name,time);rank.appendChild(line);});
  refreshPermit();
 }
 function athleteOptions(){
  if(!select)return;
  const roster=M.roster().filter((a,_,all)=>all.filter(x=>Number(x.bib)===Number(a.bib)).length===1);
  const sig=JSON.stringify(roster.map(a=>[a.bib,a.name]));
  if(select.dataset.sig===sig)return;
  const old=select.value||String(H.bib||'');
  select.innerHTML='<option value="">Seleziona pettorale...</option>';
  for(const a of roster){
   const option=document.createElement('option');
   option.value=String(a.bib);
   option.textContent='#'+a.bib+' '+a.name;
   select.appendChild(option);
  }
  select.value=roster.some(a=>String(a.bib)===old)?old:'';
  select.dataset.sig=sig;
 }
 function bindIfStart(){
  if(H.state!==1 || !H.bib || H.activeRunId)return;
  const run=M.addStart(H.bib,H.startAtMs||Date.now());
  if(run){H.activeRunId=run.id;setView();}
 }
 window.KAIROS_HELTEC_ONDATA=function(raw){
  let d;try{d=JSON.parse(raw);}catch(_){return;}
  if(d===null||typeof d!=='object'||typeof d.state!=='number'||typeof d.us!=='number')return;
  const st=d.state,us=d.us;
  if(![0,1,2,3].includes(st)||!Number.isSafeInteger(us)||us<0)return;
  liveUs=us; H.connected=true;H.lastError='';H.lastSeenAt=Date.now();
  if(st!==lastNativeState){lastTransition='Heltec: '+(['ATTESA','START','ARRIVO','ARRIVO NON VALIDO'][st])+' · '+fmt(us);}
  if(st===1&&lastNativeState!==1)shortArrival=false;
  if(st===1 && lastNativeState!==1){
   visualStartMs=performance.now();
   // Consume each confirmed lookup only once. After a page reload an already
   // running trial needs explicit bib confirmation rather than guessing.
   H.bib=manualBib||(lastNativeState!==null&&Date.now()-lookupAt<7000&&confirmedKey&&confirmedKey!==consumedKey?confirmed:null);
   if(confirmedKey&&confirmed===H.bib)consumedKey=confirmedKey;
   manualBib=null;H.startAtMs=Date.now();
   H.seenStart=true;H.pendingUs=null;H.ready=false;H.recorded=false;H.activeRunId=null;
  }
  if(st===2 && lastNativeState===1 && H.seenStart && us>0){
   H.pendingUs=us;
   shortArrival=us<1000000;
   H.ready=Boolean(H.activeRunId);
   H.recorded=false;
   if(H.ready&&!shortArrival){
    const id=H.activeRunId;saving=true;
    fetch('/api/finish',{method:'POST',body:JSON.stringify({run_id:id,heltec_us:us})}).then(r=>{
     if(r.ok&&H.activeRunId===id){H.recorded=true;H.ready=false;setView();}
     else if(!r.ok)H.lastError='Salvataggio non riuscito: verifica il registro locale.';
    }).catch(()=>{H.lastError='Salvataggio non riuscito: verifica il registro locale.';}).finally(()=>{saving=false;setView();});
   }
  }
  if(st===3 || st===0){
   H.pendingUs=null;H.ready=false;H.seenStart=false;visualStartMs=null;
  }
  if(st!==1)visualStartMs=null;
  H.state=st;
  if(st===2 && !H.pendingUs && us>0) H.pendingUs=us;
  if(st===1)bindIfStart();
  lastNativeState=st;
  setView();
 };
 window.KAIROS_HELTEC_ONERROR=function(message){
  H.connected=false;permit=null;permitMessage='Consenso da verificare';
  H.lastError=String(message||'Wi-Fi non disponibile').slice(0,150);
  setView();
 };
 document.addEventListener('DOMContentLoaded',()=>{
  const banner=document.querySelector('.finish-test-banner');
  if(banner)banner.innerHTML='<strong>KAIROS FINISH · HELTEC REALE · PROVA</strong><span>Gestione atleti e classifiche offline.</span>';
  const bar=document.getElementById('demo-bar');if(bar)bar.style.display='none';
  const area=document.querySelector('.finish-kpis');
  if(area){
   const panel=document.createElement('section');
   panel.className='finish-card';
   panel.setAttribute('aria-label','Collegamento Heltec FINISH');
   panel.innerHTML='<div class="finish-card-head"><h2>📡 HELTEC FINISH · WI-FI LOCALE</h2><span class="small"></span></div>'+
    '<div id="heltec-state" role="status" style="padding:12px 0;color:#ffd84d;font-weight:800">COLLEGAMENTO IN CORSO...</div>'+
    '<p class="small">Il pettorale confermato da START viene associato automaticamente.</p>'+
    '<div class="form-row"><select id="heltec-bib" aria-label="Pettorale da associare"><option value="">Carica concorrenti CSV...</option></select><button type="button" id="heltec-assign" class="blue">ASSOCIA PETTORALE</button></div>'+
    '<p id="heltec-selection" class="small">Nessun pettorale associato.</p>'+
    '<p id="heltec-source" class="small">Heltec FINISH via Wi-Fi, senza Internet.</p>';
   area.before(panel);
   const controls=document.createElement('div');controls.className='form-row';
   controls.innerHTML='<button class="danger" id="v13-stop">STOP</button><button class="primary" id="v13-go">CONSENSO</button><p id="v13-permit" role="status">Consenso da verificare</p>';
   panel.prepend(controls);permitView=controls.querySelector('#v13-permit');
   for(const [id,v] of [['v13-stop',0],['v13-go',1]])controls.querySelector('#'+id).onclick=()=>setPermit(v);
   let cycle=0;setInterval(()=>{if(!controlBusy){if(queuedPermit!==null||countdownRequest){sendNext();return;}controlBusy=true;try{control(cycle++%2===0?'training':'lookup');}catch(e){controlBusy=false;}}},700);
   select=panel.querySelector('#heltec-bib');
   view=panel.querySelector('#heltec-state');
   sub=panel.querySelector('#heltec-source');
   panel.querySelector('#heltec-assign').addEventListener('click',()=>{
    athleteOptions();
    const bib=Number(select.value);
    if(!bib){alert('Importa prima il CSV e scegli un pettorale.');return;}
    if(H.activeRunId&&H.state===1){alert('Un atleta è già associato alla partenza.');return;}
    if(H.ready||saving){alert('Prima salva il risultato in attesa.');return;}
    if(H.state===1){H.bib=bib;manualBib=null;}else{manualBib=bib;}
    panel.querySelector('#heltec-selection').textContent='Pettorale #'+bib+' associato al prossimo START';
    bindIfStart();
    setView();
   });
  }
  screen=document.createElement('section');
  screen.style.cssText='position:fixed;inset:0;z-index:99999;overflow:auto;background:#101b2d;color:#f4f7ff;padding:18px;box-sizing:border-box;font-family:system-ui';
  screen.innerHTML='<header style="display:flex;justify-content:space-between;align-items:center"><strong>KAIROS · FINISH</strong><button id="kd-manage" style="background:#245b9e;color:#fff;border:0;border-radius:9px;padding:12px;font-weight:700">PASSA A KAIROS APP</button></header><p id="kd-link" style="font-size:13px"></p><div style="background:#192941;border-radius:16px;padding:20px;text-align:center"><div id="kd-label" style="color:#ffd84d;font-weight:800">ATLETA IN PISTA</div><h2 id="kd-athlete">—</h2><div id="kd-time" style="font-size:clamp(48px,13vw,96px);font-weight:800;font-variant-numeric:tabular-nums">00:00.00</div></div><div style="background:#192941;border:1px solid #54d9fb;border-radius:12px;padding:16px;margin-top:14px"><small style="color:#54d9fb;font-weight:800">PROSSIMO A PARTIRE</small><h2 id="kd-next" style="margin:8px 0">—</h2><div id="kd-next-status" style="font-size:13px;color:#a9c2d7"></div></div><div style="background:#173a35;border-radius:12px;padding:16px;margin-top:14px"><small>ULTIMO ARRIVO</small><h2 id="kd-last">—</h2></div><h3>Classifica locale</h3><div id="kd-rank"></div><h3 style="margin-top:20px">CONSENSO PARTENZE</h3><p style="font-size:13px;color:#a9c2d7">Separato dal cronometro · verifica sempre la pista libera.</p><div style="display:flex;gap:12px;margin-top:12px"><button id="kd-stop" style="flex:1;background:#a82935;color:white;padding:18px;border:0;border-radius:10px;font-weight:bold">BLOCCA PARTENZE</button><button id="kd-go" style="flex:1;background:#18784d;color:white;padding:18px;border:0;border-radius:10px;font-weight:bold">DAI CONSENSO</button></div><p id="kd-permit"></p><button id="kd-countdown" type="button" style="width:100%;padding:14px;background:#192941;color:#fff;border:1px solid #54d9fb;border-radius:10px;font-weight:bold">COUNTDOWN START · —</button><p id="kd-diagnostic" style="color:#ffd84d;font-size:13px;overflow-wrap:anywhere"></p><small>Archivio locale</small>';
  document.body.appendChild(screen);
  screen.querySelector('#kd-manage').onclick=()=>{screen.hidden=true;};
  screen.querySelector('#kd-countdown').onclick=()=>{screen.hidden=true;const input=document.getElementById('gap-input');if(input){const details=input.closest('details');if(details)details.open=true;input.scrollIntoView({block:'center'});}};
  const back=document.createElement('button');back.textContent='PASSA A KAIROS FINISH';back.style.cssText='position:fixed;bottom:8px;right:8px;z-index:99998;padding:12px;background:#ffd84d;color:#101b2d;border:0;border-radius:9px;font-weight:800';back.onclick=()=>{screen.hidden=false;renderDisplay();};document.body.appendChild(back);
  for(const [id,v] of [['kd-stop',0],['kd-go',1]])screen.querySelector('#'+id).onclick=()=>setPermit(v);
  setInterval(showTimer,30);
  setInterval(renderDisplay,500);
  athleteOptions();setView();
  try{window.AndroidHeltec.requestTempo();}catch(e){window.KAIROS_HELTEC_ONERROR(e.message);}
  setInterval(()=>{athleteOptions();try{window.AndroidHeltec.requestTempo();}catch(e){window.KAIROS_HELTEC_ONERROR(e.message);}},250);
  setInterval(()=>{if(Date.now()-H.lastSeenAt>2500&&H.connected){window.KAIROS_HELTEC_ONERROR('Dati cronometro non aggiornati');}},500);
 });
})();
