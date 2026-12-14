// BetAnalytikern AI API — free public ESPN scoreboard feed.
// ESPN's public endpoint is undocumented and may change; odds availability varies by event.
const CORS = {"Access-Control-Allow-Origin":"*","Access-Control-Allow-Methods":"GET, OPTIONS","Access-Control-Allow-Headers":"Content-Type"};
const LEAGUES = {
  ligue1:{code:"fra.1",name:"Ligue 1",oddsKey:"soccer_france_ligue_one"},
  epl:{code:"eng.1",name:"Premier League",oddsKey:"soccer_epl"},
  laliga:{code:"esp.1",name:"La Liga",oddsKey:"soccer_spain_la_liga"},
  bundesliga:{code:"ger.1",name:"Bundesliga",oddsKey:"soccer_germany_bundesliga"},
  seriea:{code:"ita.1",name:"Serie A",oddsKey:"soccer_italy_serie_a"}
};
function json(data,status=200){return new Response(JSON.stringify(data),{status,headers:{...CORS,"Content-Type":"application/json; charset=utf-8","Cache-Control":"public, max-age=120"}})}
function dateKey(d){return d.toISOString().slice(0,10).replaceAll("-","")}
function decimalOdds(v){if(v==null||v==="")return null;const n=Number(String(v).replace("+",""));if(!Number.isFinite(n)||n===0)return null;return n>0?1+n/100:1+100/Math.abs(n)}
const formCache=new Map();
async function fetchTeamIds(league){
 const r=await fetch("https://site.api.espn.com/apis/site/v2/sports/soccer/"+league+"/teams");
 if(!r.ok)throw Error("ESPN teams HTTP "+r.status);
 const d=await r.json(),teams=d.sports?.[0]?.leagues?.[0]?.teams||d.teams||[];
 return teams.map(x=>x.team||x).filter(t=>t.id&&t.displayName);
}
function norm(s){return String(s||"").normalize("NFD").replace(/[\\u0300-\\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]/g,"")}
async function teamForm(league,id){
 const key=league+":"+id,hit=formCache.get(key);
 if(hit&&Date.now()-hit.at<15*60*1000)return hit.data;
 const r=await fetch("https://site.api.espn.com/apis/site/v2/sports/soccer/"+league+"/teams/"+id+"/schedule");
 if(!r.ok)throw Error("ESPN team schedule HTTP "+r.status);
 const d=await r.json(),events=d.events||d.schedule||[];
 const done=events.map(e=>{
  const comp=e.competitions?.[0]||{},ts=comp.competitors||[];
  if(!(comp.status?.type?.completed||e.status?.type?.completed||comp.status?.type?.state==="post"||e.status?.type?.state==="post"))return null;
  const mine=ts.find(x=>String(x.team?.id)===String(id));if(!mine)return null;
  const other=ts.find(x=>String(x.team?.id)!==String(id));if(!other)return null;
  const gf=Number(mine.score),ga=Number(other.score);
  if(!Number.isFinite(gf)||!Number.isFinite(ga))return null;
  return {date:e.date||comp.date||null,gf,ga,home:mine.homeAway==="home",result:gf>ga?"W":gf===ga?"D":"L"};
 }).filter(Boolean).sort((a,b)=>new Date(b.date)-new Date(a.date)).slice(0,8);
 const data=done.length>=5?{games:done.length,gf:done.reduce((s,x)=>s+x.gf,0),ga:done.reduce((s,x)=>s+x.ga,0),form:done.map(x=>x.result).join(""),last:done}:null;
 formCache.set(key,{at:Date.now(),data});return data;
}
function poisson(l,k){let p=Math.exp(-l);for(let i=1;i<=k;i++)p*=l/i;return p}
function independentModel(home,away){
 if(!home||!away||home.games<5||away.games<5)return null;
 const hGF=home.gf/home.games,hGA=home.ga/home.games,aGF=away.gf/away.games,aGA=away.ga/away.games;
 // Experimental goals-based model; no xG, lineup or injury adjustment.
 const lh=Math.max(.2,Math.min(3.6,1.45*(hGF/1.3)*(aGA/1.3)));
 const la=Math.max(.2,Math.min(3.6,1.15*(aGF/1.3)*(hGA/1.3)));
 const hp=Array.from({length:8},(_,i)=>poisson(lh,i)),ap=Array.from({length:8},(_,i)=>poisson(la,i));
 let p1=0,px=0,p2=0;for(let i=0;i<8;i++)for(let j=0;j<8;j++){const p=hp[i]*ap[j];if(i>j)p1+=p;else if(i===j)px+=p;else p2+=p}
 const total=p1+px+p2;return {home:Math.round(p1/total*1000)/10,draw:Math.round(px/total*1000)/10,away:Math.round(p2/total*1000)/10,lambdaHome:Math.round(lh*100)/100,lambdaAway:Math.round(la*100)/100,method:"Poisson på senaste 8 ligamatcherna",homeGames:home.games,awayGames:away.games,homeForm:home.form,awayForm:away.form,limitations:["Experimentell målbaserad modell","Ingen xG-, skadeläges- eller startelvadatajustering"]};
}
async function enrichWithModel(matches,leagueKeys){
 const enriched=[...matches];
 await Promise.all(leagueKeys.map(async league=>{
  const subset=enriched.filter(m=>m.leagueCode===league);
  if(!subset.length)return;
  try{
   const teams=await fetchTeamIds(LEAGUES[league].code);
   const find=name=>teams.find(t=>norm(t.displayName)===norm(name)||norm(t.name)===norm(name));
   const pairs=subset.map(m=>({m,h:find(m.home),a:find(m.away)})).filter(x=>x.h&&x.a);
   const ids=[...new Set(pairs.flatMap(x=>[x.h.id,x.a.id]))];
   const forms=await Promise.all(ids.map(async id=>[id,await teamForm(LEAGUES[league].code,id).catch(()=>null)]));
   const byId=new Map(forms);
   for(const x of pairs){x.m.model=independentModel(byId.get(x.h.id),byId.get(x.a.id));}
  }catch(e){for(const m of subset)m.modelError="Formdata kunde inte hämtas från ESPN."}
 }));
 return enriched;
}

