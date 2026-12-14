// BetAnalytikern AI API — free public ESPN scoreboard feed.
// ESPN's public endpoint is undocumented and may change; odds availability varies by event.
const CORS = {"Access-Control-Allow-Origin":"*","Access-Control-Allow-Methods":"GET, OPTIONS","Access-Control-Allow-Headers":"Content-Type"};
const LEAGUES = {
  epl:{code:"eng.1",name:"Premier League"},
  laliga:{code:"esp.1",name:"La Liga"},
  bundesliga:{code:"ger.1",name:"Bundesliga"},
  seriea:{code:"ita.1",name:"Serie A"},
  ligue1:{code:"fra.1",name:"Ligue 1"}
};
function json(data,status=200){return new Response(JSON.stringify(data),{status,headers:{...CORS,"Content-Type":"application/json; charset=utf-8","Cache-Control":"public, max-age=120"}})}
function dateKey(d){return d.toISOString().slice(0,10).replaceAll("-","")}
function decimalOdds(v){if(v==null||v==="")return null;const n=Number(String(v).replace("+",""));if(!Number.isFinite(n)||n===0)return null;return n>0?1+n/100:1+100/Math.abs(n)}
function getOdds(event){
 const o=event.competitions?.[0]?.odds?.[0];const m=o?.moneyline;if(!m)return null;
 const h=m.home?.close?.odds??m.home?.open?.odds??null,d=m.draw?.close?.odds??m.draw?.open?.odds??null,a=m.away?.close?.odds??m.away?.open?.odds??null;
 if(h==null&&d==null&&a==null)return null;
 return {provider:o.provider?.displayName||o.provider?.name||"ESPN odds feed",format:"American",home:h==null?null:String(h),draw:d==null?null:String(d),away:a==null?null:String(a),decimal:{home:decimalOdds(h),draw:decimalOdds(d),away:decimalOdds(a)}};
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
  const c=e.competitions?.[0]||{},ts=c.competitors||[],h=ts.find(x=>x.homeAway==="home")||ts[0]||{},a=ts.find(x=>x.homeAway==="away")||ts[1]||{},oddsProviders=getOdds(e),odds=oddsProviders[0]||null;
  return {id:e.id,league:l.name,leagueCode:key,home:h.team?.displayName||h.team?.name||"Okänt hemmalag",away:a.team?.displayName||a.team?.name||"Okänt bortalag",date:e.date||c.date||null,status:c.status?.type?.shortDetail||e.status?.type?.shortDetail||"Okänd status",state:c.status?.type?.state||"pre",score:c.status?.type?.completed?(h.score||"0")+"-"+(a.score||"0"):null ,odds,oddsProviders,oddsAvailable:Boolean(odds),source:"ESPN public scoreboard"};
 });
}
export default {async fetch(request){
 const u=new URL(request.url);if(request.method==="OPTIONS")return new Response(null,{status:204,headers:CORS});if(request.method!=="GET")return json({ok:false,error:"Endast GET stöds."},405);
 if(u.pathname==="/health")return json({ok:true,service:"BetAnalytikern API",version:"2.2-free",footballSource:"ESPN public scoreboard",leagues:Object.keys(LEAGUES),odds:"Only where ESPN provides bookmaker lines",trotting:"not-configured"});
 if(u.pathname==="/football/leagues")return json({ok:true,leagues:Object.entries(LEAGUES).map(([id,v])=>({id,...v}))});
 if(u.pathname==="/football/fixtures"){
  const lp=(u.searchParams.get("league")||"all").toLowerCase(),keys=lp==="all"?Object.keys(LEAGUES):[lp];if(keys.some(k=>!LEAGUES[k]))return json({ok:false,error:"Välj epl, laliga, bundesliga, seriea, ligue1 eller all."},400);
  const start=u.searchParams.get("date")||new Date().toISOString().slice(0,10);if(!/^\d{4}-\d{2}-\d{2}$/.test(start))return json({ok:false,error:"Datum måste anges YYYY-MM-DD."},400);
  const n=Number(u.searchParams.get("days")||7),days=Number.isInteger(n)?Math.min(14,Math.max(1,n)):7,from=new Date(start+"T00:00:00Z");if(!Number.isFinite(from.getTime()))return json({ok:false,error:"Ogiltigt datum."},400);const to=new Date(from.getTime()+(days-1)*86400000);
  const results=await Promise.all(keys.map(async k=>{try{return {key:k,matches:await fetchLeague(k,dateKey(from),dateKey(to))}}catch(e){return {key:k,error:String(e.message||e),matches:[]}}}));
  const matches=results.flatMap(x=>x.matches).sort((a,b)=>new Date(a.date)-new Date(b.date));
  return json({ok:true,source:"ESPN public scoreboard",dateFrom:start,days,leagues:keys.map(k=>LEAGUES[k].name),count:matches.length,oddsCount:matches.filter(m=>m.oddsAvailable).length,response:matches,sourceErrors:results.filter(x=>x.error).map(x=>({league:LEAGUES[x.key].name,error:x.error})),limitations:["ESPN:s publika, odokumenterade datakälla kan ändras.","Odds finns endast där ESPN returnerar bookmakerdata; full täckning garanteras inte.","Oddsleverantör kan vara USA-baserad och priserna behöver inte motsvara svenska spelbolag."]});
 }
 if(u.pathname==="/trotting/games")return json({ok:false,status:"not-configured",error:"Ingen verifierad kostnadsfri travdatakälla är ansluten."},503);
 return json({ok:false,error:"Endpoint hittades inte.",available:["/health","/football/leagues","/football/fixtures?league=all&days=7","/trotting/games"]},404);
}};