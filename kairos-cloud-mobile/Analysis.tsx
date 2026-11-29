import React,{useEffect,useMemo,useState} from 'react';
import {ActivityIndicator,Pressable,ScrollView,StyleSheet,Text,TextInput,View,RefreshControl} from 'react-native';
import {supabase} from './supabase';

export type AnalysisMode='search'|'ranking'|'compare';
type Group={id:string;name:string;organization_id:string};
type Training={id:string;group_id:string;organization_id:string;title:string;started_on:string;discipline:string|null};
type Run={id:string;session_id:string;organization_id:string;athlete_id:string|null;athlete_name:string;category:string|null;bib:number;run_number:number;elapsed_us:number|null;status:string;timing_verified:boolean};
type Entry=Run & {training:Training;groupName:string;athleteKey:string};
type Opt={id:string;label:string};
const C={bg:'#06111d',panel:'#102a43',line:'#215277',text:'#f1f7fb',muted:'#a9c2d7',cyan:'#54d9fb',green:'#4cf07b',warn:'#f9d67b'};
const colors=['#54d9fb','#ffae53','#4cf07b','#c4a8ff','#f58bb8'];
const initial={athlete:'',category:'',discipline:'',group:'',session:'',from:'',to:'',bib:'',run:'',status:'',min:'',max:'',verified:true,sort:'date'};
const seconds=(us:number|null)=>us==null?'—':(us/1000000).toFixed(2)+' s';
const valid=(r:Run)=>r.status==='FINISHED'&&r.elapsed_us!=null&&Number.isFinite(r.elapsed_us)&&r.elapsed_us>0;
const unique=(v:Opt[])=>[...new Map(v.map(x=>[x.id,x])).values()].sort((a,b)=>a.label.localeCompare(b.label,'it'));
const options=(v:(string|null)[])=>unique(v.filter((x):x is string=>!!x).map(x=>({id:x,label:x})));
const dateOK=(s:string)=>!s||(/^\d{4}-\d{2}-\d{2}$/.test(s)&&!isNaN(Date.parse(s+'T00:00:00Z'))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s);
function Pick({label,value,items,onChange,all='Tutti'}:{label:string;value:string;items:Opt[];onChange:(v:string)=>void;all?:string}){
 return <View style={{marginTop:12}}><Text style={st.label}>{label}</Text><ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{gap:7,paddingVertical:4}}>{[{id:'',label:all},...items].map(x=><Pressable key={x.id} accessibilityRole="button" accessibilityState={{selected:value===x.id}} onPress={()=>onChange(x.id)} style={[st.chip,value===x.id&&st.selected]}><Text style={[st.chipText,value===x.id&&{color:C.cyan}]}>{x.label}</Text></Pressable>)}</ScrollView></View>;
}
function Field({label,value,onChange,numeric=false,placeholder}:{label:string;value:string;onChange:(v:string)=>void;numeric?:boolean;placeholder?:string}){
 return <View style={{flex:1,minWidth:0}}><Text style={st.label}>{label}</Text><TextInput style={st.input} value={value} onChangeText={onChange} placeholder={placeholder||'Tutti'} placeholderTextColor={C.muted} keyboardType={numeric?'decimal-pad':'default'} autoCorrect={false} autoCapitalize="none"/></View>;
}
async function pages<T>(get:(from:number,to:number)=>PromiseLike<{data:T[]|null;error:unknown}>,limit:number,alive:()=>boolean):Promise<{rows:T[];truncated:boolean}>{
 const rows:T[]=[];
 while(alive()){
  const n=Math.min(500,limit+1-rows.length);
  if(n<=0)break;
  const r=await get(rows.length,rows.length+n-1);
  if(r.error)throw r.error;
  const batch=r.data||[];rows.push(...batch);
  if(batch.length<n)break;
 }
 return {rows:rows.slice(0,limit),truncated:rows.length>limit};
}
export default function Analysis({mode,groups,userId}:{mode:AnalysisMode;groups:Group[];userId:string}){
 const [sessions,setSessions]=useState<Training[]>([]);
 const [runs,setRuns]=useState<Run[]>([]);
 const [loading,setLoading]=useState(true);
 const [error,setError]=useState('');
 const [partial,setPartial]=useState(false);
 const [reload,setReload]=useState(0);
 const [f,setF]=useState(initial);
 const [chosen,setChosen]=useState<string[]>([]);
 const [visible,setVisible]=useState(50);
 const set=(k:keyof typeof initial,v:string|boolean)=>{setF(prev=>({...prev,[k]:v,...(k==='session'?{run:''}: {})}));setVisible(50);if(k==='session')setChosen([]);};
 useEffect(()=>{
  let current=true;setLoading(true);setError('');setPartial(false);setSessions([]);setRuns([]);
  void(async()=>{
   try{
    const auth=await supabase.auth.getUser();
    if(auth.error||auth.data.user?.id!==userId)throw Error('Sessione cambiata');
    const t=await pages<Training>((a,b)=>supabase.from('kairos_sessions').select('id,group_id,organization_id,title,started_on,discipline').not('published_at','is',null).order('started_on',{ascending:false}).order('id').range(a,b),1000,()=>current);
    if(!current)return;
    const rs:Run[]=[];let cut=t.truncated;
    for(let i=0;i<t.rows.length&&current;i+=100){
     const ids=t.rows.slice(i,i+100).map(x=>x.id);
     const r=await pages<Run>((a,b)=>supabase.from('kairos_results').select('id,session_id,organization_id,athlete_id,athlete_name,category,bib,run_number,elapsed_us,status,timing_verified').in('session_id',ids).order('id').range(a,b),Math.max(0,20000-rs.length),()=>current);
     rs.push(...r.rows);cut=cut||r.truncated;if(rs.length>=20000&&i+100<t.rows.length){cut=true;break;}
    }
    if(current){setSessions(t.rows);setRuns(rs);setPartial(cut);}
   }catch{if(current)setError('Impossibile leggere l’archivio autorizzato. Aggiorna e riprova.');}
   finally{if(current)setLoading(false);}
  })();
  return ()=>{current=false;};
 },[userId,reload]);
 const entries=useMemo(()=>{
  const map=new Map(sessions.map(t=>[t.id,t]));const gs=new Map(groups.map(g=>[g.id,g.name]));
  return runs.flatMap(r=>{const t=map.get(r.session_id);return t&&t.organization_id===r.organization_id?[{...r,training:t,groupName:gs.get(t.group_id)||'Gruppo autorizzato',athleteKey:r.athlete_id?r.organization_id+':'+r.athlete_id:''}]:[];});
 },[runs,sessions,groups]);
 const athleteOpts=unique(entries.filter(x=>x.athleteKey).map(x=>({id:x.athleteKey,label:x.athlete_name})));
 const groupOpts=unique(sessions.filter(t=>groups.some(g=>g.id===t.group_id)).map(t=>({id:t.group_id,label:groups.find(g=>g.id===t.group_id)!.name})));
 const sessionOpts=unique(sessions.filter(t=>(!f.group||t.group_id===f.group)&&(!f.discipline||t.discipline===f.discipline)&&(!f.from||t.started_on>=f.from)&&(!f.to||t.started_on<=f.to)).map(t=>({id:t.id,label:t.started_on+' · '+t.title+(t.discipline?' · '+t.discipline:'')})));
 const badDate=!dateOK(f.from)||!dateOK(f.to)||!!(f.from&&f.to&&f.from>f.to);
 const number=(v:string)=>Number(v.replace(',','.'));
 const badNum=[f.min,f.max].some(v=>v.trim()!==''&&(!/^\d+(?:[.,]\d+)?$/.test(v)||!Number.isFinite(number(v))))||!!(f.min&&f.max&&number(f.min)>number(f.max))||[f.bib,f.run].some(v=>v!==''&&!/^\d+$/.test(v));
 const filtered=useMemo(()=>entries.filter(r=>
  (!f.athlete||r.athleteKey===f.athlete)&&(!f.category||r.category===f.category)&&(!f.discipline||r.training.discipline===f.discipline)&&(!f.group||r.training.group_id===f.group)&&(!f.session||r.session_id===f.session)&&(!f.from||r.training.started_on>=f.from)&&(!f.to||r.training.started_on<=f.to)&&(!f.bib||r.bib===Number(f.bib))&&(!f.run||r.run_number===Number(f.run))&&(!f.status||r.status===f.status)&&(!f.verified||r.timing_verified)&&(!f.min||(r.elapsed_us!==null&&r.elapsed_us>=number(f.min)*1000000))&&(!f.max||(r.elapsed_us!==null&&r.elapsed_us<=number(f.max)*1000000))
 ),[entries,f]);
 const validRows=filtered.filter(valid);
 const sorted=[...filtered].sort((a,b)=>f.sort==='best'?(valid(a)?a.elapsed_us!:Infinity)-(valid(b)?b.elapsed_us!:Infinity):f.sort==='athlete'?a.athlete_name.localeCompare(b.athlete_name):b.training.started_on.localeCompare(a.training.started_on)||a.run_number-b.run_number);
 const ranking=validRows.filter(r=>r.timing_verified).sort((a,b)=>a.elapsed_us!-b.elapsed_us!);
 const compared=validRows.filter(r=>r.timing_verified&&chosen.includes(r.athleteKey));
 const compareOpts=unique(filtered.filter(x=>x.athleteKey).map(x=>({id:x.athleteKey,label:x.athlete_name})));
 const manche=[...new Set(compared.map(r=>r.run_number))].sort((a,b)=>a-b);
 // Do not silently choose one of multiple times for the same athlete/manche.
 const single=(key:string,n:number)=>{const matches=compared.filter(r=>r.athleteKey===key&&r.run_number===n);return matches.length===1?matches[0].elapsed_us!:null;};
 const common=manche.filter(n=>chosen.length>=2&&chosen.every(k=>single(k,n)!==null));
 const bestCommon=common.length?Math.min(...chosen.flatMap(k=>common.map(n=>single(k,n)!))):null;
 const invalid=badDate||badNum;
 return <ScrollView contentContainerStyle={st.content} keyboardShouldPersistTaps="handled" refreshControl={<RefreshControl refreshing={loading} onRefresh={()=>setReload(x=>x+1)} tintColor={C.cyan}/>}>
 <Text style={st.title}>{mode==='search'?'Ricerca avanzata':mode==='ranking'?'Classifiche': 'Confronto atleti'}</Text>
 <Text style={st.muted}>Archivio dei risultati pubblicati e autorizzati. I filtri si combinano fra loro.</Text>
 {loading?<ActivityIndicator color={C.cyan} style={{margin:20}}/>:null}
 {error?<Text style={st.warning}>{error}</Text>:null}
 {partial?<Text style={st.warning}>Archivio oltre il limite di questa versione (1.000 allenamenti / 20.000 manche). Risultati parziali: classifiche e confronti disattivati per evitare analisi incomplete.</Text>:null}
 <View style={st.panel}>
 <Pick label="Disciplina" value={f.discipline} items={options(sessions.map(t=>t.discipline))} onChange={v=>set('discipline',v)}/>
 <Pick label="Gruppo" value={f.group} items={groupOpts} onChange={v=>set('group',v)}/>
 <View style={st.row}><Field label="Dal" value={f.from} onChange={v=>set('from',v)} placeholder="AAAA-MM-GG"/><Field label="Al" value={f.to} onChange={v=>set('to',v)} placeholder="AAAA-MM-GG"/></View>
 <Pick label="Allenamento" value={f.session} items={sessionOpts} onChange={v=>set('session',v)} all={mode==='search'?'Tutti':'Seleziona'}/>
 {mode==='search'?<Pick label="Atleta" value={f.athlete} items={athleteOpts} onChange={v=>set('athlete',v)}/>:null}
 <Pick label="Categoria" value={f.category} items={options(entries.map(t=>t.category))} onChange={v=>set('category',v)}/>
 <View style={st.row}><Field label="Pettorale" value={f.bib} onChange={v=>set('bib',v)} numeric/><Field label="Manche" value={f.run} onChange={v=>set('run',v)} numeric/></View>
 {mode==='search'?<><Pick label="Stato manche" value={f.status} items={options(entries.map(t=>t.status))} onChange={v=>set('status',v)}/><View style={st.row}><Field label="Tempo min (s)" value={f.min} onChange={v=>set('min',v)} numeric/><Field label="Tempo max (s)" value={f.max} onChange={v=>set('max',v)} numeric/></View><Pressable style={st.chip} onPress={()=>set('verified',!f.verified)}><Text style={st.chipText}>{f.verified?'☑':'☐'} Solo tempi verificati</Text></Pressable><Pick label="Ordina per" value={f.sort} items={[{id:'date',label:'Data'},{id:'best',label:'Tempo'},{id:'athlete',label:'Atleta'}]} onChange={v=>set('sort',v||'date')} all="Predefinito"/></>:null}
 <Pressable style={st.reset} onPress={()=>{setF(initial);setChosen([]);setVisible(50);}}><Text style={st.chipText}>AZZERA FILTRI</Text></Pressable>
 </View>
 {invalid?<Text style={st.warning}>Controlla date, numeri e intervalli.</Text>:null}
 {!loading&&!error&&!invalid&&mode==='search'?<><Text style={st.heading}>{filtered.length} manche trovate{partial?' (parziali)':''}</Text>{sorted.slice(0,visible).map(r=><View key={r.id} style={st.result}><View style={{flex:1}}><Text style={st.name}>{r.athlete_name}</Text><Text style={st.muted}>{r.training.started_on} · {r.training.title} · {r.training.discipline||'—'}</Text><Text style={st.muted}>{r.category||'—'} · {r.groupName} · #{r.bib} · M{r.run_number}</Text></View><Text style={st.time}>{valid(r)?seconds(r.elapsed_us):r.status}</Text></View>)}{!filtered.length?<Text style={st.muted}>Nessun risultato con questi filtri.</Text>:null}{visible<filtered.length?<Pressable style={st.reset} onPress={()=>setVisible(n=>n+50)}><Text style={st.chipText}>MOSTRA ALTRI RISULTATI</Text></Pressable>:null}</>:null}
 {!loading&&!error&&!partial&&!invalid&&mode==='ranking'?(!f.session||!f.run?<Text style={st.warning}>Seleziona un allenamento e una manche. Solo tempi conclusi e verificati; non è una classifica ufficiale.</Text>:<><Text style={st.heading}>Graduatoria dei tempi visibili · M{f.run}</Text>{ranking.map((r,i)=><View key={r.id} style={st.result}><Text style={[st.time,{width:34}]}>{i>0&&ranking[i-1].elapsed_us===r.elapsed_us?ranking.findIndex(x=>x.elapsed_us===r.elapsed_us)+1:i+1}</Text><View style={{flex:1}}><Text style={st.name}>{r.athlete_name}</Text><Text style={st.muted}>{r.category||'—'} · +{seconds(r.elapsed_us!-ranking[0].elapsed_us!)}</Text></View><Text style={st.time}>{seconds(r.elapsed_us)}</Text></View>)}{!ranking.length?<Text style={st.muted}>Nessun tempo verificato disponibile.</Text>:null}<Text style={st.muted}>Posizioni calcolate esclusivamente sui risultati visibili al tuo account.</Text></>):null}
 {!loading&&!error&&!partial&&!invalid&&mode==='compare'?(!f.session?<Text style={st.warning}>Seleziona un allenamento per confrontare le stesse manche. Verifica che il tracciato non sia cambiato.</Text>:<>
 <Text style={st.heading}>Seleziona da 2 a 5 atleti</Text>
 {compareOpts.map(x=><Pressable key={x.id} onPress={()=>setChosen(v=>v.includes(x.id)?v.filter(k=>k!==x.id):v.length<5?[...v,x.id]:v)} style={[st.chip,chosen.includes(x.id)&&st.selected,{marginBottom:6}]}><Text style={st.chipText}>{chosen.includes(x.id)?'☑':'☐'} {x.label}</Text></Pressable>)}
 {compareOpts.length<2?<Text style={st.warning}>Sono disponibili meno di due atleti autorizzati per questi filtri.</Text>:null}
 {chosen.length>=2?<><Text style={st.heading}>Confronto prestazioni</Text><Text style={st.muted}>Solo manche concluse e verificate presenti una sola volta per tutti gli atleti selezionati. Tempi in secondi.</Text>
 {!common.length?<Text style={st.warning}>Nessuna manche comune confrontabile.</Text>:null}
 {common.length>0?<><View style={st.panel}>{chosen.map((k,i)=>{const vals=common.map(n=>single(k,n)!);const best=Math.min(...vals);const avg=vals.reduce((a,b)=>a+b,0)/vals.length;return <View key={k} style={{marginBottom:12}}><Text style={[st.name,{color:colors[i]}]}>● {athleteOpts.find(a=>a.id===k)?.label||'Atleta'}</Text><Text style={st.muted}>Migliore {seconds(best)} · Media {seconds(avg)} · Distacco +{seconds(best-bestCommon!)}</Text></View>})}</View>
 <Text style={st.heading}>Tempi per manche</Text>{common.map(n=>{const max=Math.max(...chosen.map(k=>single(k,n)!));return <View key={n} style={st.panel}><Text style={st.name}>Manche {n}</Text>{chosen.map((k,i)=><View key={k} style={{marginTop:9}}><Text style={st.muted}>{athleteOpts.find(a=>a.id===k)?.label} · {seconds(single(k,n))}</Text><View style={{height:8,backgroundColor:C.line,borderRadius:4,marginTop:4}}><View style={{height:8,borderRadius:4,width:((single(k,n)!/max)*100)+'%' as `${number}%`,backgroundColor:colors[i]}}/></View></View>)}</View>})}</>:null}</>:null}
 </>):null}
 </ScrollView>;
}
const st=StyleSheet.create({
 content:{padding:18,paddingBottom:36},title:{color:C.text,fontSize:24,fontWeight:'800',marginBottom:8},heading:{color:C.text,fontSize:19,fontWeight:'800',marginVertical:12},muted:{color:C.muted,fontSize:13,lineHeight:19},label:{color:C.cyan,fontWeight:'700',fontSize:12,marginBottom:6},panel:{backgroundColor:C.panel,borderColor:C.line,borderWidth:1,borderRadius:12,padding:13,marginVertical:12},row:{flexDirection:'row',gap:10,marginTop:12},input:{borderColor:C.line,borderWidth:1,borderRadius:8,color:C.text,backgroundColor:C.bg,padding:10,fontSize:14},chip:{borderColor:C.line,borderWidth:1,borderRadius:8,padding:10,backgroundColor:C.bg},selected:{borderColor:C.cyan},chipText:{color:C.text,fontSize:13,fontWeight:'700'},reset:{borderColor:C.cyan,borderWidth:1,borderRadius:8,padding:12,alignItems:'center',marginTop:12},warning:{color:C.warn,backgroundColor:C.panel,padding:14,borderRadius:8,marginVertical:10},result:{flexDirection:'row',alignItems:'center',gap:9,backgroundColor:C.panel,borderRadius:9,padding:12,marginBottom:8},name:{color:C.text,fontWeight:'700',fontSize:15},time:{color:C.green,fontWeight:'800',fontSize:15}
});
