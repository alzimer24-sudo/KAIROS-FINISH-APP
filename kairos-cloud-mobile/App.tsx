import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator, Alert, FlatList, KeyboardAvoidingView, Platform, Linking,
  Pressable, RefreshControl, SafeAreaView, ScrollView, StatusBar,
  StyleSheet, Text, TextInput, View
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import { createClient } from '@supabase/supabase-js';
import type { Session } from '@supabase/supabase-js';
import { configured, supabase } from './supabase';
import AdminGroups from './AdminGroups';
import GroupManagement from './GroupManagement';
import Analysis from './Analysis';
type Tab='home'|'search'|'ranking'|'compare'|'profile';
const tabs:{id:Tab;icon:string;label:string}[]=[{id:'home',icon:'⌂',label:'Home'},{id:'search',icon:'⌕',label:'Ricerca'},{id:'ranking',icon:'🏆',label:'Classifiche'},{id:'compare',icon:'▥',label:'Confronti'},{id:'profile',icon:'◎',label:'Profilo'}];

type PersonalAthlete = {id:string;organization_id:string;display_name:string;category:string;active:boolean};
type PersonalResult = Result & {session_id:string;athlete_id:string;organization_id:string};
type Group = { id:string; name:string; organization_id:string; archived_at?:string|null };
type Training = { id:string; group_id:string; title:string; started_on:string; discipline:string|null };
type Result = { id:string; bib:number; athlete_name:string; category:string; run_number:number; elapsed_us:number|null; status:string; timing_verified:boolean };
const BG='#06111d', PANEL='#0b253b', BORDER='#215277', WHITE='#f1f7fb', MUTED='#a9c2d7', CYAN='#54d9fb', GREEN='#4cf07b';
function prettyTime(us:number|null):string{
  if(us===null || us<0)return '—';
  const cs=Math.round(us/10000);
  return String(Math.floor(cs/6000)).padStart(2,'0')+':'+String(Math.floor(cs/100)%60).padStart(2,'0')+'.'+String(cs%100).padStart(2,'0');
}
function Button({label,onPress,disabled=false,secondary=false}:{label:string;onPress:()=>void;disabled?:boolean;secondary?:boolean}){
  return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={[styles.btn,secondary&&styles.secondary,disabled&&styles.disabled]}><Text style={[styles.btnText,secondary&&{color:CYAN}]}>{label}</Text></Pressable>;
}
const OAUTH_URL='kairoscloud://auth-callback';
function oauthUrl(url:string|null){return !!url&&(url===OAUTH_URL||url.startsWith(OAUTH_URL+'?')||url.startsWith(OAUTH_URL+'#'));}
const RECOVERY_URL='kairoscloud://reset-password';
function recoveryUrl(url:string|null):boolean {
  return !!url && (url===RECOVERY_URL || url.startsWith(RECOVERY_URL+'?') || url.startsWith(RECOVERY_URL+'#'));
}
// Persist only the PKCE verifier across Android process restarts, not the
// recovery session. Never accept access/refresh tokens from a custom URL.
const recoveryMemory=new Map<string,string>();
const recoveryStorage={
  getItem:async(k:string)=>k.endsWith('-code-verifier')?AsyncStorage.getItem(k):recoveryMemory.get(k)??null,
  setItem:async(k:string,v:string)=>{if(k.endsWith('-code-verifier'))await AsyncStorage.setItem(k,v);else recoveryMemory.set(k,v);},
  removeItem:async(k:string)=>{if(k.endsWith('-code-verifier'))await AsyncStorage.removeItem(k);else recoveryMemory.delete(k);}
};
function enablePkceCrypto(){
  const g=globalThis as any;
  if(!g.crypto)g.crypto={};
  if(!g.crypto.getRandomValues)g.crypto.getRandomValues=(a:Uint32Array)=>Crypto.getRandomValues(a);
  if(!g.crypto.subtle)g.crypto.subtle={};
  if(!g.crypto.subtle.digest)g.crypto.subtle.digest=(algorithm:string,data:Uint8Array)=>{
    if(algorithm!=='SHA-256')throw Error('Unsupported digest');
    return Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256,data);
  };
}
let recoveryClient:ReturnType<typeof createClient>|undefined;
function getRecoveryClient(){
  if(!recoveryClient){
    enablePkceCrypto();
    recoveryClient=createClient(process.env.EXPO_PUBLIC_SUPABASE_URL!,process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY!,{
      auth:{storage:recoveryStorage,storageKey:'kairos-recovery-pkce',persistSession:true,autoRefreshToken:false,detectSessionInUrl:false,flowType:'pkce'}
    });
  }
  return recoveryClient;
}
function Recovery({initialEmail,link,onBack}:{initialEmail:string;link:string|null;onBack:()=>void}){
  const [email,setEmail]=useState(initialEmail);
  const [verified,setVerified]=useState(false);
  const [password,setPassword]=useState('');
  const [repeat,setRepeat]=useState('');
  const [showPassword,setShowPassword]=useState(false);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  const handled=React.useRef<string|null>(null);
  useEffect(()=>{
    if(!link||handled.current===link||!recoveryUrl(link))return;
    handled.current=link;
    setBusy(true);setMessage('');
    void (async()=>{
      try{
        const code=new URL(link).searchParams.get('code');
        if(!code){setMessage('Link non valido o scaduto. Richiedi un nuovo link dall’app.');return;}
        const v=await getRecoveryClient().auth.exchangeCodeForSession(code);
        if(v.error||!v.data.session){setMessage('Link non valido, scaduto o aperto su un altro dispositivo. Richiedine uno nuovo.');return;}
        setVerified(true);
      }catch{setMessage('Impossibile verificare il link. Richiedine uno nuovo.');}
      finally{setBusy(false);}
    })();
  },[link]);
  async function send(){
    if(!/^\S+@\S+\.\S+$/.test(email.trim())){setMessage('Inserisci una email valida.');return;}
    setBusy(true);setMessage('');
    try{
      const client=getRecoveryClient();
      const r=await client.auth.resetPasswordForEmail(email.trim(),{redirectTo:RECOVERY_URL});
      if(r.error){setMessage('Invio non riuscito. Riprova tra poco.');return;}
      setMessage('Se l’account esiste, riceverai un link. Aprilo su questo telefono per scegliere la nuova password.');
    }catch{setMessage('Invio non riuscito.');}finally{setBusy(false);}
  }
  async function reset(){
    if(busy)return;
    if(!verified){setMessage('Prima apri il nuovo link di recupero ricevuto via email.');return;}
    if(password.length<12||password!==repeat){setMessage('Usa almeno 12 caratteri e verifica che le password coincidano.');return;}
    setBusy(true);setMessage('');
    try{
      const client=getRecoveryClient();
      const u=await client.auth.updateUser({password});
      if(u.error){setMessage('Password non aggiornata: '+u.error.message);return;}
      setPassword('');setRepeat('');setShowPassword(false);setVerified(false);
      try{await client.auth.signOut({scope:'local'});}catch{ /* session not persisted */ }
      recoveryMemory.clear();
      Alert.alert('Password aggiornata','Ora accedi con la nuova password.',[{text:'OK',onPress:onBack}],{cancelable:false});
    }catch{setMessage('Operazione non completata. Riprova.');}
    finally{setBusy(false);}
  }
  async function cancel(){
    if(verified){
      setBusy(true);
      try{await getRecoveryClient().auth.signOut({scope:'local'});}catch{ /* session not persisted */ }
      recoveryMemory.clear();
    }
    onBack();
  }
  return <KeyboardAvoidingView style={{flex:1}} behavior={Platform.OS==='ios'?'padding':undefined}>
    <ScrollView keyboardShouldPersistTaps="always" keyboardDismissMode="on-drag" contentContainerStyle={styles.center}>
      <Text style={styles.title}>Recupera password</Text>
      {!verified?<>
        <Text style={styles.description}>Richiedi il link via email e aprilo sullo stesso telefono.</Text>
        <Text style={styles.inputLabel}>Email</Text>
        <TextInput style={styles.input} value={email} editable={!busy} onChangeText={setEmail} autoCapitalize="none" autoCorrect={false} keyboardType="email-address"/>
        <Button label="INVIA LINK DI RECUPERO" onPress={()=>void send()} disabled={busy}/>
      </>:<>
        <Text style={styles.inputLabel}>Nuova password (almeno 12 caratteri)</Text>
        <TextInput style={styles.input} value={password} onChangeText={setPassword} editable={!busy} secureTextEntry={!showPassword} autoCapitalize="none" autoCorrect={false} textContentType="newPassword"/>
        <Text style={styles.inputLabel}>Ripeti password</Text>
        <TextInput style={styles.input} value={repeat} onChangeText={setRepeat} editable={!busy} secureTextEntry={!showPassword} autoCapitalize="none" autoCorrect={false} textContentType="newPassword"/>
        <Pressable accessibilityRole="button" accessibilityLabel={showPassword?"Nascondi password":"Mostra password"} onPress={()=>setShowPassword(v=>!v)} style={{paddingVertical:12}}><Text style={styles.link}>{showPassword?"NASCONDI PASSWORD":"MOSTRA PASSWORD"}</Text></Pressable>
        <Text style={styles.cardHint}>{password.length}/12 caratteri minimi{repeat.length>0?(password===repeat?" · Le password coincidono":" · Le password non coincidono"):""}</Text>
        <Button label={busy?"SALVATAGGIO IN CORSO…":"SALVA NUOVA PASSWORD"} onPress={()=>void reset()} disabled={busy}/>
      </>}
      {busy?<ActivityIndicator color={CYAN}/>:null}
      {message?<Text style={styles.notice}>{message}</Text>:null}
      <Button label="TORNA ALL’ACCESSO" secondary onPress={()=>void cancel()} disabled={busy}/>
    </ScrollView>
  </KeyboardAvoidingView>;
}
const SIGNUP_URL='kairoscloud://confirm-email';
function signupUrl(url:string|null){return !!url&&(url===SIGNUP_URL||url.startsWith(SIGNUP_URL+'?')||url.startsWith(SIGNUP_URL+'#'));}
let signupClient:ReturnType<typeof createClient>|undefined;
function getSignupClient(){
  if(!signupClient){
    enablePkceCrypto();
    signupClient=createClient(process.env.EXPO_PUBLIC_SUPABASE_URL!,process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY!,{
      auth:{storage:recoveryStorage,storageKey:'kairos-signup-pkce',persistSession:true,autoRefreshToken:false,detectSessionInUrl:false,flowType:'pkce'}
    });
  }
  return signupClient;
}
function Register({initialEmail,link,onBack}:{initialEmail:string;link:string|null;onBack:(email:string)=>void}){
  const [email,setEmail]=useState(initialEmail);
  const [token,setToken]=useState('');
  const [password,setPassword]=useState('');
  const [repeat,setRepeat]=useState('');
  const [show,setShow]=useState(false);
  const [busy,setBusy]=useState(false);
  const [sent,setSent]=useState(false);
  const [message,setMessage]=useState('');
  const handled=React.useRef<string|null>(null);
  useEffect(()=>{
    if(!link||handled.current===link||!signupUrl(link))return;
    handled.current=link;setBusy(true);setMessage('');
    void(async()=>{
      try{
        const code=new URL(link).searchParams.get('code');
        if(!code){setMessage('Link di conferma non valido o scaduto. Contatta il responsabile.');return;}
        const client=getSignupClient();
        const r=await client.auth.exchangeCodeForSession(code);
        if(r.error||!r.data.session||!r.data.user?.email_confirmed_at){setMessage('Conferma non completata. Prova ad accedere o contatta il responsabile.');return;}
        const address=r.data.user.email||email;
        try{await client.auth.signOut({scope:'local'});}catch{}
        recoveryMemory.delete('kairos-signup-pkce');
        setToken('');setPassword('');setRepeat('');setShow(false);
        Alert.alert('Email confermata','Accedi con la tua password e apri ACCETTA INVITO per inserire il codice personale.',[{text:'OK',onPress:()=>onBack(address)}],{cancelable:false});
      }catch{setMessage('Conferma non completata. Prova ad accedere o contatta il responsabile.');}
      finally{setBusy(false);}
    })();
  },[link]);
  async function register(){
    if(busy)return;
    const address=email.trim().toLowerCase(),code=token.trim().toLowerCase();
    if(!/^\S+@\S+\.\S+$/.test(address)||! /^(?:[0-9]{8}|[0-9a-f]{64})$/.test(code)){setMessage('Inserisci email e codice invito completo.');return;}
    if(password.length<12||password!==repeat){setMessage('Usa almeno 12 caratteri e verifica che le password coincidano.');return;}
    setBusy(true);setMessage('');
    try{
      const proof=await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256,code);
      const client=getSignupClient();
      const r=await client.auth.signUp({email:address,password,options:{emailRedirectTo:SIGNUP_URL,data:{kairos_invite_proof:proof}}});
      if(r.error){setMessage('Registrazione non completata: '+r.error.message);return;}
      if(r.data.session){
        try{await client.auth.signOut({scope:'local'});}catch{}
        recoveryMemory.delete('kairos-signup-pkce');
        setMessage('Configurazione non prevista: la conferma email deve essere obbligatoria. Contatta il responsabile.');return;
      }
      setPassword('');setRepeat('');setShow(false);setToken('');setSent(true);
      setMessage('Controlla la posta e apri il link di conferma su questo telefono. Conserva il codice invito originale: servirà dopo l’accesso.');
    }catch{setMessage('Connessione non riuscita. Controlla la posta prima di riprovare.');}
    finally{setBusy(false);}
  }
  return <KeyboardAvoidingView style={{flex:1}} behavior={Platform.OS==='ios'?'padding':undefined}>
    <ScrollView keyboardShouldPersistTaps="always" contentContainerStyle={styles.center}>
      <Text style={styles.title}>Registrati con invito</Text>
      <Text style={styles.description}>Usa l’email a cui è destinato l’invito. L’accesso ai dati sarà attivato solo dopo la conferma e l’accettazione dell’invito.</Text>
      {!sent?<><Text style={styles.inputLabel}>Email</Text>
      <TextInput style={styles.input} value={email} onChangeText={setEmail} editable={!busy} autoCapitalize="none" autoCorrect={false} keyboardType="email-address"/>
      <Text style={styles.inputLabel}>Codice invito</Text>
      <TextInput style={styles.input} value={token} onChangeText={setToken} editable={!busy} autoCapitalize="none" autoCorrect={false} secureTextEntry/>
      <Text style={styles.inputLabel}>Password (almeno 12 caratteri)</Text>
      <TextInput style={styles.input} value={password} onChangeText={setPassword} editable={!busy} autoCapitalize="none" autoCorrect={false} secureTextEntry={!show} textContentType="newPassword"/>
      <Text style={styles.inputLabel}>Ripeti password</Text>
      <TextInput style={styles.input} value={repeat} onChangeText={setRepeat} editable={!busy} autoCapitalize="none" autoCorrect={false} secureTextEntry={!show} textContentType="newPassword"/>
      <Button label={show?'NASCONDI PASSWORD':'MOSTRA PASSWORD'} secondary onPress={()=>setShow(v=>!v)} disabled={busy}/>
      <Text style={styles.cardHint}>{password.length}/12 caratteri minimi{repeat.length>0?(password===repeat?' · Coincidono':' · Non coincidono'):''}</Text>
      <Button label={busy?'REGISTRAZIONE…':'CREA ACCOUNT'} onPress={()=>void register()} disabled={busy}/></>:null}
      {busy?<ActivityIndicator color={CYAN}/>:null}
      {message?<Text style={styles.notice}>{message}</Text>:null}
      <Button label="TORNA ALL’ACCESSO" secondary onPress={()=>onBack(email)} disabled={busy}/>
    </ScrollView>
  </KeyboardAvoidingView>;
}
function AcceptInvitation({email,onBack,onAccepted}:{email:string;onBack:()=>void;onAccepted:()=>void}){
  const [token,setToken]=useState('');
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  async function accept(){
    if(busy)return;
    const code=token.trim().toLowerCase();
    if(!/^(?:[0-9]{8}|[0-9a-f]{64})$/.test(code)){setMessage('Inserisci il codice numerico di 8 cifre o il vecchio codice completo.');return;}
    setBusy(true);setMessage('');
    try{
      const r=/^[0-9]{8}$/.test(code)?await supabase.rpc('kairos_accept_pin_invitation',{p_pin:code}):await supabase.rpc('kairos_accept_invitation',{p_token:code});
      if(r.error){setMessage(r.error.message);return;}
      if(!r.data?.length){setMessage('Codice non valido, scaduto o troppi tentativi. Verifica l’email e riprova dopo 15 minuti se necessario.');return;}
      setToken('');
      Alert.alert('Invito accettato','Le autorizzazioni sono state aggiornate.',[{text:'OK',onPress:onAccepted}],{cancelable:false});
    }catch{setMessage('Connessione non riuscita. Controlla i tuoi gruppi prima di riprovare.');}
    finally{setBusy(false);}
  }
  return <KeyboardAvoidingView style={{flex:1}} behavior={Platform.OS==='ios'?'padding':undefined}>
    <ScrollView keyboardShouldPersistTaps="always" contentContainerStyle={styles.center}>
      <Text style={styles.title}>Accetta invito</Text>
      <Text style={styles.description}>L’invito deve essere destinato alla tua email verificata: {email}. Non condividere il codice.</Text>
      <Text style={styles.inputLabel}>Codice invito</Text>
      <TextInput style={styles.input} value={token} onChangeText={setToken} editable={!busy} autoCapitalize="none" autoCorrect={false} secureTextEntry maxLength={128} placeholder="Codice di 8 cifre" placeholderTextColor="#819baa"/>
      <Button label={busy?'VERIFICA…':'ACCETTA INVITO'} onPress={()=>void accept()} disabled={busy||!token.trim()}/>
      {message?<Text style={styles.error}>{message}</Text>:null}
      <Button label="TORNA AI GRUPPI" secondary onPress={onBack} disabled={busy}/>
    </ScrollView>
  </KeyboardAvoidingView>;
}
export default function App(){
  const [session,setSession]=useState<Session|null>(null);
  const [ready,setReady]=useState(false);
  const [recovering,setRecovering]=useState(false);
  const [recoveryLink,setRecoveryLink]=useState<string|null>(null);
  const [registering,setRegistering]=useState(false);
  const [signupLink,setSignupLink]=useState<string|null>(null);
  const [oauthLink,setOauthLink]=useState<string|null>(null);
  const handledOAuth=React.useRef<string|null>(null);
  useEffect(()=>{
    function handle(url:string|null){if(oauthUrl(url)){setOauthLink(url);}else if(recoveryUrl(url)){setRegistering(false);setSignupLink(null);setRecoveryLink(url);setRecovering(true);}else if(signupUrl(url)){setRecovering(false);setRecoveryLink(null);setSignupLink(url);setRegistering(true);}}
    const sub=Linking.addEventListener('url',({url})=>handle(url));
    void Linking.getInitialURL().then(handle).catch(()=>{});
    return ()=>sub.remove();
  },[]);
  const [email,setEmail]=useState('');
  const [password,setPassword]=useState('');
  const [showLoginPassword,setShowLoginPassword]=useState(false);
  const [busy,setBusy]=useState(false);
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState('');
  const [groups,setGroups]=useState<Group[]>([]);
  const [personalAthletes,setPersonalAthletes]=useState<PersonalAthlete[]>([]);
  const [personalAthlete,setPersonalAthlete]=useState<PersonalAthlete|null>(null);
  const [personalResults,setPersonalResults]=useState<PersonalResult[]>([]);
  const [personalSessions,setPersonalSessions]=useState<Training[]>([]);
  const [personalLoading,setPersonalLoading]=useState(false);
  const [personalError,setPersonalError]=useState('');
  const [personalReady,setPersonalReady]=useState(false);
  const [trainings,setTrainings]=useState<Training[]>([]);
  const [results,setResults]=useState<Result[]>([]);
  const [group,setGroup]=useState<Group|null>(null);
  const [training,setTraining]=useState<Training|null>(null);
  const [refresher,setRefresher]=useState(0);
  const [adminOpen,setAdminOpen]=useState(false);
  const [manageGroup,setManageGroup]=useState<Group|null>(null);
  const [staffGroups,setStaffGroups]=useState<string[]>([]);
  const [tab,setTab]=useState<Tab>('home');
  useEffect(()=>{setTab('home');},[session?.user.id]);
  const [invitationOpen,setInvitationOpen]=useState(false);
  const [adminAllowed,setAdminAllowed]=useState(false);

  useEffect(()=>{
    let mounted=true;
    supabase.auth.getSession().then(({data})=>{if(mounted){setSession(data.session);setReady(true);}}).catch(()=>{if(mounted)setReady(true);});
    const {data:{subscription}}=supabase.auth.onAuthStateChange((_event,s)=>{if(mounted){setSession(s);setError('');setGroup(null);setTraining(null);setGroups([]);setTrainings([]);setResults([]);setAdminOpen(false);setManageGroup(null);setStaffGroups([]);if(!s)setInvitationOpen(false);}});
    return ()=>{mounted=false;subscription.unsubscribe();};
  },[]);

  useEffect(()=>{
    let current=true;
    setPersonalAthlete(null);setPersonalAthletes([]);setPersonalResults([]);setPersonalSessions([]);setPersonalError('');setPersonalReady(false);
    if(!session){setPersonalLoading(false);return ()=>{current=false;};}
    const userId=session.user.id;
    setPersonalLoading(true);
    void(async()=>{
      try{
        const access=await supabase.from('kairos_athlete_access').select('organization_id,athlete_id,relation').eq('user_id',userId).in('relation',['athlete','guardian']);
        if(access.error)throw access.error;
        const links=access.data||[];
        const ids=[...new Set(links.map(a=>a.athlete_id))];
        if(!ids.length){if(current)setPersonalReady(true);return;}
        const a=await supabase.from('kairos_athletes').select('id,organization_id,display_name,category,active').in('id',ids).order('display_name');
        if(a.error)throw a.error;
        if(current){setPersonalAthletes((a.data||[]).filter(x=>links.some(l=>l.athlete_id===x.id&&l.organization_id===x.organization_id)));setPersonalReady(true);}
      }catch(e){if(current)setPersonalError('Impossibile caricare le schede personali. Riprova aggiornando la pagina.');}
      finally{if(current)setPersonalLoading(false);}
    })();
    return ()=>{current=false;};
  },[session?.user.id,refresher,adminOpen]);
  useEffect(()=>{
    let current=true;
    setPersonalResults([]);setPersonalSessions([]);setPersonalError('');
    if(!personalAthlete)return ()=>{current=false;};
    const athlete=personalAthlete;
    setPersonalLoading(true);
    void(async()=>{
      try{
        const r=await supabase.from('kairos_results').select('id,session_id,organization_id,athlete_id,bib,athlete_name,category,run_number,elapsed_us,status,timing_verified').eq('organization_id',athlete.organization_id).eq('athlete_id',athlete.id).order('run_number');
        if(r.error)throw r.error;
        const rows=(r.data||[]) as PersonalResult[];
        const ids=[...new Set(rows.map(x=>x.session_id))];
        if(!ids.length)return;
        const t=await supabase.from('kairos_sessions').select('id,group_id,title,started_on,discipline').eq('organization_id',athlete.organization_id).not('published_at','is',null).in('id',ids).order('started_on',{ascending:false});
        if(t.error)throw t.error;
        if(current){setPersonalSessions(t.data||[]);setPersonalResults(rows.filter(x=>t.data?.some(y=>y.id===x.session_id)));}
      }catch(e){if(current)setPersonalError('Impossibile caricare i risultati personali. Torna alle schede e riprova.');}
      finally{if(current)setPersonalLoading(false);}
    })();
    return ()=>{current=false;};
  },[personalAthlete,session?.user.id]);
  const loadGroups=useCallback(async()=>{
    if(!session)return;
    setLoading(true);setError('');
    const r=await supabase.from('kairos_groups').select('id,name,organization_id,archived_at').order('name',{ascending:true});
    setLoading(false);
    if(r.error)setError('Impossibile caricare i gruppi autorizzati: '+r.error.message);
    else {const items=r.data||[];setGroups(items);const checks=await Promise.all(items.map(async g=>({id:g.id,allowed:(await supabase.rpc('kairos_is_group_staff',{p_group:g.id})).data===true})));setStaffGroups(checks.filter(x=>x.allowed).map(x=>x.id));}
  },[session?.user.id,refresher]);
  const loadTrainings=useCallback(async(selected:Group)=>{
    setLoading(true);setError('');
    const r=await supabase.from('kairos_sessions').select('id,group_id,title,started_on,discipline').eq('group_id',selected.id).order('started_on',{ascending:false});
    setLoading(false);
    if(r.error)setError('Impossibile caricare gli allenamenti: '+r.error.message);
    else setTrainings(r.data||[]);
  },[]);
  const loadResults=useCallback(async(selected:Training)=>{
    setLoading(true);setError('');
    const r=await supabase.from('kairos_results')
      .select('id,bib,athlete_name,category,run_number,elapsed_us,status,timing_verified')
      .eq('session_id',selected.id)
      .order('run_number',{ascending:true})
      .order('elapsed_us',{ascending:true,nullsFirst:false});
    setLoading(false);
    if(r.error)setError('Impossibile caricare la classifica: '+r.error.message);
    else setResults(r.data||[]);
  },[]);
  useEffect(()=>{if(session && !group && !adminOpen)void loadGroups();},[session?.user.id,group,loadGroups,adminOpen]);
  useEffect(()=>{
    let active=true;
    setAdminAllowed(false);
    if(!session)return ()=>{active=false;};
    supabase.from('kairos_org_members').select('organization_id').eq('user_id',session.user.id).in('role',['owner','admin']).limit(1)
      .then(({data,error})=>{if(active)setAdminAllowed(!error && (data?.length||0)>0);});
    return ()=>{active=false;};
  },[session?.user.id]);

  useEffect(()=>{
    if(!ready||!configured||!oauthLink||handledOAuth.current===oauthLink)return;
    handledOAuth.current=oauthLink;
    if(session){setOauthLink(null);return;}
    setBusy(true);setError('');
    void(async()=>{
      try{
        const code=new URL(oauthLink).searchParams.get('code');
        if(!code){setError('Accesso Google non completato. Usa l’account invitato dal responsabile e riprova.');return;}
        const r=await supabase.auth.exchangeCodeForSession(code);
        if(r.error||!r.data.session){setError('Accesso Google non riuscito. Riprova dal pulsante Google.');return;}
        setPassword('');setShowLoginPassword(false);setRecovering(false);setRegistering(false);
      }catch{setError('Accesso Google non riuscito. Riprova.');}
      finally{setBusy(false);setOauthLink(null);}
    })();
  },[ready,oauthLink,session?.user.id]);

  async function loginGoogle(){
    if(!configured||busy)return;
    setBusy(true);setError('');
    try{
      enablePkceCrypto();
      const r=await supabase.auth.signInWithOAuth({provider:'google',options:{redirectTo:OAUTH_URL,skipBrowserRedirect:true,queryParams:{prompt:'select_account'}}});
      if(r.error||!r.data.url){setError('Accesso Google non disponibile. Riprova.');return;}
      const target=new URL(r.data.url);
      const expected=new URL(process.env.EXPO_PUBLIC_SUPABASE_URL!);
      if(target.origin!==expected.origin||target.protocol!=='https:')throw Error('Unexpected OAuth URL');
      await Linking.openURL(r.data.url);
    }catch{setError('Impossibile aprire Google. Riprova.');}
    finally{setBusy(false);}
  }
  async function login(){
    if(!configured){setError('Manca la configurazione Supabase. Il proprietario deve collegare il proprio progetto prima di distribuire l’app.');return;}
    if(!email.trim() || !password){setError('Inserisci email e password.');return;}
    setBusy(true);setError('');
    const r=await supabase.auth.signInWithPassword({email:email.trim(),password});
    setBusy(false);
    if(r.error)setError('Accesso non riuscito: '+r.error.message);
    else {setPassword('');setShowLoginPassword(false);}
  }
  async function signOut(){
    setBusy(true); const r=await supabase.auth.signOut();setBusy(false);
    if(r.error)setError('Impossibile uscire: '+r.error.message);
  }
  function changeTab(next:Tab){setTab(next);setGroup(null);setTraining(null);setPersonalAthlete(null);setError('');}
  function selectGroup(selected:Group){setPersonalAthlete(null);setGroup(selected);setTraining(null);setTrainings([]);setResults([]);void loadTrainings(selected);}
  function selectTraining(selected:Training){setTraining(selected);setResults([]);void loadResults(selected);}
  function refresh(){setRefresher(v=>v+1);if(training)void loadResults(training);else if(group)void loadTrainings(group);else void loadGroups();}
  const notConfigured=!configured;
  if(!ready)return <SafeAreaView style={styles.root}><ActivityIndicator color={CYAN} size="large"/></SafeAreaView>;
  return <SafeAreaView style={styles.root}>
    <StatusBar barStyle="light-content" backgroundColor={BG}/>
    <View style={styles.header}>
      <Text style={styles.brand}>KAIROS <Text style={{color:CYAN}}>CLOUD</Text></Text>
      <Text style={styles.subBrand}>RISULTATI E CLASSIFICHE · ACCESSO PRIVATO</Text>
    </View>
    {!session&&registering&&configured?<Register initialEmail={email} link={signupLink} onBack={address=>{setRegistering(false);setSignupLink(null);setEmail(address);setError('');}}/>:!session&&recovering&&configured?<Recovery initialEmail={email} link={recoveryLink} onBack={()=>{setRecovering(false);setRecoveryLink(null);setError('');}}/>:!session?<KeyboardAvoidingView style={{flex:1}} behavior={Platform.OS==='ios'?'padding':undefined}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.center}>
        <Text style={styles.title}>Accedi al tuo gruppo</Text>
        <Text style={styles.description}>Solo gli utenti invitati dal responsabile possono consultare allenamenti, tempi e classifiche.</Text>
        {configured?<Button label="CONTINUA CON GOOGLE" onPress={()=>void loginGoogle()} disabled={busy}/>:null}
        {configured?<Text style={[styles.cardHint,{textAlign:"center",marginVertical:12}]}>oppure accedi con email e password</Text>:null}
        <Text style={styles.inputLabel}>Email</Text>
        <TextInput style={styles.input} value={email} onChangeText={setEmail} autoCapitalize="none" autoCorrect={false} keyboardType="email-address" textContentType="username" placeholder="nome@esempio.it" placeholderTextColor="#819baa"/>
        <Text style={styles.inputLabel}>Password</Text>
        <TextInput style={styles.input} value={password} onChangeText={setPassword} secureTextEntry={!showLoginPassword} autoCapitalize="none" autoCorrect={false} textContentType="password" placeholder="Password personale" placeholderTextColor="#819baa"/>
        <Pressable accessibilityRole="button" accessibilityLabel={showLoginPassword?"Nascondi password":"Mostra password"} onPress={()=>setShowLoginPassword(v=>!v)} style={{paddingVertical:12}}><Text style={styles.link}>{showLoginPassword?"NASCONDI PASSWORD":"MOSTRA PASSWORD"}</Text></Pressable>
        <Button label={busy?'ACCESSO…':'ENTRA IN KAIROS CLOUD'} onPress={()=>void login()} disabled={busy||notConfigured}/>
        {configured?<Button label="PASSWORD DIMENTICATA?" secondary onPress={()=>{setRecovering(true);setPassword('');setError('');}} disabled={busy}/>:null}
        {configured?<Button label="REGISTRATI CON INVITO" secondary onPress={()=>{setRegistering(true);setPassword('');setError('');}} disabled={busy}/>:null}
        {notConfigured?<Text style={styles.notice}>Versione di sviluppo: il progetto Supabase non è ancora collegato. Nessun dato reale è accessibile.</Text>:null}
        {error?<Text style={styles.error}>{error}</Text>:null}
        <Text style={styles.footer}>Non è prevista l’iscrizione libera: il responsabile autorizza personalmente ogni account.</Text>
      </ScrollView>
    </KeyboardAvoidingView>:invitationOpen?<AcceptInvitation key={session.user.id} email={session.user.email||''} onBack={()=>setInvitationOpen(false)} onAccepted={()=>{setInvitationOpen(false);setTab('home');setGroup(null);setTraining(null);setRefresher(n=>n+1);}}/>:manageGroup?<GroupManagement groupId={manageGroup.id} onBack={()=>{setManageGroup(null);void loadGroups();}} onDeleted={()=>{setManageGroup(null);setGroup(null);setTraining(null);setRefresher(n=>n+1);void loadGroups();}}/>:adminOpen?<AdminGroups userId={session.user.id} onBack={()=>{setAdminOpen(false);setRefresher(n=>n+1);}} onChanged={()=>setRefresher(n=>n+1)}/>:<View style={{flex:1}}>
      <View style={styles.account}>
        <Text style={{color:MUTED,flex:1,fontSize:12}} numberOfLines={1}>{session.user.email}</Text>
        <Pressable onPress={()=>void signOut()} disabled={busy}><Text style={{color:CYAN,fontWeight:'700'}}>Esci</Text></Pressable>
      </View>
      {tab==='profile'?<ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.title}>Profilo</Text>
        <Text style={styles.description}>{session.user.email}</Text>
        <View style={styles.card}><Text style={styles.cardTitle}>Accesso KAIROS CLOUD</Text><Text style={styles.cardHint}>Schede personali: {personalAthletes.length} · Gruppi autorizzati: {groups.length}</Text></View>
        <Button label="ACCETTA INVITO" secondary onPress={()=>setInvitationOpen(true)}/>
        {adminAllowed?<Button label="GESTISCI GRUPPI E UTENTI" onPress={()=>setAdminOpen(true)}/>:null}
        <Button label="AGGIORNA AUTORIZZAZIONI" secondary onPress={()=>setRefresher(n=>n+1)}/>
        <Button label="ESCI" secondary onPress={()=>void signOut()} disabled={busy}/>
      </ScrollView>:tab!=='home'?<Analysis key={session.user.id+':'+tab} userId={session.user.id} groups={groups} mode={tab}/>:<>
      {group?<View style={styles.breadcrumb}><Pressable onPress={()=>{setGroup(null);setTraining(null);setTrainings([]);setResults([]);setError('');}}><Text style={styles.link}>‹ GRUPPI</Text></Pressable>{training?<Pressable onPress={()=>{setTraining(null);setResults([]);setError('');}}><Text style={styles.link}>‹ ALLENAMENTI</Text></Pressable>:null}</View>:null}
      <ScrollView contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={loading||personalLoading} onRefresh={refresh} tintColor={CYAN}/>}>
        {!group&&personalAthlete?<><Pressable onPress={()=>setPersonalAthlete(null)}><Text style={styles.link}>‹ TORNA ALLE SCHEDE</Text></Pressable>
          <Text style={[styles.title,{marginTop:18}]}>{personalAthlete.display_name}</Text>
          <Text style={styles.description}>{personalAthlete.category||'Scheda atleta'} · Risultati personali pubblicati</Text>
          {personalSessions.map(t=><View key={t.id} style={styles.card}>
            <Text style={styles.cardTitle}>{t.title}</Text><Text style={styles.cardHint}>{t.started_on}{t.discipline?' · '+t.discipline:''}</Text>
            {personalResults.filter(r=>r.session_id===t.id).map(r=><View key={r.id} style={styles.resultRow}>
              <View style={{flex:1}}><Text style={styles.resultName}>Manche {r.run_number}</Text></View>
              <View style={{alignItems:'flex-end'}}><Text style={styles.resultTime}>{r.status==='FINISHED'?prettyTime(r.elapsed_us):r.status}</Text><Text style={styles.verification}>{r.timing_verified?'Verificato':'Da verificare'}</Text></View>
            </View>)}
          </View>)}
          {!personalSessions.length&&!personalLoading&&!personalError?<Text style={styles.notice}>Accesso attivo. Non ci sono ancora risultati personali pubblicati.</Text>:null}
        </>:!group?<><Text style={styles.title}>Il tuo KAIROS</Text><Text style={styles.description}>Allenamenti, risultati e analisi delle prestazioni.</Text>
          <View style={{flexDirection:'row',gap:10,marginBottom:12}}>
            <View style={[styles.card,{flex:1}]}><Text style={styles.cardHint}>Schede atleta</Text><Text style={[styles.title,{color:CYAN,marginBottom:0}]}>{personalAthletes.length}</Text></View>
            <View style={[styles.card,{flex:1}]}><Text style={styles.cardHint}>Gruppi autorizzati</Text><Text style={[styles.title,{color:CYAN,marginBottom:0}]}>{groups.length}</Text></View>
          </View>
          <Button label="RICERCA RISULTATI" onPress={()=>changeTab('search')}/>
          <Button label="CONFRONTA PRESTAZIONI" secondary onPress={()=>changeTab('compare')}/>
          {adminAllowed?<Button label="GESTISCI GRUPPI E UTENTI" secondary onPress={()=>setAdminOpen(true)}/>:null}
          {personalAthletes.length>0?<><Text style={styles.title}>Le tue schede atleta</Text><Text style={styles.description}>Consulta soltanto i risultati personali autorizzati.</Text>
          {personalAthletes.map(a=><Pressable key={a.organization_id+':'+a.id} style={styles.card} onPress={()=>setPersonalAthlete(a)}><Text style={styles.cardTitle}>{a.display_name}</Text><Text style={styles.cardHint}>{a.category||'Atleta'} · {a.active?'Accesso attivo':'Atleta non attivo'}</Text><Text style={styles.cardHint}>Apri risultati personali ›</Text></Pressable>)}
        </>:null}
          {groups.length>0||(!personalAthletes.length&&personalReady)?<><Text style={styles.title}>I tuoi gruppi</Text><Text style={styles.description}>Visualizzi esclusivamente i gruppi per i quali hai un'autorizzazione attiva.</Text></>:null}
          {groups.map(g=><Pressable key={g.id} style={styles.card} onPress={()=>selectGroup(g)}><Text style={styles.cardTitle}>👥 {g.name}{g.archived_at?' · ARCHIVIATO':''}</Text><Text style={styles.cardHint}>Apri allenamenti e classifiche  ›</Text></Pressable>)}
          {!groups.length&&!loading&&personalReady&&!personalAthletes.length?<Text style={styles.notice}>Nessuna scheda o gruppo autorizzato. Apri Profilo per accettare un invito.</Text>:null}
        </>:!training?<><Text style={styles.title}>{group.name}</Text><Text style={styles.description}>{group.archived_at?'Gruppo archiviato · storico conservato.':'Allenamenti del gruppo selezionato.'}</Text>{staffGroups.includes(group.id)?<Button label="MODIFICA / ARCHIVIA / ELIMINA GRUPPO" onPress={()=>setManageGroup(group)}/>:null}
          {trainings.map(t=><Pressable key={t.id} style={styles.card} onPress={()=>selectTraining(t)}><Text style={styles.cardTitle}>{t.title}</Text><Text style={styles.cardHint}>{t.started_on}{t.discipline?' · '+t.discipline:''}</Text><Text style={styles.cardHint}>Consulta risultati ›</Text></Pressable>)}
          {!trainings.length&&!loading?<Text style={styles.notice}>Nessun allenamento ancora pubblicato.</Text>:null}
        </>:<><Text style={styles.title}>{training.title}</Text><Text style={styles.description}>{training.started_on} · {group.name}</Text>
          <Text style={styles.heading}>Classifica</Text>
          {results.map(r=><View key={r.id} style={styles.resultRow}>
            <View style={{flex:1}}><Text style={styles.resultName}>#{r.bib}  {r.athlete_name}</Text><Text style={styles.cardHint}>{r.category}{r.category?' · ':''}Manche {r.run_number}</Text></View>
            <View style={{alignItems:'flex-end'}}><Text style={styles.resultTime}>{r.status==='FINISHED'?prettyTime(r.elapsed_us):r.status}</Text><Text style={styles.verification}>{r.timing_verified?'Verificato':'Da verificare'}</Text></View>
          </View>)}
          {!results.length&&!loading?<Text style={styles.notice}>Nessun risultato disponibile.</Text>:null}
          <Text style={styles.footer}>I risultati non verificati non costituiscono tempi ufficiali.</Text>
        </>}
        {loading||personalLoading?<ActivityIndicator color={CYAN} style={{marginVertical:16}}/>:null}
        {personalError?<Text style={styles.error}>{personalError}</Text>:null}
        {error?<Text style={styles.error}>{error}</Text>:null}
      </ScrollView>
      </>}
      <View style={styles.tabBar}>{tabs.map(t=><Pressable accessibilityRole="tab" accessibilityState={{selected:tab===t.id}} key={t.id} onPress={()=>changeTab(t.id)} style={[styles.tabItem,tab===t.id&&{borderTopColor:CYAN}]}><Text style={[styles.tabIcon,{color:tab===t.id?CYAN:MUTED}]}>{t.icon}</Text><Text numberOfLines={1} maxFontSizeMultiplier={1.1} style={[styles.tabLabel,{color:tab===t.id?CYAN:MUTED}]}>{t.label}</Text></Pressable>)}</View>
    </View>}
  </SafeAreaView>;
}
const styles=StyleSheet.create({
 root:{flex:1,backgroundColor:BG},
 tabBar:{flexDirection:'row',backgroundColor:PANEL,borderTopWidth:1,borderColor:BORDER,paddingBottom:8},
 tabItem:{flex:1,alignItems:'center',justifyContent:'center',borderTopWidth:2,borderTopColor:'transparent',paddingVertical:9,minWidth:0},
 tabIcon:{fontSize:22,fontWeight:'700'},
 tabLabel:{fontSize:10,fontWeight:'700',marginTop:4},
 header:{paddingHorizontal:22,paddingTop:22,paddingBottom:16,borderBottomWidth:1,borderColor:BORDER},
 brand:{color:WHITE,fontSize:28,fontWeight:'900',letterSpacing:2},
 subBrand:{color:MUTED,fontSize:10,letterSpacing:1.5,marginTop:5},
 center:{padding:24,flexGrow:1,justifyContent:'center'},
 title:{fontSize:25,fontWeight:'800',color:WHITE,marginBottom:9},
 description:{color:MUTED,fontSize:14,lineHeight:21,marginBottom:22},
 inputLabel:{color:WHITE,marginBottom:8,fontSize:14,fontWeight:'700'},
 input:{backgroundColor:PANEL,borderWidth:1,borderColor:BORDER,borderRadius:10,color:WHITE,height:50,paddingHorizontal:13,marginBottom:18,fontSize:16},
 btn:{padding:16,backgroundColor:'#126399',borderRadius:11,alignItems:'center',marginVertical:8},
 btnText:{color:WHITE,fontWeight:'900',fontSize:14,letterSpacing:0.8},
 secondary:{backgroundColor:'transparent',borderColor:CYAN,borderWidth:1},
 disabled:{opacity:0.55},
 account:{padding:14,paddingHorizontal:22,flexDirection:'row',alignItems:'center',borderBottomWidth:1,borderColor:BORDER},
 content:{padding:20,paddingBottom:50},
 breadcrumb:{flexDirection:'row',paddingHorizontal:20,paddingTop:15,gap:20},
 link:{color:CYAN,fontSize:12,fontWeight:'800'},
 card:{backgroundColor:PANEL,borderWidth:1,borderColor:BORDER,borderRadius:12,padding:17,marginBottom:12},
 cardTitle:{color:WHITE,fontSize:17,fontWeight:'800',marginBottom:6},
 cardHint:{color:MUTED,fontSize:12,marginTop:4},
 heading:{fontSize:19,color:WHITE,fontWeight:'800',marginBottom:12},
 resultRow:{flexDirection:'row',alignItems:'center',backgroundColor:PANEL,borderColor:BORDER,borderWidth:1,padding:13,borderRadius:10,marginBottom:8},
 resultName:{color:WHITE,fontSize:14,fontWeight:'700'},
 resultTime:{color:GREEN,fontSize:19,fontWeight:'800',fontVariant:['tabular-nums']},
 verification:{color:MUTED,fontSize:10,marginTop:4},
 notice:{color:'#f9d67b',padding:16,backgroundColor:PANEL,borderRadius:9,lineHeight:21,marginVertical:12},
 error:{color:'#ff9999',padding:12,marginTop:10},
 footer:{color:MUTED,fontSize:12,lineHeight:19,marginTop:23}
});