function getOdds(event){
 const o=event.competitions?.[0]?.odds?.[0];const m=o?.moneyline;if(!m)return null;
 const h=m.home?.close?.odds??m.home?.open?.odds??null,d=m.draw?.close?.odds??m.draw?.open?.odds??null,a=m.away?.close?.odds??m.away?.open?.odds??null;
 if(h==null&&d==null&&a==null)return null;
 return {provider:o.provider?.displayName||o.provider?.name||"ESPN odds feed",format:"American",home:h==null?null:String(h),draw:d==null?null:String(d),away:a==null?null:String(a),decimal:{home:decimalOdds(h),draw:decimalOdds(d),away:decimalOdds(a)}};
}
async function fetchOddsLeague(key,apiKey){
 const l=LEAGUES[key],url="https://api.the-odds-api.com/v4/sports/"+l.oddsKey+"/odds?regions=se&markets=h2h&oddsFormat=decimal";
 const r=await fetch(url,{headers:{"x-api-key":apiKey,Accept:"application/json"}});
 if(!r.ok){const body=await r.text();throw Error("The Odds API "+l.name+" HTTP "+r.status+": "+body.slice(0,180));}
 const events=await r.json();
 return (Array.isArray(events)?events:[]).map(e=>{
  const oddsProviders=(e.bookmakers||[]).map(b=>{
   const market=(b.markets||[]).find(m=>m.key==="h2h");if(!market)return null;
   const outcomes=market.outcomes||[],find=n=>outcomes.find(o=>String(o.name).toLowerCase()===String(n).toLowerCase())?.price??null;
   return {provider:b.title||b.key,format:"decimal",lastUpdate:market.last_update||b.last_update||null,decimal:{home:find(e.home_team),draw:find("Draw"),away:find(e.away_team)}};
  }).filter(Boolean);
  return {id:e.id,league:l.name,leagueCode:key,home:e.home_team,away:e.away_team,date:e.commence_time||null,status:"Kommande match",state:"pre",odds:oddsProviders[0]||null,oddsProviders,oddsAvailable:oddsProviders.some(o=>o.decimal.home||o.decimal.draw||o.decimal.away),source:"The Odds API"};
 });
}
async function fetchLeague(key,from,to){
 const l=LEAGUES[key],all=[];
 // ESPN's public scoreboard is more reliable with one calendar date per request than a date range.
 const start=new Date(from.slice(0,4)+"-"+from.slice(4,6)+"-"+from.slice(6,8)+"T00:00:00Z");
 const end=new Date(to.slice(0,4)+"-"+to.slice(4,6)+"-"+to.slice(6,8)+"T00:00:00Z");
 for(let day=new Date(start);day<=end;day.setUTCDate(day.getUTCDate()+1)){
  const date=dateKey(day),u="https://site.api.espn.com/apis/site/v2/sports/soccer/"+l.code+"/scoreboard?dates="+date+"&limit=100";
  const r=await fetch(u,{headers:{Accept:"application/json"}});
  if(!r.ok)throw Error(l.name+" HTTP "+r.status);
  const p=await r.json();if(Array.isArray(p.events))all.push(...p.events);
 }
 const unique=[...new Map(all.map(e=>[e.id,e])).values()];
 return unique.map(e=>{
  const c=e.competitions?.[0]||{},ts=c.competitors||[],h=ts.find(x=>x.homeAway==="home")||ts[0]||{},a=ts.find(x=>x.homeAway==="away")||ts[1]||{},odds=getOdds(e),oddsProviders=odds?[odds]:[];
  return {id:e.id,league:l.name,leagueCode:key,home:h.team?.displayName||h.team?.name||"Okänt hemmalag",away:a.team?.displayName||a.team?.name||"Okänt bortalag",date:e.date||c.date||null,status:c.status?.type?.shortDetail||e.status?.type?.shortDetail||"Okänd status",state:c.status?.type?.state||"pre",score:c.status?.type?.completed?(h.score||"0")+"-"+(a.score||"0"):null ,odds,oddsProviders,oddsAvailable:Boolean(odds),source:"ESPN public scoreboard"};
 });
}
export default {async fetch(request,env){
 const u=new URL(request.url);if(request.method==="OPTIONS")return new Response(null,{status:204,headers:CORS});if(request.method!=="GET")return json({ok:false,error:"Endast GET stöds."},405);
 if(u.pathname==="/health")return json({ok:true,service:"BetAnalytikern API",version:"2.3-free",footballSource:env.ODDS_API_KEY?"The Odds API (Swedish bookmaker region)":"ESPN public scoreboard",leagues:Object.keys(LEAGUES),odds:env.ODDS_API_KEY?"Swedish bookmaker odds via The Odds API":"ESPN odds where available",trotting:"not-configured"});
 if(u.pathname==="/football/leagues")return json({ok:true,leagues:Object.entries(LEAGUES).map(([id,v])=>({id,...v}))});
 if(u.pathname==="/football/fixtures"){
  const lp=(u.searchParams.get("league")||"all").toLowerCase(),keys=lp==="all"?Object.keys(LEAGUES):[lp];if(keys.some(k=>!LEAGUES[k]))return json({ok:false,error:"Välj epl, laliga, bundesliga, seriea, ligue1 eller all."},400);
  const start=u.searchParams.get("date")||new Date().toISOString().slice(0,10);if(!/^\d{4}-\d{2}-\d{2}$/.test(start))return json({ok:false,error:"Datum måste anges YYYY-MM-DD."},400);
  const n=Number(u.searchParams.get("days")||7),days=Number.isInteger(n)?Math.min(14,Math.max(1,n)):7,from=new Date(start+"T00:00:00Z");if(!Number.isFinite(from.getTime()))return json({ok:false,error:"Ogiltigt datum."},400);const to=new Date(from.getTime()+(days-1)*86400000);
  if(env.ODDS_API_KEY){
   const results=await Promise.all(keys.map(async k=>{try{return {key:k,matches:await fetchOddsLeague(k,env.ODDS_API_KEY)}}catch(e){return {key:k,error:String(e.message||e),matches:[]}}}));
   let matches=results.flatMap(x=>x.matches).filter(m=>{const t=new Date(m.date);return t>=from&&t<new Date(to.getTime()+86400000)}).sort((a,b)=>new Date(a.date)-new Date(b.date));
   matches=await enrichWithModel(matches,keys);
   return json({ok:true,source:"The Odds API · Swedish bookmaker region",dateFrom:start,days,leagues:keys.map(k=>LEAGUES[k].name),count:matches.length,oddsCount:matches.filter(m=>m.oddsAvailable).length,response:matches,sourceErrors:results.filter(x=>x.error).map(x=>({league:LEAGUES[x.key].name,error:x.error})),quotaNote:"The Odds API free plan has 500 credits/month. One league request with one market and one region normally costs one credit."});
  }
  const results=await Promise.all(keys.map(async k=>{try{return {key:k,matches:await fetchLeague(k,dateKey(from),dateKey(to))}}catch(e){return {key:k,error:String(e.message||e),matches:[]}}}));
  let matches=results.flatMap(x=>x.matches).sort((a,b)=>new Date(a.date)-new Date(b.date));
  matches=await enrichWithModel(matches,keys);
  return json({ok:true,source:"ESPN public scoreboard",dateFrom:start,days,leagues:keys.map(k=>LEAGUES[k].name),count:matches.length,oddsCount:matches.filter(m=>m.oddsAvailable).length,response:matches,sourceErrors:results.filter(x=>x.error).map(x=>({league:LEAGUES[x.key].name,error:x.error})),limitations:["Odds och matchutbud beror på bookmaker-täckning och kan saknas för vissa matcher.","Odds är marknadspriser, inte vinstgarantier."]});
 }
 if(u.pathname==="/trotting/games")return json({ok:false,status:"not-configured",error:"Ingen verifierad kostnadsfri travdatakälla är ansluten."},503);
 return json({ok:false,error:"Endpoint hittades inte.",available:["/health","/football/leagues","/football/fixtures?league=all&days=7","/trotting/games"]},404);
}};