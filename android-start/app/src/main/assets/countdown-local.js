'use strict';
function makeCountdown(){
 const FRESH=900,GRACE=2500,VIA_WINDOW=900;let c=null;
 function reset(){c=null;}
 function disconnect(){if(c){c.online=false;c.goPending=false;}}
 function sample(key,r,duration,now,age=0){
  if(!Number.isInteger(r)||r<0||r>300||!Number.isFinite(age)||age<0||age>1500){disconnect();return;}
  const at=now-age;
  if(!c||c.key!==key){c={key,r,end:now+r*1000,verified:at,online:true,aligned:false,last:r,marks:new Set(),goPending:false,initialRecall:r===10&&duration===10&&age<=FRESH};return;}
  const old=c.r,elapsed=now-c.verified,expired=elapsed>GRACE;
  if(r>0){
   if(expired||old===0||Math.abs(r-Math.max(0,Math.ceil((c.end-now)/1000)))>1){c.end=now+r*1000;c.last=r;c.aligned=false;c.initialRecall=false;}
   else if(!c.aligned&&r<old){c.end=now+r*1000;c.aligned=true;}
  }else if(old>0){c.goPending=elapsed<=GRACE&&age<=FRESH&&Math.abs(now-c.end)<=VIA_WINDOW&&c.last<=1&&!c.marks.has(0);}
  c.r=r;c.verified=at;c.online=true;
 }
 function view(now){
  if(!c)return null;
  const age=now-c.verified,fresh=c.online&&age<=FRESH,expired=age>GRACE;
  if(expired){c.goPending=false;c.initialRecall=false;return {expired:true,fresh:false,r:0,go:false,tone:null};}
  let tone=null,r=Math.max(0,Math.ceil((c.end-now)/1000));
  if(c.r===0){r=0;if(c.goPending&&fresh&&Math.abs(now-c.end)<=VIA_WINDOW&&!c.marks.has(0)){tone='go';c.marks.add(0);}c.goPending=false;c.initialRecall=false;c.last=0;return {expired:false,fresh,r,go:fresh,tone};}
  if(c.initialRecall&&r===10&&fresh&&!c.marks.has(10)){tone='recall';c.marks.add(10);}c.initialRecall=false;
  if(r<c.last){if(r>0&&(r===10||r<=4)&&!c.marks.has(r)){c.marks.add(r);if(c.last===r+1)tone=r===10?'recall':'short';}c.last=r;}
  return {expired:false,fresh,r,go:false,tone};
 }
 return {reset,disconnect,sample,view,active:()=>c!==null};
}
