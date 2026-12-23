const {chromium}=require('playwright');const m=require('./mock.cjs');const tag=process.argv[2];
const shots=JSON.parse(process.argv[3]);
(async()=>{const b=await chromium.launch();
for(const [name,w,scheme,period,tab,table] of shots){
 const c=await b.newContext({viewport:{width:w,height:w<500?844:1000},deviceScaleFactor:2,colorScheme:scheme,timezoneId:'Europe/Amsterdam',locale:'en-GB',userAgent:'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/140 Safari/537.36',reducedMotion:'reduce'});
 const p=await c.newPage();p.on('pageerror',e=>console.log(name,'ERR',e.message));
 await p.route(u=>u.hostname!=='localhost',r=>{const u=r.request().url();
  if(u.includes('osrs-tracker-api')){const a=m.api(u);return r.fulfill({status:a.status||200,headers:{'access-control-allow-origin':'http://localhost:4200'},contentType:a.svg?'image/svg+xml':'application/json',body:a.svg||JSON.stringify(a.json)})}
  if(u.includes('runescape-api'))return r.fulfill({status:200,headers:{'access-control-allow-origin':'*'},contentType:'application/json',body:JSON.stringify(m.jagex())});
  return r.abort()});
 await p.goto('http://localhost:4200/trackers/xp/sample%20player');await p.waitForTimeout(2500);
 const chart=p.locator('player-chart');
 for(const t of ['Don\'t allow','Don’t allow'])if(await p.getByRole('button',{name:t}).count())await p.getByRole('button',{name:t}).first().click();
 if(tab)await p.getByRole('radio',{name:tab}).or(p.getByRole('tab',{name:tab})).first().click();
 if(period)await chart.locator('[role=radio]',{hasText:new RegExp('^\\s*'+period+'\\s*$')}).click();
 if(table)await chart.getByRole('radio',{name:'Table'}).click();
 await p.waitForTimeout(1200);
 console.log(name,await chart.locator('[role=radio]').allInnerTexts(),await p.evaluate(()=>document.documentElement.scrollWidth));
 if(name.startsWith('page'))await p.screenshot({path:tag+name+'.png'});else await chart.screenshot({path:tag+name+'.png'});
 await c.close()}
await b.close()})().catch(e=>{console.error(e);process.exit(1)});
