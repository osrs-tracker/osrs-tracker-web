// Made-up sample data for screenshots
const http=require('http');const M='/home/claude/osrs-tracker-web/node_modules/@osrs-tracker/';
const {fromJagex}=require(M+'hiscores');
const fs=require('fs');const ts=fs.readFileSync('/home/claude/osrs-tracker-web/src/app/features/trackers/xp-tracker/player-detail/testing/jagex-hiscores.ts','utf8');
const src=ts.replace(/import.*\n/g,'').replace(/export const (\w+)[^=]*=/g,'exports.$1 =');const F={};new Function('exports',src)(F);
const base=JSON.parse(JSON.stringify(F.THE_FRAKING));base.name='sample player';
const SCALE=+process.env.SCALE||.35;const AGE=+process.env.AGE||760;const KS=+process.env.KS||.5;const day=864e5,today=Math.floor(Date.now()/day)*day;
const rnd=s=>{const x=Math.sin(s*99.7)*1e4;return x-Math.floor(x)};
const XP=[0,0];for(let l=1,t=0;l<99;l++){t+=Math.floor(l+300*2**(l/7));XP.push(Math.floor(t/4))}const lvl=x=>{let l=1;while(l<99&&XP[l+1]<=x)l++;return l};
function jagexAt(back){const j=JSON.parse(JSON.stringify(base));let tot=0;
 for(const s of j.skills)if(s.id&&[7,8,15,16,19,21,24].includes(s.id)){let g=0;for(let d=0;d<back;d++)g+=Math.floor((rnd(d*7)<.15?0:1)*Math.max(.15,.55+.5*Math.sin(d/38+s.id))*SCALE*rnd(d*31+s.id)*[0,0,0,0,0,0,0,180000,60000,0,0,0,0,0,0,40000,90000,0,0,120000,0,50000,0,0,70000][s.id]);s.xp-=g;s.level=lvl(s.xp);s.rank+=g/900|0;tot+=g;}
 j.skills[0].xp-=tot;j.skills[0].level=j.skills.slice(1).reduce((a,x)=>a+Math.max(1,x.level),0);j.skills[0].rank+=tot/4000|0;
 for(const a of j.activities)if(['Araxxor','Alchemical Hydra','Abyssal Sire'].includes(a.name)){a.score-=(()=>{let k=0;for(let d=0;d<back;d++)k+=Math.floor(Math.max(0,.6+.6*Math.sin(d/30+a.name.length))*rnd(d*13+a.name.length)*4*KS);return Math.min(k,a.score-1)})();a.rank+=back*11}
 return j;}
