// Regression test for visit saves with dynamic GDMT hints. No real database or patients.
// Run: node tests/visit-save.cjs
const fs=require('node:fs'), vm=require('node:vm'), assert=require('node:assert/strict');
const html=fs.readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8');
const section=(a,b)=>{const start=html.indexOf(a),end=html.indexOf(b,start+1);assert(start>=0&&end>start,a);return html.slice(start,end)};
const controls=[
 {id:'V_Max_GDMT',tagName:'SELECT',value:'Yes'},
 {id:'V_Echo_EF',tagName:'INPUT',type:'text',value:'45'},
 {id:'V_Weight',tagName:'INPUT',type:'text',value:'80'},
 {id:'V_Lab_Others',tagName:'TEXTAREA',value:''},
 {id:'V_Fatigue',tagName:'INPUT',type:'hidden',value:'Dyspnea'},
 {id:'V_ECG_Image_FilePick',tagName:'INPUT',type:'file',value:'ignored'},
 {id:'V_Max_GDMT_cfAuto',tagName:'DIV'},
 {id:'V_FutureHint',tagName:'SPAN'},
 {id:'V_Max_GDMT_cfFake',tagName:'INPUT',type:'button',value:'display button'},
];
const fields=Object.fromEntries(controls.map(x=>[x.id,x]));
for(const [id,value] of Object.entries({Visit_Date:'2026-12-20',Visit_Type:'Routine',Next_Appt:'2027-01-04',Next_Appt_Clinic:'HF',Next_Appt_Notes:'follow up',submitBtn:'',visitSaveBtn:'',visitCancelBtn:''}))fields[id]={id,value,style:{}};
const written=[],popups=[];let seq=0,rejectCommit=false;
function check(value,key=''){
 if(value===undefined)throw new Error('Unsupported field value: undefined (found in field '+key+')');
 if(value&&typeof value==='object')Object.entries(value).forEach(([k,v])=>check(v,k));
}
function collection(key){return {doc:id=>ref(key+'/'+(id||'new'+(++seq))),add:async data=>{check(data);return {id:'audit'}}};}
function ref(key){return {id:key.split('/').pop(),collection:n=>collection(key+'/'+n),update:async data=>{check(data);written.push({key,data:{...data},op:'update'});}};}
const db={collection,batch(){const ops=[];return {set(r,data){check(data);ops.push({key:r.id,data:{...data},op:'set'});},update(r,data){check(data);ops.push({key:r.id,data:{...data},op:'update'});},async commit(){if(rejectCommit)throw Error('offline fixture');written.push(...ops);}};}};
const document={
 getElementById:id=>fields[id]||null,
 querySelectorAll(selector){
  // Reflect the selector's tag restriction, just like a browser.
  assert(selector.includes('[id^="V_"]'),selector);
  return selector==='[id^="V_"]'?controls:controls.filter(e=>['INPUT','SELECT','TEXTAREA'].includes(e.tagName));
 }
};
const ctx={document,db,console,currentPatientId:'synthetic',editingDocId:'synthetic',editingVisitId:'existing',
 PC:{synthetic:{Height:'175'}},visits:[{id:'existing',visitDate:'2026-12-20',V_Next_Appt_Set:'2027-01-01'}],
 _currentAuditUser:()=> 'synthetic',_currentDoctorSelection:()=> 'Example',writeAuditEntry:async()=>{},
 _normalizeDisplayDate:s=>s||'',showPopup:(type,title,msg)=>popups.push({type,title,msg}),
 clearVisitForm(){},loadVisits(){},loadMainAlerts(){},_savePatientCore:async()=>{},val:id=>fields[id]?.value||'',CF:{todayIso:()=> '2026-12-20'}};
vm.createContext(ctx);
vm.runInContext(section('var _visitSaveInFlight=false;','function _savePatientCore('),ctx);
vm.runInContext(section('function _updateExistingVisitAndAppointment(','function editVisit('),ctx);
// The visit assistant uses the same form harvester.
vm.runInContext(section('function formVisit() {','function currentPatient() {'),ctx);
const snap=()=>({written:written.splice(0),popups:popups.splice(0)});
(async()=>{
 await ctx.saveVisit();const existing=snap();
 await ctx.savePatient();const inline=snap();
 fields.Next_Appt.value='';await ctx.saveVisit();const direct=snap();
 ctx.editingVisitId=null;fields.Next_Appt.value='2027-01-05';
 await ctx.saveVisit();const newVisit=snap();
 ctx.editingVisitId=null;await ctx.savePatient();const newInline=snap();
 ctx.editingVisitId='existing';rejectCommit=true;await ctx.saveVisit();const rejected=snap();
 const retained=fields.V_Echo_EF.value,unlocked=!ctx._visitSaveInFlight;
 rejectCommit=false;await ctx.saveVisit();const retry=snap();
 for(const [kind,r] of Object.entries({existing,inline,direct,newVisit,newInline,retry})){
  assert(r.written.length>0,kind+': '+JSON.stringify(r.popups));
  assert(!r.popups.some(x=>x.type==='error'),kind+': '+JSON.stringify(r.popups));
  const v=r.written.find(x=>x.data.visitDate);assert(v,kind);
  assert.equal(v.data.V_Max_GDMT,'Yes');assert.equal(v.data.V_Echo_EF,'45');assert.equal(v.data.V_Lab_Others,'');assert.equal(v.data.V_Fatigue,'Dyspnea');
  for(const id of ['V_Max_GDMT_cfAuto','V_FutureHint','V_ECG_Image_FilePick','V_Max_GDMT_cfFake'])assert(!(id in v.data),kind+' accidentally saved '+id);
  if(kind!=='direct')assert(r.written.some(x=>x.data.Next_Appt),kind+' appointment not saved');
 }
 assert.equal(rejected.written.length,0);assert(rejected.popups.some(x=>x.title==='Visit not saved'&&x.msg.includes('offline fixture')));
 assert.equal(retained,'45');assert(unlocked);
 const assistant=ctx.formVisit();check(assistant);assert.equal(assistant.V_Max_GDMT,'Yes');assert(!('V_Max_GDMT_cfAuto' in assistant));
 console.log('PASS: existing/new, both buttons, direct/batch, data preserved, failed save/retry, assistant filtering.');
})().catch(e=>{console.error(e);process.exitCode=1});
