const fs = await import("node:fs/promises");
const OUT = "/Users/nahee/.openclaw/workspace/contest-site/contests.json";
const task = await taskSpace("contest site scrape");
const page = task.page("p1");
const now = Date.now();
const fmtDate = (ms)=>{ if(!ms) return null; const d=new Date(ms); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; };
const dday = (ms)=> ms? Math.ceil((ms-now)/86400000) : null;

async function gotoRetry(url, opts, tries=3){
  let lastErr;
  for(let a=0;a<tries;a++){
    try{ await page.goto(url, opts); return true; }
    catch(e){ lastErr=e; await page.waitForTimeout(2500); }
  }
  throw lastErr;
}
await gotoRetry("https://linkareer.com/list/contest", { timeout:60000 });
await page.waitForTimeout(1500);
const hash = "fb8aa980d38c40c8f0c572374feca92b41c7e1b55e818e619e216b5ef1b814e2";
async function lcPage(p){
  const vars = { filterBy:{status:"OPEN",activityTypeID:"3",simpleApplyFilter:null}, pageSize:60, page:p, activityOrder:{field:"CREATED_AT",direction:"DESC"} };
  const ext = { persistedQuery:{version:1,sha256Hash:hash} };
  const url = "https://api.linkareer.com/graphql?operationName=ActivityList_Activities&variables="+encodeURIComponent(JSON.stringify(vars))+"&extensions="+encodeURIComponent(JSON.stringify(ext));
  const res = await page.fetch(url,{method:"GET",headers:{accept:"application/json"}});
  return JSON.parse(res.body).data?.activities?.nodes||[];
}
let lcNodes = [];
try { lcNodes = [...await lcPage(1), ...await lcPage(2)]; }
catch(e){ console.error("LC fetch failed:", e.message); }
const kw = /(AI|인공지능|개발|해커톤|코딩|코드|소프트웨어|SW|앱|어플|데이터|빅데이터|디지털|IT|프로그래|아이디어|서비스|챗봇|LLM|머신러|딥러|플랫폼|자동화|핀테크|보안|클라우드|웹|프롬프트|생성형|GPT|영상|숏폼|콘텐츠|뮤직|음악|CM송|마케팅|창업|브랜드|UCC)/i;
const lc = lcNodes.filter(n=>n.recruitCloseAt>now && (kw.test(n.title)||kw.test(n.organizationName||'')))
  .map(n=>({ source:"링커리어", title:n.title, org:n.organizationName||"",
    deadline:fmtDate(n.recruitCloseAt), dday:dday(n.recruitCloseAt),
    prize:null, location:null, mode:"온라인", overseas:false, solo:null,
    url:`https://linkareer.com/activity/${n.id}` }));

let hkText = "";
try {
  await gotoRetry("https://hackon.kr/",{timeout:60000});
  await page.waitForTimeout(1500);
  await gotoRetry("https://hackon.kr/hackathons",{timeout:60000});
  await page.waitForTimeout(4000);
  for(let i=0;i<5;i++){ await page.mouse.wheel(0,2000,{label:"scroll"}); await page.waitForTimeout(500); }
  hkText = await page.evaluate(()=> (document.querySelector('main')||document.body).innerText );
} catch(e){ console.error("HK scrape failed:", e.message); }
const lines = hkText.split('\n').map(s=>s.trim()).filter(Boolean);
const hk = [];
for(let i=0;i<lines.length;i++){
  if(/^D-\d+$|^D-DAY$/.test(lines[i])){
    const block=[]; let j=i+1;
    while(j<lines.length && !/^D-\d+$|^D-DAY$/.test(lines[j]) && j<i+9){ block.push(lines[j]); j++; }
    const ddayNum = lines[i]==='D-DAY'?0:parseInt(lines[i].replace('D-',''));
    let idx=0;
    const dateStr = block[idx]?.match(/\d+\/\d+/)? block[idx++] : null;
    if(block[idx] && /마감/.test(block[idx]) && /\d+:\d+/.test(block[idx])) idx++;
    const title = block[idx++]||"";
    const loc = block[idx++]||"";
    const prizeLine = block[idx++]||"";
    const meta = block[idx++]||"";
    if(!title || title.length<4) continue;
    const overseas = /해외/.test(loc);
    const online = /온라인/.test(loc);
    // prize: capture full amount (상금 X원 / $X / 혜택 안 적힘 / 상금 없음)
    let prize = null;
    const won = prizeLine.match(/상금\s*[\d,]+\s*만?\s*원/);
    const usd = prizeLine.match(/\$[\d,]+/);
    if(won) prize = won[0];
    else if(usd) prize = usd[0];
    else if(/상금\s*없음/.test(prizeLine)) prize = "상금 없음";
    else if(/안 적힘|안적힘/.test(prizeLine)) prize = "미기재";
    else if(prizeLine && prizeLine.length<40) prize = prizeLine;
    const solo = /혼자|1인|개인/.test(meta+prizeLine)? true : null;
    hk.push({ source:"hackon", title, org:null, deadline:null, deadlineLabel:dateStr, dday:ddayNum,
      prize, location:loc, mode: online?"온라인":(overseas?"온라인":"오프라인"), overseas, solo,
      detail: meta.length<120?meta:null,
      url:"https://hackon.kr/hackathons" });
  }
}
if(hk.length===0 && lc.length===0){
  console.error("ABORT: both sources empty, keeping previous contests.json");
  await task.finish({keep:[]});
  throw new Error("no data scraped");
}
const all = { updatedAt:new Date().toISOString(), hackon:hk, linkcareer:lc };
await fs.writeFile(OUT, JSON.stringify(all,null,2));
console.log("HK", hk.length, "LC", lc.length);
console.log(JSON.stringify(hk,null,1).slice(0,2000));
await task.finish({keep:[]});