const entry=(back,date)=>{const m=fromJagex(jagexAt(back));return {date:date.toISOString(),scrapingOffset:0,skills:m.skills,activities:m.activities}};
const entries=Array.from({length:91},(_,i)=>entry(i+0.6|0?i+1:1,new Date(today-i*day)));
const weekly=[];for(let b=91;b<=AGE;b++){const d=new Date(today-b*day);if(d.getUTCDay()===1||b===AGE)weekly.push(entry(b,d))}
const player={username:'sample player',combatLevel:120,type:'normal',status:'default',diedAsHardcore:false,lastModified:new Date(today).toISOString(),scrapingOffsets:[0],trackedSince:new Date(today-Math.max(AGE,1)*day).toISOString()};
const names=[['Dragon hunter lance',57300000,57900000,80000,8],['Abyssal whip',1290000,1335000,72000,70],['Saradomin godsword ornament kit',6010000,6240000,60000,8],['Twisted bow',1580000000,1602000000,2400000,8],['Rune platebody',38100,38420,39000,70],['Amulet of torture',12200000,12390000,46200,8],["Zulrah's scales",268,271,36,30000],['Dragon crossbow',2110000,2163000,540000,8],['Rune full helm',20610,20800,21120,70],['Adamant platebody',9630,9750,9984,125],['Berserker necklace',1650000,1698000,1200,8],['Dragon platelegs',159200,161000,162000,70],['Onyx dragon bolts (e)',9320,9410,1000,11000],['Red dragonhide body',4460,4570,4680,125],['Super combat potion(4)',11120,11300,300,2000]];
const items=names.map((n,i)=>({id:1000+i,name:n[0],icon:'x.png',members:true,examine:'Sample item.',value:n[3]/0.6|0,limit:n[4],lowalch:n[3]*2/3|0,highalch:n[3],addedAt:new Date(today-i*3*day).toISOString()}));
const nowS=Date.now()/1000|0;
const latest={561:{high:143,highTime:nowS-60,low:141,lowTime:nowS-60}};names.forEach((n,i)=>latest[1000+i]={high:n[2],highTime:nowS-60-i*20,low:n[1],lowTime:nowS-(i==2||i==6?9000:90)});
const alchBuy={1000:null};
const avg=Object.fromEntries(names.map((n,i)=>[1000+i,{avgHighPrice:n[2],avgLowPrice:n[1],highPriceVolume:900+i*300,lowPriceVolume:1100+i*200}]));
const cats=['Game Updates','Community','Event','Game Updates'];
const posts=['Winter Changes & Christmas Event','Poll Results: Quality of Life','The Gielinor Gazette: December','Slayer Tweaks and Fixes','Deadman Finals Recap','Q&A Summary: Sailing'].map((t,i)=>({title:t,pubDate:new Date(today-i*2*day).toISOString(),category:cats[i%4],link:'https://example.com/'+i,description:'Sample text for this screenshot, about as long as a real summary of a news post usually is.',enclosure:{url:'https://cdn.runescape.com/x'+i+'.png',type:'image/png'}}));
const count=()=>({date:new Date().toISOString(),total:142310,members:104200,f2p:38110,hardcore:9120,worlds:240,byLocation:{'United States':61000,'United Kingdom':38000,Germany:29000,Australia:14310}});
const svg=i=>`<svg xmlns="http://www.w3.org/2000/svg" width="320" height="160"><rect width="320" height="160" fill="hsl(${i*47%360} 25% 45%)"/></svg>`;
function api(url,o={}){const u=new URL(url);const p=decodeURIComponent(u.pathname),q=u.searchParams;
 if(p.startsWith('/news/image'))return {svg:svg(url.length+ +(url.match(/x(\d)/)||[0,1])[1])};
 if(p==='/news')return {json:posts};
 if(p==='/news/archive')return q.get('before')?{status:500,json:{}}:{json:{posts,next:'2026-01-01'}};
 if(/^\/players\/[^/]+\/hiscores/.test(p)){const l=+q.get('limit'),s=+q.get('skip');if(o.older&&s>0)return{status:500,json:{}};if(o.history)return{status:500,json:{}};if(o.untracked)return{json:null};return{json:(q.get('resolution')==='weekly'?weekly:entries).slice(s,s+l)};}
 if(/^\/players\/[^/]+\/lookup/.test(p))return o.track?{status:500,json:{}}:{json:player};
 if(/^\/players\/untracked/.test(p)||(o.untracked&&/^\/players\/[^/]+$/.test(p)))return{json:{...player,username:'untracked one',trackedSince:null,scrapingOffsets:[],hiscoreEntries:[]}};
 if(/^\/players\/[^/]+$/.test(p))return{json:{...player,hiscoreEntries:[entries[0]]}};
 if(p==='/players')return{json:q.get('sort')?['sample player','iron example','zezima two','test main'].map((u,i)=>({username:u,type:i==1?'ironman':'normal',status:'default',diedAsHardcore:false,gain:9e6/(i+1)|0,date:new Date(today).toISOString()})):[{...player,hiscoreEntries:[entries[0]]}]};
 if(/^\/items\/\d+$/.test(p))return{json:items.find(i=>i.id==p.split('/')[2])||items[0]};
 if(p.startsWith('/items/'))return{json:null};
 if(p==='/items')return{json:items.slice(0,+q.get('limit')||15)};
 if(p.startsWith('/player-counts/'))return o.count?{status:500,json:{}}:{json:count()};
 if(p==='/player-counts')return{json:Array.from({length:144},(_,i)=>{const t=120000+Math.sin(i/22)*22000|0;return{date:new Date(Date.now()-(144-i)*6e5).toISOString(),total:t,members:t*.7|0,f2p:t*.3|0,hardcore:t*.07|0,byLocation:{}}})};
 return{status:404,json:{}};}
function wiki(url){const u=new URL(url),p=u.pathname;
 if(p.endsWith('/mapping'))return{json:items};if(p.endsWith('/latest'))return{json:{data:latest}};
 if(p.endsWith('/timeseries')){const i=+u.searchParams.get('id')-1000,n=names[i]||names[0];return{json:{itemId:'x',data:Array.from({length:90},(_,k)=>({timestamp:nowS-(90-k)*3600,avgHighPrice:n[2]*(1+Math.sin(k/9)*.01)|0,avgLowPrice:n[1]*(1+Math.sin(k/9)*.01)|0,highPriceVolume:200+k*3,lowPriceVolume:220+k}))}}}
 return{json:{data:avg,timestamp:nowS}};}
module.exports={names:F,base,entries,weekly,api,wiki,jagex:()=>jagexAt(0)};
if(require.main===module)http.createServer((q,r)=>{const a=api('http://x'+q.url);r.writeHead(a.status||200,{'content-type':a.svg?'image/svg+xml':'application/json'});r.end(a.svg||JSON.stringify(a.json));}).listen(9999,'127.0.0.1');
