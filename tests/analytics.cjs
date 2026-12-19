// Run from the checkout: node tests/analytics.cjs
// No Firestore connection. Uses synthetic input, DOM and chart doubles.
// Use only with reviewed registry source. Node vm is not a security boundary.
const fs=require('node:fs'), vm=require('node:vm');
const s=fs.readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8');
const section=(a,b)=>{const i=s.indexOf(a),j=s.indexOf(b,i+1);if(i<0||j<0)throw Error(a+' missing');return s.slice(i,j)};
const dom={},charts={};
const el=id=>dom[id]??(dom[id]={style:{},innerHTML:'',textContent:'',value:'',closest(){return null},getContext(){return {id,clearRect(){}}},classList:{add(){},remove(){}}});
const ctx={console,document:{querySelector:()=>ctx.activeTab,getElementById:el,querySelectorAll(){return []}},Chart:class{constructor(c,o){Object.assign(this,o);charts[c.id]=this}destroy(){}},analyticsCharts:{},allPatientsData:[]};
ctx.window=ctx;vm.createContext(ctx);
for(const block of [section('var VISIT_MED_GROUPS =','var PILL_COMORBIDITIES ='),section('function _buildLatestSnapshot(','function _buildMedsRowsForCard('),section('function switchAnalyticsTab(','function exportClinicDayPDF('),...['cf-engine','cf-analytics','cf-exports'].map(id=>section('<script id="'+id+'">','</script>').split('\n').slice(1).join('\n'))]){
 vm.runInContext(block.replace('return { install: install, loadAll: loadAll','return { visitGDMT, toNum, install: install, loadAll: loadAll'),ctx);
}
const {CF,CFX}=ctx;
const tick=()=>new Promise(r=>setImmediate(r));
const txt=x=>x.replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim();
const t=id=>txt(el(id).innerHTML||el(id).textContent);
const rows=id=>el(id).innerHTML.split('</tr>').map(txt).filter(Boolean);
const load=async(people,v={},fault=false)=>{
 ctx.db={collection(){return {get:async()=>people.map((p,i)=>({id:String(i),data:()=>p}))}}};
 ctx._loadRegistryAllVisits=async()=>{if(fault)throw Error('offline');return Object.fromEntries(Object.entries(v).map(([i,a])=>[i,{latest:a.at(-1),all:a.slice().reverse()}]))};
 ctx._loadRegistryVisitInfo=async()=>{throw Error('unavailable')};
 ctx.loadAnalytics();await tick();if(t('analyticsSpinner').includes('Error:'))throw Error(t('analyticsSpinner'));
};
const rec=(p,visits=[])=>{const A=CF.analyse(p,visits);return {p,A,visits,pillars:CF.pillarStatus(p,visits,A)}};
const report={};
(async()=>{
const h={HF_Type:'HFrEF',Echo_EF:'35',EF_Diagnosis:'35',Admission_Date:'2023-01-01',Admission_Discharge_Date:'2023-01-04',A_Tritace:'10 mg PO OD',A_Forxiga:'10 mg PO OD',A_Concor:'1.25 mg PO OD',A_Aldactone:'25 mg PO OD',Med_ACEiARB:'Tritace',Med_BB:'Concor',Med_MRA:'Aldactone',Med_SGLT2i:'Forxiga',Doctor_Name:'A',NYHA:'II',Lab_BNP_only:'100',Lab_BNP:'1500',timestamp:'2026-01-01T00:00:00Z'};
const pef={Echo_EF:55,HF_Type:'HFpEF',Doctor_Name:'A'};
const v=[{visitDate:'2026-01-01',V_KCCQ:'40',V_BP:'122/82'},{visitDate:'2026-03-01',V_KCCQ:'40',V_BP:'110/70'}];
await load([h],{0:v});
report.headline=t('kpiRow');report.uptake=t('gdmtBars').slice(0,275);
report.tabs=[];
const tab=async id=>{ctx.activeTab={id:'tab-'+id};ctx.switchAnalyticsTab(id);await tick()};for(const m of s.matchAll(/onclick="switchAnalyticsTab(.*?)this\)"/g)){const id=m[1].split(String.fromCharCode(39))[1];await tab(id);report.tabs.push(id)}
report.table1=rows('table1Body').filter(x=>/NYHA|NT-proBNP|ACEi|MRA|SGLT|Beta-blocker|LVEF/.test(x));report.kccqStable=t('kccqChangeStats');
report.cascade=rows('doseLadderBody');report.table2=rows('table2Body').slice(0,5);
await tab('table1');await load([h,pef,pef,pef,pef],{0:v,1:[v[0],{...v[1],V_KCCQ:50}]});
report.refresh=[t('analyticsUpdateTime'),rows('table1Body')[0]];await tab('quality');
report.funnel=ctx._funnelChart?.data.datasets[0].data||[];report.quality=rows('benchTable').slice(-2);
await tab('longitudinal');el('trajVar').value='V_BP_Sys';ctx.buildLongitudinal();await new Promise(r=>setTimeout(r,10));
report.bp=charts.trajChart?.data.datasets[0].data;report.kccq=t('kccqChangeStats');
report.kw=ctx.Stats.kruskalWallis([2,5,8].map(x=>Array.from({length:10},(_,i)=>i<x?1:2)));
const idx={Admission_Date:'2026-01-01',Extra_Admissions:JSON.stringify([{date:'2026-01-20',Admission_HF_Related:'HF related'}])};
const counter=ctx._cfReadmitCount(idx);report.readmission={counter:counter.bandsHF,interval:ctx._cfReadmissions(idx).length};
const EF={Admission_Date:'2026-01-01',Admission_Discharge_Date:'2026-01-03',Echo_EF:'30',CMR_LVEF:'45'};
report.sameDay=CF.efImprovement(EF,CF.analyse(EF,[]));
const later={date:'2026-03-01',dischargeDate:'2026-03-03',A_Forxiga:h.A_Forxiga,A_Entresto:'97/103 mg PO BID',A_Aldactone:h.A_Aldactone,A_Concor:h.A_Concor};
const feb=[{visitDate:'2026-02-02',V_Concor:h.A_Concor}];
delete EF.CMR_LVEF;
const late={...EF,Extra_Admissions:JSON.stringify([later])};
report.firstTarget=CFX.derive(rec(late,feb)).calc_Max_GDMT_Date;
report.historical=[EF,late].map(p=>CFX.visitGDMT(rec(p,feb),feb[0]).n);
await load([{...h,A_Concor:'unknown'}]);await tab('cascade');report.unknown=[ctx.allPatientsData[0]._cfPillars?.[1],rows('doseLadderBody')[2]];
await load([pef]);await tab('quality');report.empty=rows('benchTable').slice(-2);
await load([h],{},true);report.fault=[t('analyticsUpdateTime'),t('analyticsSpinner'),t('kpiRow')];
report.retroEF=CFX.derive(rec({...EF,timestamp:'2026-12-01T12:00:00Z',EF_Diagnosis:30},[{visitDate:'2026-11-01',V_Echo_EF:55}])).calc_LVEF_Latest;
const extra=CFX.derive(rec({...EF,NYHA:'II',Extra_Admissions:JSON.stringify([{date:'2026-04-01',CMR_Done:'Yes',CMR_LVEF:55,NYHA:'IV'}])}));
report.nextAdmission=[extra.calc_LVEF_Latest,extra.calc_NYHA_Latest];
report.pressure=CFX.toNum('50/20/30');
report.readmitExport=CFX.stats([{Admission_Date:'2026-01-01',Admission_HF_Related:'Other',HF_Readmission:'No',HF_Readmission_Interval:'≤30 days'},{Admission_Date:'2026-01-01',Admission_Discharge_Date:'2026-01-03',Extra_Admissions:'[{"date":"2026-01-30","Admission_HF_Related":"HF related"}]'}, {},{}].map(p=>rec(p))).rows.slice(-3);
const now=CFX.derive(rec({...EF,...later},[{visitDate:'2026-05-01',V_Concor:'1.25 mg PO OD',V_Forxiga_Status:'Stopped',V_Forxiga_Action:'Stop'}]));
report.currentEver=[now.calc_GDMT_At_Target,now.calc_Max_GDMT];
report.ironNegation=ctx._cfIronTreated({Notes:'No Ferinject given'});
report.stopped=ctx.T1_VARS.find(x=>x.label==="Beta-blocker").fn({Med_BB:"Stopped",A_Concor_Status:"Stopped"});
const book={};
el('popOv').remove=()=>{};
ctx.showPopup=(status,title,msg)=>{if(status==='error')throw Error(msg)};
ctx.XLSX={utils:{book_new:()=>book,aoa_to_sheet:rows=>rows,book_append_sheet:(wb,rows,name)=>wb[name]=rows},writeFile(){}};
let csv='';
Object.assign(ctx,{Blob,URL:{createObjectURL(blob){blob.text().then(t=>csv=t);return 'mock'}}});
Object.assign(ctx.document,{createElement(){return {click(){}}},body:{appendChild(){},removeChild(){}}});
await load([{...EF,...later}],{0:[{visitDate:'2026-05-01',V_Concor:h.A_Concor,V_Forxiga_Status:'Stopped',V_Forxiga_Action:'Stop',V_RHC_PAP:'50/20/30',V_RHC_RVP:'30/5/10'}]});
ctx.exportAnalyticsExcel();ctx.exportAllVisitsSPSS();await tick();await tick();
const [headers,row]=book['All Patients'];
if(headers.length!==row.length)throw Error('Column mismatch');
report.sheetTargets=headers.map((k,i)=>[k,row[i]]).filter(([k])=>/at target|clinic target/i.test(k));
const [ch,cr]=csv.split('\r\n').map(x=>x.split(','));
report.pressureCSV=ch.map((k,i)=>[k,cr[i]]).filter(([k])=>/^RHC_(PAP|RVP)$/.test(k));
report.control=[49,50].map(ef=>rec({...EF,Echo_EF:ef}).A.profile.esc2026);
report.controlWilson=ctx.Stats.wilsonCI(1,2);
report.noTies=ctx.Stats.kruskalWallis([[1,2,3],[4,5,6],[7,8,9]]);
report.noFollowUp=CFX.derive(rec(EF)).calc_HFimpEF;
report.trueFollowUp=CFX.derive(rec(EF,[{visitDate:'2026-04-01',V_Echo_EF:45}])).calc_HFimpEF;
report.gapCounts=ctx.cfGapCounts(ctx.allPatientsData).data;
await load([h,h,h,h,h,pef]);await tab('quality');report.funnelEligible=ctx._funnelChart.data.datasets[0].data;
const grouped=['HFrEF','HFmrEF','HFpEF'].flatMap((HF_Type,i)=>Array.from({length:10},(_,j)=>({HF_Type,NYHA:['I','II','III'][i],Lab_BNP_only:100,Lab_BNP:1500,Admissions:j<[2,5,8][i]?1:2})));
await load(grouped);await tab('table1');await tab('table2');
report.NYHA=rows('table1Body').filter(r=>r.includes('NYHA'))[0];report.admissionP=rows('table2Body').find(r=>/admissions/i.test(r));
// Additional boundary and negative controls
report.ironPositive=ctx._cfIronTreated({_cf:rec({...EF,A_Ferinject:'500 mg IV once'}).A});
report.kccqSingle=(()=>{ctx.allPatientsData=[{id:'x'}];ctx.buildKCCQChange({x:[v[0],{visitDate:'2026-02-02'}]});return t('kccqChangeStats')})();
report.deadExcluded=!ctx._cfIsHFrEF({_cf:{profile:{esc2026:'HFrEF'},vital:{dead:true}}});
report.zeroTie=ctx.Stats.kruskalWallis([[1,1],[1,1],[1,1]]).p;
report.beforeIndex=CFX.visitGDMT(rec({...EF,...later,Admission_Date:'2026-06-01',Admission_Discharge_Date:'2026-06-02'},feb),feb[0]).n;
report.window=[30,31,90,91].map(days=>{const dis='2026-01-03',date=CF.addDays(dis,days);const p={...EF,Extra_Admissions:JSON.stringify([{date,Admission_HF_Related:'HF related'}])};let d=CFX.derive(rec(p));return [days,d.calc_HF_Readm_30d,d.calc_HF_Readm_90d]});
report.kwSparse=ctx.Stats.kruskalWallis([[1],[2],[3]]).p;
const thin=grouped.map((p,i)=>({...p,Lab_Na:i%10===0?130+i/10:'',DM:i===0?'Yes':'No'}));
await load(thin);await tab('table1');report.sparse=rows('table1Body').filter(x=>/Sodium|Diabetes mellitus/.test(x));
const assert=require('node:assert/strict');
const recoveries=[
 rec({...EF,Recovered_LV:'No'},[{visitDate:'2026-04-01',V_Echo_EF:45}]),
 rec({...EF,Recovered_LV:'Yes'}),
 rec({...EF,Recovered_LV:'No'},[{visitDate:'2026-04-01',V_Recovered_LV:'Yes'}]),
 rec({...EF,Echo_EF:49,Recovered_LV:'Yes',Extra_Admissions:JSON.stringify([{date:'2026-04-01',Recovered_LV:'No'}])}),
 rec({...EF,Echo_EF:49,Recovered_LV:'Yes'},[{visitDate:'2026-04-01',V_Recovered_LV:'N/A'},{visitDate:'2026-05-01',V_Recovered_LV:''}]),
 rec({...EF,Echo_EF:50,Recovered_LV:'Yes'}),
 rec({Recovered_LV:'Yes'})
];
assert.deepEqual({...CF.recordedRecoverySummary(recoveries)},{total:5,yes:2,no:2,unknown:1});
assert.deepEqual({...CF.recordedRecoverySummary([])},{total:0,yes:0,no:0,unknown:0});
assert.deepEqual({...CF.recordedRecoverySummary([rec({...EF,Recovered_LV:'No',Longitudinal_Outcome_Date:'2026-05-01'},[{visitDate:'2026-04-01',V_Recovered_LV:'Yes'}])])},{total:1,yes:0,no:1,unknown:0});
const recoveryRows=CFX.stats(recoveries).rows;
assert.equal(recoveryRows.find(r=>r.label==='Marked recovered').value,'2 (40%)');
assert.equal(recoveryRows.find(r=>r.label==='Marked not recovered').value,'2 (40%)');
assert.equal(recoveryRows.find(r=>r.label==='Recovery status not recorded / N/A').value,'1 (20%)');
assert.equal(recoveryRows.find(r=>r.label==='Formal HFimpEF among baseline LVEF ≤40% with repeat LVEF').value,'1 (100%)');
const {HFMeasures:M}=ctx;
const stay={Admission_HF_Related:'HF related',Admission_Date:'2024-01-01',Admission_Discharge_Date:'2024-01-03'};
const end='2024-12-01';
const outcomes=(extra=[],visits=[],fields={},asOf=end)=>{
 const p={...stay,Extra_Admissions:JSON.stringify(extra),...fields};
 return Array.from(M.outcome(p,visits,rec(p,visits).A,asOf)||[]);
};
const re=days=>({date:CF.addDays(stay.Admission_Discharge_Date,days),Admission_HF_Related:'HF related'});
assert.deepEqual(outcomes([re(30)]),['event','event']);
assert.deepEqual(outcomes([re(31)]),['observed','event']);
assert.deepEqual(outcomes([re(90)]),['observed','event']);
assert.deepEqual(outcomes([re(91)]),['observed','observed']);
assert.deepEqual(outcomes(),['unknown','unknown']);
assert.deepEqual(outcomes([],[],{},'2024-01-05'),['pending','pending']);
assert.deepEqual(outcomes([],[],{Transfer_Other:'Yes'}),[]);
assert.deepEqual(outcomes([],[],{Mortality:'Out-of-hospital',Death_Date:'2024-01-20'}),['death','death']);
assert.deepEqual(outcomes([re(0)],[{visitDate:'2024-06-01'}]),['unknown','unknown']);
assert.deepEqual(outcomes([{date:'2024-01-15'}],[{visitDate:'2024-06-01'}]),['unknown','unknown']);
assert.equal(M.events({...stay,HF_Readmission:'Yes',Admission_HF_Related:'Other'}).length,0);
assert.equal(M.status({...stay,Extra_Admissions:'[{"Mortality":"In-hospital"}]'},[]).dead,true);
const nine=[0,80,95,170,395].map((d,i)=>({visitDate:CF.addDays('2024-01-01',d),V_KCCQ:[0,3,5,15,25][i]}));
assert.deepEqual(Array.from(M.pairs(nine,'V_KCCQ','2026-01-01'),p=>p.delta),[5,15,25]);
assert.equal(M.series([...nine,{...nine[0],V_KCCQ:99}],'V_KCCQ','2026-01-01').length,4);
assert.equal(M.series(nine,'V_KCCQ','2024-01-01')[0].num,0);
assert.equal(M.summarise([]).length,4);
assert.equal(M.summarise([rec(stay)]).find(b=>b.id==='hfReturnReview').rows[0][1],'—');
assert.equal(CF.gdmtEverReached(late,feb,'2026-02-02').reached,false);
assert.equal(CF.gdmtEverReached(late,feb,'').date,'2026-03-03');
console.log('PASS 19 return, paired-reading, target history and incomplete data checks');
const r=report;
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const groups={
 'Usefulness and completeness':{
  'Stable KCCQ pair counted':r.kccqStable.includes('n=1'),
  'Missing follow-up EF remains unassessed':r.noFollowUp==='',
  'Second admission NYHA included':r.nextAdmission[1]===4,
  'True EF improvement detected':r.trueFollowUp===1},
 'Analytical clarity':{
  'Empty cohort has no quality gap':r.empty.includes('No eligible patients'),
  'No artificial full dose':r.unknown[1].endsWith('0 (0%) 1 (100%)')&&r.unknown[1].split(' (').length===5,
  'No admission inferred for last year from 2023':r.headline.includes('— ≥1 Admission'),
  'Separate current and ever in Excel':eq(r.sheetTargets.map(x=>x[1]),['No','Yes'])},
 'Interaction consistency':{
  '13 visible tab handlers':r.tabs.length===13,
  'Active table refresh':r.refresh[1].includes('Overall (n=5)'),
  'Systolic pressure series':eq(r.bp.map(x=>x.y),[122,110])},
 'Source authority':{
  'NT-proBNP from own field':r.table1.some(x=>x.startsWith('NT-proBNP, pg/mL 1500.0')),
  'Stopped beta blocker excluded':r.stopped==='No',
  'IV iron negation ignored':!r.ironNegation,
  'Positive IV iron retained':r.ironPositive},
 'Value accuracy':{
  'Tied ranks':Math.abs(r.kw.p-.030807411032751197)<1e-7,
  'Untied ranks':Math.abs(r.noTies.p-.02732372244729)<1e-7,
  'Wilson interval':Math.abs(r.controlWilson[0]-.09453)<.0001,
  '50% EF split':eq(r.control,['HFrEF','HFpEF']),
  'KCCQ effect':r.kccq.includes('Median change 5.0')&&r.kccq.includes('1/2 (50.0%'),
  'NYHA levels':r.NYHA.includes('I 10/30 II 10/30 III 10/30 IV 0/30')},
 'Within-chart agreement':{
  'Funnel only eligible patients':r.funnelEligible[0].x===5&&r.funnelEligible[0].y===100,
  'Readmission cutoffs for complete dates':eq(r.window,[[30,1,1],[31,0,1],[90,0,1],[91,0,0]]),
  'Suppress small eligible groups':r.funnel.length===0},
 'Source detail and dates':{
  'No same-day recovery':!r.sameDay.followUp&&!r.sameDay.improved,
  'No registration override':r.retroEF===55,
  'Repeat admission CMR':r.nextAdmission[0]===55,
  'First attainment date':r.firstTarget==='2026-03-03'},
 'Cross-output consistency':{
  'Headline and detail agree on ACE inhibitor':r.headline.includes('100% Quad GDMT')&&r.uptake.includes('All four pillars 100%'),
  'No missing-discharge time band':r.readmission.counter['≤30 days']===0&&r.readmission.interval===0,
  'Stale band excluded':r.readmitExport[1].value==='1 (25%)',
  'Historical visit invariant':eq(r.historical,[1,1])},
 'Data quality controls':{
  'Failed visit load visibly incomplete':r.fault[0]==='Incomplete data',
  'RHC PAP preserved as text':r.pressureCSV.some(x=>x[1]==='50/20/30'),
  'RHC RVP preserved as text':r.pressureCSV.some(x=>x[1]==='30/5/10'),
  'No single-score KCCQ pair':r.kccqSingle.includes('No KCCQ')},
 'Conclusion support':{
  'No inference on 1 result per stratum':r.sparse[1].endsWith('n too small'),
  'Sparse contingency inference suppressed':r.sparse[0].includes('—'),
  'All tied statistic unavailable':Number.isNaN(r.zeroTie)}
};
let count=0,bad=0;
for (const [name,g] of Object.entries(groups)){
 const failed=Object.keys(g).filter(k=>!g[k]);const n=Object.keys(g).length;
 count+=n;bad+=failed.length;console.log(name,failed.length+'/'+n,failed.join(' | '));
}
console.log('Failed checks',bad+'/'+count);
assert.equal(bad,0);

})().catch(e=>{console.error(e);process.exitCode=1});
