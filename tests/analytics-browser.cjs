// Offline Playwright smoke test. Set CHROMIUM and HF_TEST_LIBS (a node_modules
// directory with bootstrap 5, chart.js 4, xlsx 0.18 and html2pdf.js 0.10.1).
const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const libs=process.env.HF_TEST_LIBS||path.resolve('node_modules');
const assets={'/chart.js':'chart.js/dist/chart.umd.js','/bootstrap.min.css':'bootstrap/dist/css/bootstrap.min.css',
  '/xlsx.full.min.js':'xlsx/dist/xlsx.full.min.js','/html2pdf.bundle.min.js':'html2pdf.js/dist/html2pdf.bundle.min.js'};
const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium',args:['--no-sandbox']});
 try {
 for(const width of [390,1366]){
  const p=await browser.newPage({timezoneId:'Asia/Kuwait',viewport:{width,height:900},serviceWorkers:'block',hasTouch:width<500,isMobile:width<500});
  const errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  await p.route('**/*',r=>{
    const url=r.request().url();
    const k=Object.keys(assets).find(s=>url.endsWith(s));
    if(k)return r.fulfill({path:path.join(libs,assets[k])});
    if(url==='https://fixture.invalid/')return r.fulfill({contentType:'text/html',body:html});
    return r.abort();
  });
  await p.addInitScript(()=>{
    const db={settings(){},enablePersistence:()=>Promise.resolve()};
    window.firebase={initializeApp(){},firestore:()=>db,storage:()=>null,auth:()=>({onAuthStateChanged(){}})};
  });
  await p.goto('https://fixture.invalid/');
  await p.evaluate(async()=>{
   const index={HF_Type:'HFrEF',Admission_HF_Related:'HF related',Admission_Date:'2024-01-01',Admission_Discharge_Date:'2024-01-03',
     NYHA:'II',Echo_EF:'34',EF_Diagnosis:'34',A_Tritace:'10 mg PO OD',A_Forxiga:'10 mg PO OD',A_Aldactone:'25 mg PO OD',
     A_Concor:'1.25 mg PO OD',Age:'65',Doctor_Name:'Example',Lab_BNP:'1500',Lab_BNP_only:'100',timestamp:'2024-01-05T00:00:00Z'};
   window.fixturePatients=Array.from({length:6},(_,i)=>({...index,Patient_Name:'Synthetic '+i,...(i===5?{HF_Type:'HFpEF',Echo_EF:55,EF_Diagnosis:55}:{}),
     Extra_Admissions:i===0?'[{"date":"2024-01-18","dischargeDate":"2024-01-20","Admission_HF_Related":"HF related"}]':'[]'}));
   const pts=window.fixturePatients;
   window.fixtureImprovedEF=48;
   const visits=pts.flatMap((_,i)=>[0,90,180,365].map((d,k)=>({id:'v'+k,ref:{parent:{parent:{id:'p'+i}}},
     data:()=>({visitDate:CF.addDays('2024-01-25',d),V_KCCQ:40+(i===0?0:k*5),V_Echo_EF:i===5?55:i===1?null:i===0&&k===3?window.fixtureImprovedEF:34+k*3,
      V_NYHA:k?'I':'II',V_BP:'120/80',V_RHC_PAP:'50/20/30'})})));
   db={collection(){return {get:async()=>pts.map((pt,i)=>({id:'p'+i,data:()=>pt}))}},collectionGroup(){return {get:async()=>visits}}};
   document.getElementById('pageAnalytics').classList.add('active');
   await loadAnalytics();
  });
  assert(await p.locator('#analyticsBody').isVisible(),await p.locator('#analyticsSpinner').textContent());
  const recoveryNote=p.locator('#chartRecoveredLV').locator('xpath=../..').locator('.cf-chart-note');
  assert.match(await recoveryNote.textContent(),/1\/5 \(20%\) documented HFimpEF in the baseline LVEF <50% cohort.*1\/4 \(25%\) among patients with baseline LVEF ≤40% and repeat LVEF.*1 without repeat LVEF/);
  const tabs=p.locator('.analytics-tab-btn');
  assert.equal(await tabs.count(),13);
  for(let i=0;i<13;i++){
    await tabs.nth(i).click({timeout:3000});
    await p.waitForTimeout(70);
    const tab=await p.locator('.analytics-panel.active').getAttribute('id');
    if(process.env.HF_CAPTURE&&['tab-overview','tab-gdmt','tab-quality','tab-longitudinal','tab-outcomes'].includes(tab)){
      await p.evaluate(()=>window.scrollTo(0,0));
      await p.screenshot({path:path.join(process.env.HF_CAPTURE,width+tab+'.png')});
    }
    const overflow=await p.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
    if(overflow>2)console.log('Overflow',width,tab,overflow);
    if(tab==='tab-longitudinal'){
      assert.equal(await p.locator('#hfVisitReview tbody tr').count(),9);
      assert.match(await p.locator('#kccqChangeStats').textContent(),/5\/6/);
      await p.selectOption('#trajVar','V_BP_Sys');
      await p.waitForFunction(()=>window._trajChart.data.datasets[0].data[0].y===120);
    }
  }
  assert.match(await p.locator('#hfReturnReview').textContent(),/1\/6/);
  assert.match(await p.locator('#hfPillarReview').textContent(),/5\/5/);
  assert.equal(await p.locator('#hfDataReview tbody tr').count(),9);
  await p.evaluate(()=>{
    window.fixturePatients[5].Echo_EF=49;
    window.fixturePatients[5].EF_Diagnosis=49;
    window.fixtureImprovedEF=43; // A saved follow-up EF correction in the synthetic database.
    const now=Date.now;
    try { Date.now=()=>now()+61000; document.dispatchEvent(new Event('visibilitychange')); }
    finally { Date.now=now; }
  });
  await p.waitForFunction(()=>document.querySelector('#chartRecoveredLV').closest('.analytics-card').textContent.includes('0/6 (0%)'));
  assert.equal(await p.locator('#hfVisitReview tbody tr').count(),9);
  if(width>500){
    for(const [fn,ext] of [['exportAnalyticsExcel','xlsx'],['exportAllVisitsSPSS','csv'],['exportAnalyticsPDF','pdf']]){
      const [download]=await Promise.all([p.waitForEvent('download',{timeout:16000}),p.evaluate(name=>window[name](),fn)]);
      const bytes=await fs.promises.readFile(await download.path());
      assert(bytes.length>200);
      if(ext==='pdf')assert(bytes.toString('ascii',0,5)==='%PDF-');
      if(ext==='csv')assert(bytes.toString().includes('50/20/30'));
      if(ext==='xlsx'){
        const X=require(path.join(libs,'xlsx'));
        const wb=X.read(bytes);
        assert.equal(wb.SheetNames.length,7);
        assert.match(wb.Sheets['HF returns'].B2.v,/1\/6/);
        assert.equal(wb.Sheets['Paired change'].C2.v,'5/5');
        const summary=X.utils.sheet_to_json(wb.Sheets.Summary,{header:1});
        assert.equal(summary.find(r=>r[0]==='Documented HFimpEF in baseline LVEF <50% cohort')[1],'0 (0%)');
        assert.equal(summary.find(r=>r[0]==='Baseline LVEF <50% without repeat LVEF (status unknown)')[1],'1 (17%)');
      }
      if(process.env.HF_CAPTURE)fs.writeFileSync(path.join(process.env.HF_CAPTURE,'output.'+ext),bytes);
    }
  }
  assert.deepEqual(errors,[]);
  console.log('PASS',width,'px, 13 tabs, four integrated measures, refresh',width>500?'and PDF, CSV, XLSX downloads':'');
  await p.close();
 }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
