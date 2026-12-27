/* KAIROS FINISH V12: native Heltec Wi-Fi transport, local race register. */
(function(){
 'use strict';
 if (!window.KAIROS_LOCAL || !window.KAIROS_LOCAL.real) return;
 const M=window.KAIROS_LOCAL;
 const H=window.KAIROS_HELTEC={
  connected:false,state:null,pendingUs:null,ready:false,recorded:false,
  activeRunId:null,seenStart:false,startAtMs:null,lastSeenAt:0,lastError:'',bib:null
 };
 let screen,liveUs=0,visualStartMs=null,trial=null,queuedAction=null,actionBusy=false,actionMessage='',selectedPassage=null,stopPanel=false,lastReceiptAttempt=0; H.receiptPending=false; H.protocol=false; H.pendingTrial=false; H.beamClear=false;
 let lastNativeState=null,select,view,sub,controlBusy=false,permitView,confirmed=null,confirmedKey=null,consumedKey=null,manualBib=null;
 let lookupBib=null,lookupKey=null,lookupAt=0,lookupStatus='',lastTransition='',shortArrival=false;
 let permit=null,permitAt=0,permitMessage='Consenso da verificare',queuedPermit=null,saving=false;
 let trainingConfig=null,configAt=0,countdownRequest=null,configMessage='';
 H.countdown=null;
 let installedVersion='';try{installedVersion=String(window.AndroidHeltec.getInstalledAppVersion()||'');}catch(_){}
 H.appVersion=installedVersion.trim()||'non disponibile';
 let diagnosticData=null, diagnosticAt=0, diagnosticError='In attesa di dati Heltec', diagnosticRequestAt=0;
 // The visual clock is independent of every subsequent Wi-Fi sample. Only a hardware state transition ends it.
 const runningUs=()=>H.state===1&&visualStartMs!==null?Math.max(0,performance.now()-visualStartMs)*1000:liveUs;
 function showTimer(){
  if(!screen)return;
  const time=screen.querySelector('#kd-time');
  const shown=runningUs();
  time.textContent=([1,2,4,5].includes(H.state))?fmt(shown).padStart(8,'0'):H.state===6?'DNF':H.state===7?'ANNULLATA':H.state===3?'—':'00:00.00';
  time.dataset.mode=!H.connected?'offline':H.state===1?'live':H.state===2?'arrived':[3,4,5,6,7].includes(H.state)?'invalid':'idle';
 }
 function permitLabel(){
  if(H.connected&&H.protocol&&trial?.alignment_lock&&!H.beamClear)return 'STOP · FASCIO INTERROTTO: riallinea la fotocellula';
  if(H.connected&&H.protocol&&trial?.alignment_lock&&permit===false)return 'STOP · FASCIO RIPRISTINATO: verifica la pista e dai un nuovo consenso';
  if(H.connected&&H.protocol&&H.receiptPending)return 'PARTENZE BLOCCATE · attesa registrazione chiusura';
  return queuedPermit!==null||permitMessage==='Comando in attesa'?'Comando in attesa':!H.connected||permit===null||Date.now()-permitAt>7000?'Consenso non verificato · controlla collegamento':permit?'CONSENSO ATTIVO · non equivale a pista libera':'PARTENZE BLOCCATE · consenso disattivato';
 }
 function canConfigure(){
  return H.connected&&H.protocol&&H.state!==null&&!H.pendingTrial&&!H.receiptPending&&!H.ready&&!saving&&permit===false&&Date.now()-permitAt<7000&&trainingConfig!==null&&Date.now()-configAt<7000&&queuedPermit===null;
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
  if(screen){screen.querySelector('#kd-permit').textContent=permitLabel();screen.querySelector('#kd-consent').dataset.mode=queuedPermit!==null||permitMessage==='Comando in attesa'||!H.connected||permit===null||Date.now()-permitAt>7000?'unknown':permit?'on':'off';screen.querySelector('#kd-go').disabled=!H.connected||!H.protocol||!H.beamClear||H.state===null||H.pendingTrial||H.receiptPending||H.ready||saving||actionBusy||Boolean(queuedAction)||Boolean(countdownRequest);screen.querySelector('#kd-countdown').textContent='COUNTDOWN START · '+(H.connected&&trainingConfig&&Date.now()-configAt<7000?trainingConfig.seconds+' s':'—');}
 }
 function sendNext(){
  if(controlBusy)return;
  if(queuedPermit===null){
   if(queuedAction){const a=queuedAction;queuedAction=null;actionBusy=true;controlBusy=true;try{control(a.endpoint,a.body);}catch(e){controlBusy=false;actionBusy=false;actionMessage='Comando non inviato';}return;}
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
  if(v===1&&(!H.connected||!H.protocol||!H.beamClear||H.state===null||H.pendingTrial||H.receiptPending||H.ready||saving||actionBusy||Boolean(queuedAction)||countdownRequest)){permitMessage='Consenso da verificare';refreshPermit();return;}
  controlBusy=true;permit=null;permitMessage='Comando in attesa';refreshPermit();
  try{control('training/permit','permit='+v);}catch(e){controlBusy=false;permitMessage='Consenso da verificare';refreshPermit();}
 }
 function setPermit(v){
  if(v===1&&(!H.connected||!H.protocol||!H.beamClear||H.state===null||H.pendingTrial||H.receiptPending||H.ready||saving||actionBusy||Boolean(queuedAction)||countdownRequest)){alert('Attendi la conclusione della prova e verifica che il tracciato sia libero.');return;}
  if(v===1&&!confirm('Hai verificato che la pista sia libera? Attivare il consenso alla prossima partenza?'))return;
  if(v===0){stopPanel=true;queuedAction=null;}else stopPanel=false;queuedPermit=v;permitMessage='Comando in attesa';refreshPermit();sendNext();
 }
 const control=(endpoint,body='')=>window.AndroidHeltec.requestControl(endpoint,body);
 window.KAIROS_CONTROL=function(raw){
  controlBusy=false;
  try{
   const r=JSON.parse(raw);
   if(r.endpoint==='diagnostics'){if(r.status===200){diagnosticData=JSON.parse(r.data);diagnosticAt=Date.now();diagnosticError='';}else{diagnosticData=null;diagnosticError='Diagnostica non disponibile · verifica firmware';}renderDiagnostics();return;}
   if(['resolve','receipt','verification'].includes(r.endpoint)){actionBusy=false;actionMessage=r.status===200?'Comando ricevuto · verifica stato Heltec':'Comando non confermato · verifica lo stato e riprova';try{window.AndroidHeltec.requestTempo();}catch(_){}return;}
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
  if(screen){renderDisplay();updateTrialPanel();} if (!view)return;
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
  }else if(H.state===7){view.textContent='PROVA ANNULLATA · nessun tempo registrato';}
  if(sub)sub.textContent='GPS/PPS da validare.';
 }
 function renderDisplay(){
  if(!screen)return;
  const put=(id,v)=>{screen.querySelector('#'+id).textContent=v;};
  const bib=H.state!==0?H.bib:null;
  const matches=M.roster().filter(a=>Number(a.bib)===bib);const a=matches.length===1?matches[0]:null;
  put('kd-link',H.connected?'● FINISH COLLEGATO':'● FINISH NON COLLEGATO');screen.querySelector('#kd-link').dataset.connected=String(H.connected);screen.querySelector('#kd-current').dataset.mode=!H.connected?'offline':H.state===1?'live':H.state===2?'arrived':[3,4,5,6,7].includes(H.state)?'invalid':'idle';
  put('kd-label',!H.connected?(H.state===1?'LIVE INDICATIVO · WIFI ASSENTE':'COLLEGAMENTO NON DISPONIBILE'):H.state===1?'CRONOMETRO IN CORSA':H.state===2?(H.recorded?'ARRIVO REGISTRATO':H.ready?(shortArrival?'ARRIVO ANOMALO · VERIFICA':'ARRIVO RILEVATO · SALVATAGGIO'):'ARRIVO RILEVATO · TEMPO HELTEC'):H.state===3?'ARRIVO NON VALIDO':H.state===0?'IN ATTESA DI START':'IN ATTESA DI DATI');
  put('kd-current-title',H.state===2?'ARRIVO':H.state===3?'ARRIVO NON VALIDO':H.state===7?'PROVA CHIUSA':'ATLETA IN PISTA');
  put('kd-athlete',a?bib+' · '+a.name:bib?'#'+bib+' · pettorale non in lista':'—');
  if(H.connected&&[4,5,6,7].includes(H.state))put('kd-label',H.state===4?'ARRIVO PROVVISORIO':H.state===5?'TEMPO ANOMALO · VERIFICA PASSAGGI':H.state===7?'PROVA ANNULLATA · NESSUN TEMPO':'DNF · NON ARRIVATO');
  showTimer();
  const lookupFresh=H.connected&&Date.now()-lookupAt<7000;
  const nextBib=lookupFresh&&lookupKey&&lookupKey!==consumedKey?lookupBib:null;
  const candidates=M.roster().filter(a=>Number(a.bib)===nextBib);
  put('kd-next',nextBib?'#'+nextBib+' · '+(candidates.length===1?candidates[0].name:candidates.length>1?'PETTORALE DUPLICATO':'Atleta non trovato'):manualBib?'#'+manualBib+' · associazione manuale':'—');
  screen.querySelector('#kd-next-card').dataset.mode=nextBib?(candidates.length!==1?'error':confirmedKey===lookupKey?'confirmed':'found'):manualBib?'found':'idle';
  put('kd-next-status',!H.connected?'Collegamento non disponibile':nextBib?lookupStatus:manualBib?'Associazione manuale · verifica prima dello START':!lookupFresh?'In attesa di dati START':'In attesa del prossimo pettorale');
  put('kd-diagnostic',lastTransition+(shortArrival?' · ARRIVO MOLTO BREVE: controlla sensore FINISH e dato Heltec':'')+(H.lastError?' · '+H.lastError:''));
  const runs=M.runs().filter(r=>r.status==='FINISHED'&&(r.elapsed_us>0||r.elapsed_ms>0));
  const last=runs[runs.length-1];
  put('kd-last',last?last.bib+' · '+last.name:'—');put('kd-last-time',last?fmt(last.elapsed_us||last.elapsed_ms*1000).replace(/^0:/,''):'—');
  const rank=screen.querySelector('#kd-rank');
  const round=last?last.run_no:1;put('kd-rank-title','CLASSIFICA · MANCHE '+round);
  const sorted=runs.filter(r=>r.run_no===round).sort((a,b)=>(a.elapsed_us||a.elapsed_ms*1000)-(b.elapsed_us||b.elapsed_ms*1000));
  const sig=JSON.stringify(sorted.map(r=>[r.id,r.bib,r.name,r.elapsed_us,r.elapsed_ms]));
  if(rank.dataset.sig!==sig){rank.dataset.sig=sig;rank.replaceChildren();
  if(!sorted.length){const empty=document.createElement('p');empty.textContent='In attesa di risultati';rank.appendChild(empty);}
  sorted.forEach((r,i)=>{const line=document.createElement('div');line.className='kd-rank-row';const pos=document.createElement('span');pos.className='kd-pos';pos.textContent=i+1;const name=document.createElement('div');name.className='kd-person';name.textContent=r.name;const bib=document.createElement('small');bib.textContent='Pettorale '+r.bib;name.appendChild(bib);const time=document.createElement('strong');time.textContent=fmt(r.elapsed_us||r.elapsed_ms*1000).replace(/^0:/,'');line.append(pos,name,time);rank.appendChild(line);});}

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
 function queueAction(endpoint,body){
  if(actionBusy||queuedAction)return false;
  queuedAction={endpoint,body:new URLSearchParams(body).toString()};actionMessage='Comando in attesa';sendNext();return true;
 }
 function currentStop(){return H.connected&&H.protocol&&permit===false&&Date.now()-permitAt<7000&&queuedPermit===null&&permitMessage!=='Comando in attesa';}
 function resolveTrial(action,index){
  if(!trial||!H.pendingTrial||!currentStop()||actionBusy||queuedAction){alert('Premi STOP e attendi conferma Heltec.');return;}
  if(action==='dnf'&&!confirm('Confermi DNF per il pettorale '+trial.bib+'? La pista resterà in STOP.'))return;
  if(action==='confirm'&&(!Number.isInteger(index)||index<0||index>=trial.passages.length))return;
  const body={action,start_id:trial.start_id,revision:trial.revision};if(action==='confirm')body.index=index;
  queueAction('resolve',body);
 }
 function answerClose(action){
  if(!trial||!H.pendingTrial||!trial.cancel_prompt||!currentStop()||actionBusy||queuedAction)return;
  if(trial.cancel_prompt===2&&!H.beamClear)return;
  queueAction('resolve',{action,start_id:trial.start_id,revision:trial.revision});
  updateTrialPanel();
 }
 function quickAccidental(){
  if(!H.connected||!H.protocol||!trial||H.state!==4||trial.manual||trial.overflow||trial.passages.length!==1||trial.remaining_sec<=0||actionBusy||queuedAction)return;
  queueAction('resolve',{action:'accidental',start_id:trial.start_id,revision:trial.revision});
  updateTrialPanel();
 }
 function renderDiagnostics(){
  if(!screen)return;
  const panel=screen.querySelector('#kd-hwdiag');
  if(panel.hidden)return;
  const valid=H.connected&&diagnosticData&&Date.now()-diagnosticAt<4000,d=valid?diagnosticData:{};
  const v=(x,suffix='')=>x===undefined||x===null||x===-1?'—':typeof x==='boolean'?(x?'SÌ':'NO'):String(x)+suffix;
  panel.querySelector('#kd-hwdiag-status').textContent=valid?'Dati Heltec · aggiornati '+Math.floor((Date.now()-diagnosticAt)/1000)+' s fa':(diagnosticError||'Dati non aggiornati');
  const rows=[['Firmware',v(d.fw)],['NMEA · byte',v(d.nmea_bytes)],['Fix GNSS',v(d.fix)],['GGA recente',v(d.gga_fresh)],['Qualità GGA',v(d.gga_quality)],['Satelliti usati',v(d.sat_used)],['RMC recente',v(d.rmc_fresh)],['Stato RMC',v(d.rmc_status)],['PPS · impulsi',v(d.pps_count)],['PPS · livello pin',v(d.pps_pin)],['PPS · età',v(d.pps_age_us,' µs')],['PPS · periodo',v(d.pps_period_us,' µs')],['PPS · consecutivi stabili',v(d.pps_stable)],['PPS · anomalie',v(d.pps_anomalies)],['UTC',v(d.utc)],['Coppie UTC/PPS',v(d.utc_pairs)],['CFGTP valido',v(d.cfg_tp_valid)],['Radio LoRa inizializzata',v(d.lora_ready)]];
  const dl=panel.querySelector('dl'),nodes=[];
  for(const [label,value] of rows){const dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=label;dd.textContent=value;nodes.push(dt,dd);}
  dl.replaceChildren(...nodes);
 }
 function updateTrialPanel(){
  if(!screen)return;
  const panel=screen.querySelector('#kd-incident'), choices=screen.querySelector('#kd-passages');
  const quick=screen.querySelector('#kd-accidental-wrap'),quickButton=screen.querySelector('#kd-accidental');
  const showQuick=H.state===4&&trial&&!trial.cancel_prompt&&!trial.manual&&!trial.overflow&&trial.passages.length===1;
  quick.hidden=!showQuick;
  quickButton.disabled=!H.connected||!H.protocol||!showQuick||trial.remaining_sec<=0||actionBusy||!!queuedAction;
  if(showQuick){
   screen.querySelector('#kd-auto-seconds').textContent=H.connected?'Conferma automatica tra '+trial.remaining_sec+' s':'Connessione assente · verifica risultato';
   screen.hidden=false;
   screen.querySelector('#kd-settings').hidden=true;screen.querySelector('#kd-hwdiag').hidden=true;
   screen.querySelector('#kd-gear').setAttribute('aria-expanded','false');screen.querySelector('.kd-scroll').hidden=false;
  }
  panel.hidden=!H.pendingTrial&&!H.receiptPending;
  if(panel.hidden)return;
  const st=H.state,stopped=currentStop(),pending=[4,5].includes(st);
  const prompt=H.pendingTrial&&!!trial?.cancel_prompt;
  const promptEl=screen.querySelector('#kd-close-request'),normal=screen.querySelector('#kd-normal-resolution');
  promptEl.hidden=!prompt;normal.hidden=prompt;
  if(prompt){
   screen.hidden=false;
   screen.querySelector('#kd-settings').hidden=true;screen.querySelector('#kd-hwdiag').hidden=true;
   screen.querySelector('#kd-gear').setAttribute('aria-expanded','false');screen.querySelector('.kd-scroll').hidden=false;
   const beamWait=trial.cancel_prompt===2&&!H.beamClear;
   promptEl.querySelector('#kd-close-reason').textContent=trial.cancel_prompt===1?'STOP VOLONTARIO':beamWait?'FASCIO INTERROTTO · ATTENDI RIALLINEAMENTO':'FASCIO RIPRISTINATO';
   promptEl.querySelector('#kd-close-question').textContent=beamWait?'Riallinea la fotocellula. La prova non verrà cancellata automaticamente.':'Vuoi annullare la prova attiva'+(trial.bib?' del pettorale #'+trial.bib:'')+'?';
   const canAnswer=stopped&&!beamWait&&!actionBusy&&!queuedAction;
   promptEl.querySelector('#kd-close-yes').disabled=!canAnswer;
   promptEl.querySelector('#kd-close-no').disabled=!canAnswer;
  }
  screen.querySelector('#kd-incident-title').textContent=H.receiptPending?'SALVATAGGIO RISULTATO':st===4?'ARRIVO PROVVISORIO':st===5?'TEMPO ANOMALO':st===3?'IMPULSO NON VALIDO · GPS':'GESTIONE PROVA IN CORSO';
  screen.querySelector('#kd-incident-status').textContent=!H.connected?'Wi-Fi assente · stato non verificato':H.receiptPending?'Attesa conferma del registro locale':trial?.overflow?'Troppi impulsi · non selezionare un tempo':st===4&&!trial?.manual?'Conferma automatica tra '+trial.remaining_sec+' s':pending?'Scelta manuale del timestamp':stopped?'STOP locale confermato · cronometro non annullato':'Premi STOP per gestione imprevisti';
  screen.querySelector('#kd-incident-message').textContent=actionMessage;
  const sig=JSON.stringify([trial?.start_id,trial?.revision,trial?.passages]);
  if(choices.dataset.sig!==sig){choices.dataset.sig=sig;choices.replaceChildren();selectedPassage=null;(trial?.passages||[]).forEach((us,i)=>{const label=document.createElement('label');label.style.cssText='display:flex;align-items:center;gap:12px;padding:9px 0';const input=document.createElement('input');input.type='radio';input.name='kd-passage';input.value=String(i);input.onchange=()=>{selectedPassage=i;updateTrialPanel();};const t=document.createElement('span');t.textContent='Passaggio '+(i+1)+' · '+fmt(us)+' ('+us+' µs)';label.append(input,t);choices.appendChild(label);});}
  choices.hidden=!pending||prompt;const can=stopped&&!actionBusy&&!queuedAction&&!H.receiptPending&&!prompt;
  const rearm=screen.querySelector('#kd-rearm'),dnf=screen.querySelector('#kd-dnf'),ok=screen.querySelector('#kd-confirm-passage');
  rearm.hidden=!(pending||st===3);rearm.disabled=!can||!!trial?.overflow;
  dnf.hidden=!(stopPanel||stopped);dnf.disabled=!can||!H.pendingTrial;
  ok.hidden=!pending;ok.disabled=!can||selectedPassage===null||!!trial?.overflow;
  choices.querySelectorAll('input').forEach(n=>n.disabled=!can||!!trial?.overflow);
 }
 window.KAIROS_HELTEC_ONDATA=function(raw){
  let d;try{d=JSON.parse(raw);}catch(_){return;}
  if(!d||![0,1,2,3,4,5,6,7].includes(d.state)||!Number.isSafeInteger(d.us)||d.us<0||!Number.isSafeInteger(d.start_id)||d.start_id<0||!Number.isInteger(d.revision)||!Number.isInteger(d.bib)||!Number.isInteger(d.verify_seconds)||!Array.isArray(d.passages)||d.passages.some(u=>!Number.isSafeInteger(u)||u<=0)||typeof d.receipt_pending!=='boolean'||![0,1,2].includes(d.cancel_prompt)||typeof d.beam_clear!=='boolean'||typeof d.alignment_lock!=='boolean'||!Number.isInteger(d.trial_session)||!Number.isInteger(d.trial_nonce)){
   H.protocol=false;H.connected=false;H.lastError='Firmware incompatibile: serve FINISH con chiusura prova e riallineamento';setView();return;
  }
  const st=d.state,us=d.us,newTrial=trial?.start_id!==d.start_id;
  if(newTrial){selectedPassage=null;actionMessage='';lastReceiptAttempt=0;H.activeRunId=null;H.recorded=false;H.bib=null;H.seenStart=false;visualStartMs=null;}
  const old=H.state;trial=d;H.protocol=true;H.connected=true;H.lastError='';H.lastSeenAt=Date.now();liveUs=us;H.state=st;H.receiptPending=d.receipt_pending;H.beamClear=d.beam_clear;H.pendingTrial=[1,3,4,5].includes(st);
  H.ready=H.pendingTrial||H.receiptPending;H.pendingUs=[2,4,5].includes(st)?us:null;
  if(newTrial||old!==st)lastTransition='Heltec: '+(['ATTESA','START','ARRIVO CONFERMATO','IMPULSO NON VALIDO','ARRIVO PROVVISORIO','TEMPO ANOMALO','DNF','ANNULLATA'][st])+' · '+fmt(us);
  if(st===1&&(newTrial||old!==1||visualStartMs===null))visualStartMs=performance.now()-us/1000;
  if(st!==1)visualStartMs=null;
  if(d.start_id>0&&d.bib>0){H.bib=d.bib;const run=M.hardwareTrial(d.start_id);
   if(run){H.activeRunId=run.id;H.seenStart=true;}
   else if(H.pendingTrial){const created=M.addStart(d.bib,Math.floor(d.start_id/1000),d.start_id);if(created){H.activeRunId=created.id;H.seenStart=true;}else H.lastError='Prova non associata: verifica atleta e archivio';}
   if(d.trial_session>0&&d.trial_nonce>0)consumedKey=String(d.trial_session)+':'+String(d.trial_nonce)+':'+String(d.bib);
  }
  if(d.start_id>0&&(d.bib>0||st===7)){
   const run=M.hardwareTrial(d.start_id);
   if(H.receiptPending&&[2,6,7].includes(st)){
    const result=M.hardwareReceipt(d,true);
    if(result){H.recorded=true;H.activeRunId=result.id;if(Date.now()-lastReceiptAttempt>=1500&&!actionBusy&&!queuedAction){lastReceiptAttempt=Date.now();queueAction('receipt',{start_id:d.start_id,revision:d.revision});}}
    else H.lastError='Risultato non archiviato: prossima partenza bloccata';
   }else if([2,6,7].includes(st))H.recorded=!!run&&run.status===(st===7?'CANCELLED':st===6?'DNF':'FINISHED');
  }
  if(st===0){H.seenStart=false;H.activeRunId=null;H.bib=null;H.pendingUs=null;}
  lastNativeState=st;setView();
 };
 window.KAIROS_HELTEC_ONERROR=function(message){
  H.connected=false;H.beamClear=false;permit=null;permitMessage='Consenso da verificare';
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
   let cycle=0;setInterval(()=>{if(!controlBusy){if(queuedPermit!==null||queuedAction||countdownRequest){sendNext();return;}controlBusy=true;try{const showDiag=screen&&!screen.hidden&&!screen.querySelector('#kd-hwdiag').hidden;if(showDiag&&Date.now()-diagnosticRequestAt>=1800){diagnosticRequestAt=Date.now();control('diagnostics');}else control(cycle++%2===0?'training':'lookup');}catch(e){controlBusy=false;}}},700);
   select=panel.querySelector('#heltec-bib');
   view=panel.querySelector('#heltec-state');
   sub=panel.querySelector('#heltec-source');
   panel.querySelector('#heltec-assign').disabled=true;
   panel.querySelector('#heltec-selection').textContent='Pettorale associato dal firmware START.';

  }
  screen=document.createElement('section');
  screen.id='kd-race';
  const raceStyle=document.createElement('style');raceStyle.textContent=`
#kd-race{--race-bg:#061626;--race-panel:#102b43;--race-border:#3878a0;--race-text:#f5faff;--race-muted:#b8d5e8;--race-accent:#36dfff;position:fixed;inset:0;z-index:99999;background:var(--race-bg);color:var(--race-text);font-family:system-ui,Arial,sans-serif;display:flex;flex-direction:column;overflow:hidden;padding:0;box-sizing:border-box}
#kd-race[hidden],#kd-race [hidden]{display:none!important}
#kd-race *{box-sizing:border-box}#kd-race button{touch-action:manipulation;min-height:48px;color:var(--race-text);border:1px solid var(--race-border);background:var(--race-panel);font-weight:850;font-size:14px;border-radius:11px}#kd-race button:disabled{opacity:.42}
#kd-race button:focus-visible,#kd-race summary:focus-visible{outline:3px solid var(--race-accent);outline-offset:2px}
#kd-race .kd-header{flex:none;padding:10px 12px;border-bottom:2px solid #29c8f4;display:flex;align-items:center;gap:10px;justify-content:space-between;background:var(--race-bg)}
#kd-race .kd-logo{width:44px;height:44px;border-radius:12px;flex:none}
#kd-race .kd-brand{flex:1;min-width:0}#kd-race .kd-brand small{display:block;color:var(--race-muted);font-weight:850;font-size:10px;letter-spacing:1px}
#kd-race .kd-brand strong{display:block;font-size:clamp(23px,6vw,35px);font-style:italic;line-height:1.05;font-weight:950;letter-spacing:-.7px}#kd-race .kd-brand em{color:var(--race-accent)}
#kd-race #kd-link{font-size:11px;line-height:1.3;font-weight:850;color:#ffbe50;margin:5px 0 0}#kd-race #kd-link[data-connected=true]{color:#71f3a5}
#kd-race .kd-gear{width:48px;padding:7px;display:grid;place-items:center;flex:none;font-size:25px}
#kd-race .kd-scroll{flex:1;min-height:0;overflow:auto;overscroll-behavior:contain;padding:12px;scroll-behavior:auto}
#kd-race .kd-wrap{max-width:780px;margin:auto;display:grid;gap:11px}
#kd-race #kd-manage{width:100%;background:#12558b;color:white;border:1px solid #39b9ef;font-size:16px}
#kd-race .kd-card{border:1px solid var(--race-border);background:var(--race-panel);border-radius:15px;padding:14px;min-width:0}
#kd-race .kd-label{font-size:12px;letter-spacing:1px;font-weight:900;color:var(--race-muted);line-height:1.25}
#kd-race .kd-current{text-align:center;background:radial-gradient(ellipse at 75% 100%,#1b577d,#0a263e 64%,#091d30);border:2px solid #3cc9ee;padding:16px 9px}
#kd-race .kd-current[data-mode=arrived]{border-color:#59e990}#kd-race .kd-current[data-mode=invalid]{border-color:#ff6575}#kd-race .kd-current[data-mode=offline]{border-color:#ffab56}
#kd-race #kd-label{color:var(--race-muted);font-size:12px;font-weight:900;letter-spacing:.5px;line-height:1.3}
#kd-race #kd-athlete{font-size:clamp(24px,6vw,42px);font-weight:950;font-style:italic;line-height:1.12;overflow-wrap:anywhere;margin:9px 0 4px;color:var(--race-text)}
#kd-race #kd-time{font-size:clamp(40px,12vw,102px);font-weight:950;letter-spacing:-.055em;font-style:italic;line-height:1.12;font-variant-numeric:tabular-nums;white-space:nowrap;color:var(--race-text);margin:5px 0 10px}
#kd-race #kd-time[data-mode=live]{color:var(--race-accent)}#kd-race #kd-time[data-mode=arrived]{color:#65ff9f}#kd-race #kd-time[data-mode=offline]{color:#b4c6d4}#kd-race #kd-time[data-mode=invalid]{color:#ff8490}
#kd-race #kd-next-card[data-mode=found]{background:#ffdf36;color:#111927;border-color:#fff39c}
#kd-race #kd-next-card[data-mode=confirmed]{background:#087e39;color:#fff;border-color:#59e990}
#kd-race #kd-next-card[data-mode=error]{background:#9e1d2b;color:#fff;border-color:#ff6d7f}
#kd-race #kd-next-card:not([data-mode=idle]) .kd-label,#kd-race #kd-next-card:not([data-mode=idle]) #kd-next-status{color:inherit}
#kd-race #kd-next,#kd-race #kd-last{font-size:clamp(20px,5.5vw,32px);font-weight:900;line-height:1.16;overflow-wrap:anywhere;margin:7px 0 3px;color:inherit}
#kd-race #kd-next-status{font-size:12px;font-weight:750;color:var(--race-muted)}
#kd-race .kd-last{border-color:#4bea90;background:#103c31;color:#fff}#kd-race .kd-last .kd-label{color:#8df2b5}#kd-race #kd-last{color:#fff}#kd-race #kd-last-time{color:#75ffa6;font-size:clamp(32px,8vw,52px);font-weight:950;font-variant-numeric:tabular-nums;line-height:1.15;margin-top:8px}
#kd-race .kd-rank-row{display:flex;justify-content:space-between;align-items:baseline;gap:12px;padding:11px 0;border-bottom:1px solid var(--race-border);font-size:16px}#kd-race .kd-rank-row span{min-width:0;overflow-wrap:anywhere}#kd-race .kd-rank-row strong{white-space:nowrap;font-variant-numeric:tabular-nums}
#kd-race #kd-rank-title{color:var(--race-accent)}#kd-race #kd-diagnostic{font-size:13px;overflow-wrap:anywhere;color:var(--race-muted);margin:6px 0}
#kd-race .kd-consent{flex:none;background:var(--race-bg);border-top:2px solid var(--race-border);padding:10px 12px calc(10px + env(safe-area-inset-bottom,0px))}
#kd-race .kd-consent-inner{max-width:780px;margin:auto}#kd-race #kd-permit{font-size:12px;font-weight:850;line-height:1.35;margin:0 0 8px;padding:8px 10px;border-radius:9px;background:#57420c;color:#fff4bb}
#kd-race #kd-consent[data-mode=on] #kd-permit{background:#08753a;color:#fff}#kd-race #kd-consent[data-mode=off] #kd-permit{background:#a51b2a;color:#fff}
#kd-race .kd-actions{display:grid;grid-template-columns:1fr 1fr;gap:9px}#kd-race #kd-stop,#kd-race #kd-go{font-size:19px;min-height:60px;font-weight:950;color:#fff;line-height:1.1}#kd-race #kd-stop{background:#bd1d34;border:2px solid #ff8191}#kd-race #kd-go{background:#087e39;border:2px solid #61ec9b}
#kd-race #kd-accidental-wrap{flex:none;padding:8px 12px;background:var(--race-bg);border-top:2px solid #ffca28}
#kd-race #kd-accidental{display:block;width:100%;max-width:780px;margin:auto;background:#ffca28;color:#171000;border:3px solid #704500;font-size:clamp(20px,5vw,32px);font-weight:950;min-height:84px;line-height:1.15}
#kd-race #kd-auto-seconds{text-align:center;font-weight:900;margin:4px 0 7px;font-size:17px}
#kd-race #kd-hwdiag{flex:1;overflow:auto;padding:16px;background:var(--race-bg)}
#kd-race #kd-hwdiag dl{display:grid;grid-template-columns:1.3fr 1fr;max-width:780px;margin:12px auto}
#kd-race #kd-hwdiag dt,#kd-race #kd-hwdiag dd{margin:0;padding:9px 5px;border-bottom:1px solid var(--race-border);overflow-wrap:anywhere}
#kd-race #kd-hwdiag dd{text-align:right;font-weight:850;font-variant-numeric:tabular-nums}
#kd-race #kd-settings{flex:none;background:var(--race-bg);border-bottom:1px solid var(--race-border);padding:12px;max-height:40vh;overflow:auto}#kd-race .kd-settings-inner{max-width:780px;margin:auto;display:grid;gap:8px}#kd-race .kd-settings-inner button[aria-pressed=true]{border:3px solid var(--race-accent)}
#kd-race[data-theme=sun]{--race-bg:#fff;--race-panel:#f2f5f8;--race-border:#111;--race-text:#111;--race-muted:#222;--race-accent:#064d9c}
#kd-race[data-theme=sun] .kd-header{border-color:#064d9c}#kd-race[data-theme=sun] #kd-link{color:#9e3500}#kd-race[data-theme=sun] #kd-link[data-connected=true]{color:#075b25}
#kd-race[data-theme=sun] .kd-current{background:#fff;border:3px solid #111}#kd-race[data-theme=sun] .kd-card{border-width:2px}#kd-race[data-theme=sun] #kd-time[data-mode=live]{color:#000}#kd-race[data-theme=sun] #kd-time[data-mode=arrived]{color:#006b29}#kd-race[data-theme=sun] #kd-time[data-mode=offline]{color:#444}#kd-race[data-theme=sun] #kd-time[data-mode=invalid]{color:#a70018}
#kd-race[data-theme=sun] #kd-next-card[data-mode=found]{background:#ffdf00;border-color:#111}#kd-race[data-theme=sun] #kd-next-card[data-mode=confirmed]{background:#006b29;border-color:#003d18}
#kd-race[data-theme=sun] .kd-last{background:#fff;color:#111;border-color:#006b29}#kd-race[data-theme=sun] .kd-last .kd-label,#kd-race[data-theme=sun] #kd-last-time{color:#006b29}#kd-race[data-theme=sun] #kd-last{color:#111}
#kd-race[data-theme=sun] #kd-stop{background:#a70018;border-color:#61000f}#kd-race[data-theme=sun] #kd-go{background:#006b29;border-color:#003d18}
@media(min-width:650px){#kd-race .kd-wrap{grid-template-columns:1fr 1fr}#kd-race .kd-current,#kd-race .kd-full{grid-column:1/-1}}
@media(max-width:350px){#kd-race .kd-logo{display:none}#kd-race #kd-time{font-size:40px}#kd-race .kd-card{padding:10px}}
/* Keep the existing management page and its controls; match the race palette. */
body.finish-v10{background:#061626}body.finish-v10 .finish-brand-name{font-style:italic}body.finish-v10 .finish-card{background:#102b43;border-color:#3878a0}body.finish-v10 .latest-finish{background:#103c31;color:#fff}body.finish-v10 .latest-finish #last-name{color:#fff}body.finish-v10 .latest-finish #last-time{color:#75ffa6}
html[data-finish-theme=sun] body.finish-v10{--text:#111;--muted:#222;--green:#006b29;--red:#a70018;--yellow:#704800;--cyan:#064d9c;background:#fff;color:#111}
html[data-finish-theme=sun] body.finish-v10 :is(.finish-appbar,.finish-nav,.finish-card,.finish-kpi,.finish-details,.setup-countdown,.big-timer,.item,.finish-shortcuts a,.finish-details[open] summary,.selected-competitor,.badge,.stat,.empty){background:#f2f5f8;color:#111;border-color:#333;box-shadow:none}
html[data-finish-theme=sun] body.finish-v10 :is(.small,.muted,.section-overline,.kpi-title,.kpi-foot,.finish-intro p,.finish-card-desc,.timer-label,.timer-hint,.details-content p,.last-detail span,.item-sub,.finish-shortcuts small,.finish-select-line label){color:#222}
html[data-finish-theme=sun] body.finish-v10 :is(.kpi-value,.item .bib,.item .name,.finish-rank-table td,.finish-best-table td,.finish-recent-table td,th,.last-detail strong,#last-name){color:#111}
html[data-finish-theme=sun] body.finish-v10 :is(#last-time,#time-display,.result-good,.item-time,.status-dot){color:#006b29}
html[data-finish-theme=sun] body.finish-v10 :is(.finish-nav a,.section-link,.file-upload,button.dark,button.ghost,input,select){background:#fff;color:#111;border:2px solid #333}
html[data-finish-theme=sun] body.finish-v10 .finish-nav a.current{background:#064d9c;color:white}
html[data-finish-theme=sun] body.finish-v10 .finish-connection>span{background:white;color:#111;border-color:#333}html[data-finish-theme=sun] body.finish-v10 .finish-connection b{color:#006b29}html[data-finish-theme=sun] body.finish-v10 .finish-connection b.down{color:#a70018}
`;
  document.head.appendChild(raceStyle);
  screen.innerHTML=`<div class="kd-header"><img class="kd-logo" src="./kairos-icon.svg" alt=""><div class="kd-brand"><small>CRONOMETRAGGIO SCI</small><strong>KAIROS <em>FINISH</em></strong><p id="kd-link" role="status">COLLEGAMENTO IN CORSO</p></div><button id="kd-gear" class="kd-gear" type="button" aria-label="Impostazioni" aria-expanded="false">⚙</button></div>
  <div id="kd-settings" hidden><div class="kd-settings-inner"><strong>IMPOSTAZIONI FINISH</strong><div class="kd-card"><div class="kd-label">VERSIONE APP FINISH</div><strong id="kd-app-version" style="font-size:16px;overflow-wrap:anywhere"></strong></div><div class="kd-actions"><button id="kd-race-theme" type="button" aria-pressed="true">RACE SCURO</button><button id="kd-sun-theme" type="button" aria-pressed="false">☀ ALTA VISIBILITÀ</button></div><div class="kd-card"><div class="kd-label" id="kd-countdown">COUNTDOWN START · —</div><input id="kd-seconds" type="number" inputmode="numeric" min="6" max="300" step="1" aria-label="Secondi countdown"><button id="kd-save-seconds" type="button">SALVA SECONDI</button><p id="kd-seconds-status" class="kd-label" role="status"></p></div><div class="kd-card"><div class="kd-label">VERIFICA ARRIVO · 3–60 s</div><input id="kd-verify" type="number" min="3" max="60" step="1" inputmode="numeric" value="5"><button id="kd-save-verify" type="button">SALVA VERIFICA</button><p id="kd-verify-status" class="kd-label"></p></div><p id="kd-diagnostic"></p><button id="kd-hwdiag-open" type="button">DIAGNOSTICA HELTEC FINISH</button><button id="kd-settings-close" type="button">TORNA A FINISH</button></div></div>
  <section id="kd-hwdiag" hidden><button id="kd-hwdiag-close" type="button">← FINISH</button><h2>DIAGNOSTICA HELTEC FINISH</h2><p id="kd-hwdiag-status" role="status"></p><dl></dl><p>UTC coerente software non equivale a verifica metrologica. LoRa inizializzata non significa collegamento radio verificato.</p><p>Batteria, RSSI/SNR e assorbimento non disponibili in questa API.</p></section>
  <div class="kd-scroll"><div class="kd-wrap"><button id="kd-manage" class="kd-full" type="button">PASSA A KAIROS APP ›</button><div class="kd-card kd-current" id="kd-current" data-mode="idle"><div class="kd-label" id="kd-current-title">ATLETA IN PISTA</div><h2 id="kd-athlete">—</h2><div id="kd-time" data-mode="idle">00:00.00</div><div id="kd-label" role="status">IN ATTESA DI DATI</div></div>
  <div class="kd-card kd-full" id="kd-incident" hidden><div class="kd-label" id="kd-incident-title"></div><p id="kd-incident-status"></p><div id="kd-close-request" hidden role="alert" style="border:2px solid #f59e0b;border-radius:12px;padding:12px;margin:10px 0"><strong id="kd-close-reason"></strong><p id="kd-close-question"></p><div style="display:grid;gap:8px"><button id="kd-close-yes" type="button" style="background:#a51b2a;color:white">SÌ · ANNULLA E CHIUDI</button><button id="kd-close-no" type="button">NO · MANTIENI LA PROVA</button></div><p class="kd-label">Nessun consenso automatico. I risultati registrati non saranno modificati.</p></div><div id="kd-passages"></div><div id="kd-normal-resolution" style="display:grid;gap:8px"><button id="kd-rearm" type="button" style="background:#775018;color:white">RIARMA FINISH · IGNORA / NUOVO PASSAGGIO</button><button id="kd-confirm-passage" type="button" style="background:#087e39;color:white">CONFERMA TEMPO SELEZIONATO</button><button id="kd-dnf" type="button" style="background:#a51b2a;color:white">DNF · NON ARRIVATO</button></div><p id="kd-incident-message" role="status"></p></div>
  <div class="kd-card" id="kd-next-card" data-mode="idle"><div class="kd-label">PROSSIMO A PARTIRE</div><h2 id="kd-next">—</h2><div id="kd-next-status"></div></div>
  <div class="kd-card kd-last"><div class="kd-label">ULTIMO ARRIVO REGISTRATO</div><h2 id="kd-last">—</h2><div id="kd-last-time">—</div></div>
  <div class="kd-card kd-full"><div class="kd-rank-heading">🏆 <span id="kd-rank-title">CLASSIFICA · MANCHE 1</span></div><div id="kd-rank"></div></div></div></div>
  <div id="kd-accidental-wrap" hidden><p id="kd-auto-seconds" role="status"></p><button id="kd-accidental" type="button">PASSAGGIO ACCIDENTALE<br>IGNORA E CONTINUA</button></div>
  <div id="kd-consent" class="kd-consent" data-mode="unknown"><div class="kd-consent-inner"><p id="kd-permit" role="status">Consenso da verificare</p><div class="kd-actions"><button id="kd-stop" type="button">STOP</button><button id="kd-go" type="button">CONSENSO</button></div></div></div>`;
  screen.querySelector('#kd-app-version').textContent=H.appVersion;
  let raceTheme='race';try{if(localStorage.getItem('kairos.finish.theme')==='sun')raceTheme='sun';}catch(_){}
  function setRaceTheme(theme){raceTheme=theme==='sun'?'sun':'race';screen.dataset.theme=raceTheme;document.documentElement.dataset.finishTheme=raceTheme;screen.querySelector('#kd-race-theme').setAttribute('aria-pressed',String(raceTheme==='race'));screen.querySelector('#kd-sun-theme').setAttribute('aria-pressed',String(raceTheme==='sun'));try{localStorage.setItem('kairos.finish.theme',raceTheme);}catch(_){}}
  setRaceTheme(raceTheme);
  screen.querySelector('#kd-race-theme').onclick=()=>setRaceTheme('race');
  screen.querySelector('#kd-sun-theme').onclick=()=>setRaceTheme('sun');
  function showRaceSettings(show){screen.querySelector('#kd-settings').hidden=!show;screen.querySelector('#kd-gear').setAttribute('aria-expanded',String(show));}
  showRaceSettings(false);
  function closeHardwareDiag(){screen.querySelector('#kd-hwdiag').hidden=true;screen.querySelector('.kd-scroll').hidden=false;}
  screen.querySelector('#kd-hwdiag-open').onclick=()=>{showRaceSettings(false);screen.querySelector('.kd-scroll').hidden=true;screen.querySelector('#kd-hwdiag').hidden=false;renderDiagnostics();};
  screen.querySelector('#kd-hwdiag-close').onclick=closeHardwareDiag;
  screen.querySelector('#kd-accidental').onclick=quickAccidental;
  screen.querySelector('#kd-gear').onclick=()=>showRaceSettings(screen.querySelector('#kd-settings').hidden);
  screen.querySelector('#kd-settings-close').onclick=()=>showRaceSettings(false);
  document.body.appendChild(screen);
  screen.querySelector('#kd-manage').onclick=()=>{showRaceSettings(false);screen.hidden=true;};
  const seconds=screen.querySelector('#kd-seconds'),saveSeconds=screen.querySelector('#kd-save-seconds');let dirty=false;
  seconds.addEventListener('input',()=>{dirty=true;});
  const syncSeconds=()=>{if(!dirty&&document.activeElement!==seconds)seconds.value=H.connected&&trainingConfig&&Date.now()-configAt<7000?trainingConfig.seconds:'';saveSeconds.disabled=!H.canSetCountdown();screen.querySelector('#kd-seconds-status').textContent=H.countdownStatus();};
  saveSeconds.onclick=async()=>{try{await H.setCountdown(Number(seconds.value));dirty=false;syncSeconds();}catch(e){alert(e.message);syncSeconds();}};setInterval(syncSeconds,500);syncSeconds();
  const back=document.createElement('button');back.id='kd-legacy-back';back.textContent='PASSA A KAIROS FINISH';back.style.cssText='position:fixed;bottom:8px;right:8px;z-index:99998;padding:14px;background:#12558b;color:#fff;border:1px solid #36d4ff;border-radius:10px;font-weight:900;min-height:48px';back.onclick=()=>{showRaceSettings(false);screen.hidden=false;renderDisplay();};document.body.appendChild(back);
  for(const [id,v] of [['kd-stop',0],['kd-go',1]])screen.querySelector('#'+id).onclick=()=>setPermit(v);
  screen.querySelector('#kd-close-yes').onclick=()=>answerClose('cancel');
  screen.querySelector('#kd-close-no').onclick=()=>answerClose('keep');
  screen.querySelector('#kd-rearm').onclick=()=>resolveTrial('rearm');
  screen.querySelector('#kd-dnf').onclick=()=>resolveTrial('dnf');
  screen.querySelector('#kd-confirm-passage').onclick=()=>resolveTrial('confirm',selectedPassage);
  const verify=screen.querySelector('#kd-verify'),verifySave=screen.querySelector('#kd-save-verify');let verifyDirty=false;
  verify.oninput=()=>verifyDirty=true;
  verifySave.onclick=()=>{const n=Number(verify.value);if(!Number.isInteger(n)||n<3||n>60){alert('Inserisci da 3 a 60 secondi');return;}if(!canConfigure()||!currentStop()){alert('Prima STOP e fine prova');return;}if(queueAction('verification',{seconds:n}))verifyDirty=false;};
  setInterval(()=>{if(!verifyDirty&&document.activeElement!==verify&&trial)verify.value=trial.verify_seconds;verifySave.disabled=!canConfigure()||!currentStop()||actionBusy||!!queuedAction;screen.querySelector('#kd-verify-status').textContent=H.connected&&trial?'Heltec: '+trial.verify_seconds+' s':'Valore Heltec non verificato';updateTrialPanel();},500);
  setInterval(showTimer,30);
  setInterval(()=>{renderDisplay();renderDiagnostics();},500);
  athleteOptions();setView();
  try{window.AndroidHeltec.requestTempo();}catch(e){window.KAIROS_HELTEC_ONERROR(e.message);}
  setInterval(()=>{athleteOptions();try{window.AndroidHeltec.requestTempo();}catch(e){window.KAIROS_HELTEC_ONERROR(e.message);}},250);
  setInterval(()=>{if(Date.now()-H.lastSeenAt>2500&&H.connected){window.KAIROS_HELTEC_ONERROR('Dati cronometro non aggiornati');}},500);
 });
})();
