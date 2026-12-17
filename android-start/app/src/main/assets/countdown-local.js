'use strict';
function makeCountdown(){
 const FRESH=900,GRACE=2500,MAX_LATE=200;let c=null;
 function reset(){c=null;}
 function disconnect(){if(c)c.online=false;}
 // A valid authorization starts one local sequence. Subsequent samples
 // refresh consent only, never modify the deadline or advance the clock.
 function authorize(key,duration,now,age=0){
  if(!Number.isFinite(age)||age<0||age>1500){disconnect();return false;}
  if(!c||c.key!==key){
   if(!Number.isInteger(duration)||duration<6||duration>300||age>FRESH)return false;
   c={key,duration,end:now+duration*1000,verified:now-age,online:true,last:duration+1,finished:false,blocked:false,marks:new Set()};
   return true;
  }
  if(now-c.verified>GRACE)c.blocked=true;
  c.verified=now-age;c.online=true;return true;
 }
 function view(now){
  if(!c)return null;
  const age=now-c.verified,fresh=c.online&&age<=FRESH;
  if(age>GRACE)c.blocked=true;
  if(c.blocked)return {blocked:true,fresh,r:0,go:false,tone:null};
  const r=Math.max(0,Math.ceil((c.end-now)/1000));
  let tone=null;
  if(r===0){
   if(!c.finished){
    if(!fresh||now-c.end>MAX_LATE){c.blocked=true;return {blocked:true,fresh,r:0,go:false,tone:null};}
    c.finished=true;c.marks.add(0);tone='go';
   }
   return {blocked:false,fresh,r:0,go:fresh,tone};
  }
  if(r<c.last){
   if((r===10||r<=5)&&!c.marks.has(r)){
    c.marks.add(r);
    const due=c.end-r*1000;
    if(c.last===r+1&&now-due<=MAX_LATE)tone=r===10?'recall':'short';
   }
   c.last=r;
  }
  return {blocked:false,fresh,r,go:false,tone};
 }
 return {reset,disconnect,authorize,view,active:()=>c!==null};
}
