// BetAnalytikern AI API — verified public fixtures + optional paid odds and Nordic trotting data.
// Secrets (Cloudflare Worker): ODDS_API_KEY (optional), TRAVMASKINEN_API_KEY (optional).
const CORS={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Methods":"GET, OPTIONS","Access-Control-Allow-Headers":"Content-Type"};
const LEAGUES={epl:{code:"eng.1",name:"Premier League",oddsKey:"soccer_epl"},laliga:{code:"esp.1",name:"La Liga",oddsKey:"soccer_spain_la_liga"},bundesliga:{code:"ger.1",name:"Bundesliga",oddsKey:"soccer_germany_bundesliga"},seriea:{code:"ita.1",name:"Serie A",oddsKey:"soccer_italy_serie_a"},ligue1:{code:"fra.1",name:"Ligue 1",oddsKey:"soccer_france_ligue_one"}};
const API="https://site.api.espn.com/apis/site/v2/sports/soccer/";
const TROTTING="https://api.travmaskinen.se/api/v1/data/";
function json(data,status=200){return new Response(JSON.stringify(data),{status,headers:{...CORS,"Content-Type":"application/json; charset=utf-8","Cache-Control":"public, max-age=90"}})}
function dateKey(d){return d.toISOString().slice(0,10).replaceAll("-","")}
function norm(s){return String(s||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]/g,"")}
function americanToDecimal(v){if(v==null||v==="")return null;const n=Number(String(v).replace("+",""));if(!Number.isFinite(n)||n===0)return null;return n>0?1+n/100:1+100/Math.abs(n)}
async function getJson(url,headers={}){const r=await fetch(url,{headers:{Accept:"application/json",...headers}});if(!r.ok)throw Error("HTTP "+r.status+" från datakällan");return r.json()}
const formCache=new Map();
async function fetchTeamIds(league){const d=await getJson(API+league+"/teams"),teams=d.sports?.[0]?.leagues?.[0]?.teams||d.teams||[];return teams.map(x=>x.team||x).filter(t=>t.id&&t.displayName)}
async function teamForm(league,id){
 const key=league+":"+id,hit=formCache.get(key);if(hit&&Date.now()-hit.at<15*60*1000)return hit.data;
 const d=await getJson(API+league+"/teams/"+id+"/schedule"),events=d.events||d.schedule||[];
 const done=events.map(e=>{const c=e.competitions?.[0]||{},ts=c.competitors||[];if(!(c.status?.type?.completed||e.status?.type?.completed||c.status?.type?.state==="post"||e.status?.type?.state==="post"))return null;const me=ts.find(x=>String(x.team?.id)===String(id)),opp=ts.find(x=>String(x.team?.id)!==String(id));if(!me||!opp)return null;const gf=Number(me.score),ga=Number(opp.score);if(!Number.isFinite(gf)||!Number.isFinite(ga))return null;return {date:e.date||c.date||null,gf,ga,home:me.homeAway==="home",result:gf>ga?"V":gf===ga?"O":"F"};}).filter(Boolean).sort((a,b)=>new Date(b.date)-new Date(a.date)).slice(0,8);
 const data=done.length>=5?{games:done.length,gf:done.reduce((s,x)=>s+x.gf,0),ga:done.reduce((s,x)=>s+x.ga,0),form:done.map(x=>x.result).join(""),last:done}:null;formCache.set(key,{at:Date.now(),data});return data;
}
function poisson(l,k){let p=Math.exp(-l);for(let i=1;i<=k;i++)p*=l/i;return p}
function weightedRate(games,key){let total=0,weight=0;games.forEach((g,i)=>{const w=Math.pow(.86,i);total+=g[key]*w;weight+=w});return weight?total/weight:0}
function splitRate(team,venue,key,fallback){
 const sample=team.last.filter(g=>g.home===venue);
 return {value:sample.length>=3?weightedRate(sample,key):fallback.value,n:sample.length,usedVenue:sample.length>=3};
}
function modelFromForm(home,away){
 if(!home||!away||home.games<5||away.games<5)return null;
 const hAllGF=weightedRate(home.last,"gf"),hAllGA=weightedRate(home.last,"ga"),aAllGF=weightedRate(away.last,"gf"),aAllGA=weightedRate(away.last,"ga");
 const hGF=splitRate(home,true,"gf",{value:hAllGF}),hGA=splitRate(home,true,"ga",{value:hAllGA});
 const aGF=splitRate(away,false,"gf",{value:aAllGF}),aGA=splitRate(away,false,"ga",{value:aAllGA});
 const lh=Math.max(.15,Math.min(3.8,1.42*(hGF.value/1.30)*(aGA.value/1.30))),la=Math.max(.15,Math.min(3.8,1.12*(aGF.value/1.30)*(hGA.value/1.30)));
 const hp=Array.from({length:10},(_,i)=>poisson(lh,i)),ap=Array.from({length:10},(_,i)=>poisson(la,i));let p1=0,px=0,p2=0;
 for(let i=0;i<10;i++)for(let j=0;j<10;j++){const p=hp[i]*ap[j];if(i>j)p1+=p;else if(i===j)px+=p;else p2+=p}
 const total=p1+px+p2,homeP=p1/total,drawP=px/total,awayP=p2/total;
 const reasons=[];
 reasons.push(hGF.usedVenue?"Hemmalagets målproduktion bygger på dess senaste hemmamatcher.":"För få hemmamatcher i urvalet – hemmalagets totala form används i stället.");
 reasons.push(aGF.usedVenue?"Bortalagets målproduktion bygger på dess senaste bortamatcher.":"För få bortamatcher i urvalet – bortalagets totala form används i stället.");
 if(hGF.value>aGF.value)reasons.push("Hemmalaget har högre viktad målproduktion i relevant urval.");else if(aGF.value>hGF.value)reasons.push("Bortalaget har högre viktad målproduktion i relevant urval.");
 if(hGA.value<aGA.value)reasons.push("Hemmalaget släpper in färre mål i sitt relevanta urval.");else if(aGA.value<hGA.value)reasons.push("Bortalaget släpper in färre mål i sitt relevanta urval.");
 reasons.push("Hemmaplansfaktorn ingår i beräkningen av förväntade mål.");
 const margin=Math.max(homeP,drawP,awayP),confidence=margin>=.58?"Relativt tydlig modellfavorit":margin>=.45?"Måttlig modellfördel":"Öppet utfall – ingen tydlig modellfavorit";
 return {home:Math.round(homeP*1000)/10,draw:Math.round(drawP*1000)/10,away:Math.round(awayP*1000)/10,lambdaHome:+lh.toFixed(2),lambdaAway:+la.toFixed(2),method:"Viktad Poissonmodell med hemma-/bortasplit där urvalet räcker",confidence,homeGames:home.games,awayGames:away.games,homeForm:home.form,awayForm:away.form,homeVenueGames:hGF.n,awayVenueGames:aGF.n,homeVenueSplit:hGF.usedVenue,awayVenueSplit:aGF.usedVenue,homeGoalsFor:+hGF.value.toFixed(2),homeGoalsAgainst:+hGA.value.toFixed(2),awayGoalsFor:+aGF.value.toFixed(2),awayGoalsAgainst:+aGA.value.toFixed(2),reasons,limitations:["Modellen använder målresultat, inte xG eller avancerade prestationsmått.","Startelvor, skador, avstängningar och väder ingår inte.","Sannolikheterna är inte kalibrerade som garanterade spelchanser; jämför med marknaden och följ upp historiskt."]};
}
async function enrich(matches,leagueKeys){
 await Promise.all(leagueKeys.map(async key=>{const subset=matches.filter(m=>m.leagueCode===key);if(!subset.length)return;try{const teams=await fetchTeamIds(LEAGUES[key].code),find=n=>teams.find(t=>norm(t.displayName)===norm(n)||norm(t.name)===norm(n)),pairs=subset.map(m=>({m,h:find(m.home),a:find(m.away)})).filter(x=>x.h&&x.a),ids=[...new Set(pairs.flatMap(x=>[x.h.id,x.a.id]))],rows=await Promise.all(ids.map(async id=>[id,await teamForm(LEAGUES[key].code,id).catch(()=>null)])),map=new Map(rows);for(const x of pairs)x.m.model=modelFromForm(map.get(x.h.id),map.get(x.a.id));}catch(e){subset.forEach(m=>m.modelError="Lagform kunde inte hämtas från ESPN.");}}));return matches;
}
async function espnFixtures(key,from,to){
 const l=LEAGUES[key],all=[],start=new Date(from+"T00:00:00Z"),end=new Date(to+"T00:00:00Z");
 for(let day=new Date(start);day<=end;day.setUTCDate(day.getUTCDate()+1)){const d=dateKey(day),p=await getJson(API+l.code+"/scoreboard?dates="+d+"&limit=100");if(Array.isArray(p.events))all.push(...p.events)}
 return [...new Map(all.map(e=>[e.id,e])).values()].map(e=>{const c=e.competitions?.[0]||{},ts=c.competitors||[],h=ts.find(x=>x.homeAway==="home")||ts[0]||{},a=ts.find(x=>x.homeAway==="away")||ts[1]||{};return {id:e.id,league:l.name,leagueCode:key,home:h.team?.displayName||h.team?.name||"Okänt hemmalag",away:a.team?.displayName||a.team?.name||"Okänt bortalag",date:e.date||c.date||null,status:c.status?.type?.shortDetail||e.status?.type?.shortDetail||"Okänd status",state:c.status?.type?.state||"pre",score:c.status?.type?.completed?(h.score||"0")+"-"+(a.score||"0"):null,odds:null,oddsProviders:[],oddsAvailable:false,source:"ESPN"}});
}
async function attachOdds(matches,keys,apiKey){
 const byTeamDate=new Map();for(const m of matches)byTeamDate.set(norm(m.home)+"|"+norm(m.away)+"|"+new Date(m.date).toISOString().slice(0,10),m);
 const results=await Promise.all(keys.map(async key=>{try{const l=LEAGUES[key],url="https://api.the-odds-api.com/v4/sports/"+l.oddsKey+"/odds?regions=eu&markets=h2h&oddsFormat=decimal",events=await getJson(url,{"x-api-key":apiKey});return Array.isArray(events)?events:[]}catch(e){return []}}));
 for(const e of results.flat()){const key=norm(e.home_team)+"|"+norm(e.away_team)+"|"+new Date(e.commence_time).toISOString().slice(0,10),m=byTeamDate.get(key);if(!m)continue;const providers=(e.bookmakers||[]).map(b=>{const market=(b.markets||[]).find(x=>x.key==="h2h");if(!market)return null;const find=n=>market.outcomes?.find(o=>String(o.name).toLowerCase()===String(n).toLowerCase())?.price??null;return {provider:b.title||b.key,format:"decimal",lastUpdate:market.last_update||b.last_update||null,decimal:{home:find(e.home_team),draw:find("Draw"),away:find(e.away_team)}}}).filter(Boolean);if(providers.length){m.oddsProviders=providers;m.odds=providers[0];m.oddsAvailable=true;m.oddsSource="The Odds API";}}
}
function normalizeTrottingGame(g){
 const legs=g.legs||g.races||g.events||[];
 const races=legs.map((leg,i)=>{
  const starters=leg.starters||leg.horses||leg.runners||[];
  const horses=starters.map(h=>({
   number:h.number||h.start_number||null,
   name:h.horse||h.name||"Okänd häst",
   driver:h.driver||h.driver_name||null,
   trainer:h.trainer||h.trainer_name||null,
   poolPct:h.pool_pct??h.pool_share_pct??null,
   winProbability:h.pool_blend_prob??h.win_probability??null,
   impliedOdds:h.implied_odds??null,
   value:h.value??null,
   scratched:Boolean(h.scratched),
   form:h.form||h.recent_results||null
  }));
  return {
   number:leg.leg_number||leg.number||i+1,
   name:leg.name||("Avdelning "+(leg.leg_number||i+1)),
   startTime:leg.start_time||null,
   horses
  };
 });
 return {
  ...g,
  name:g.name||g.game_name||g.type||g.game_type||"Travomgång",
  type:g.type||g.game_type||"",
  date:g.date||g.start_time||g.first_start||null,
  track:g.track||g.venue||g.track_name||null,
  races,
  source:"Travmaskinen API"
 };
}
async function fetchTrotting(days,key){
 const headers={"X-API-Key":key},listing=await getJson(TROTTING+"games?days="+days,headers),games=listing.games||listing.data||listing.response||[];
 const detailed=await Promise.all(games.map(async g=>{const id=g.game_id||g.id;if(!id)return normalizeTrottingGame(g);try{return normalizeTrottingGame(await getJson(TROTTING+"games/"+encodeURIComponent(id),headers))}catch(e){return {...normalizeTrottingGame(g),detailError:e.message}}}));
 return detailed;
}
export default {async fetch(request,env){
 const u=new URL(request.url);if(request.method==="OPTIONS")return new Response(null,{status:204,headers:CORS});if(request.method!=="GET")return json({ok:false,error:"Endast GET stöds."},405);
 try{
 if(u.pathname==="/health")return json({ok:true,service:"BetAnalytikern API",version:"3.1",footballSource:"ESPN fixtures + optional odds",leagues:Object.keys(LEAGUES),odds:env.ODDS_API_KEY?"Aktiverat":"Inte anslutet – odds kan saknas",trotting:env.TRAVMASKINEN_API_KEY?"Travmaskinen ansluten":"Kräver TRAVMASKINEN_API_KEY och aktiv API-åtkomst",analysis:"Viktad Poissonmodell med förklaringar"});
 if(u.pathname==="/football/leagues")return json({ok:true,leagues:Object.entries(LEAGUES).map(([id,v])=>({id,...v}))});
 if(u.pathname==="/football/fixtures"){
  const lp=(u.searchParams.get("league")||"all").toLowerCase(),keys=lp==="all"?Object.keys(LEAGUES):[lp];if(keys.some(k=>!LEAGUES[k]))return json({ok:false,error:"Ogiltig liga."},400);
  const start=u.searchParams.get("date")||new Date().toISOString().slice(0,10);if(!/^\d{4}-\d{2}-\d{2}$/.test(start))return json({ok:false,error:"Datum måste anges YYYY-MM-DD."},400);
  const n=Number(u.searchParams.get("days")||7),days=Number.isInteger(n)?Math.min(14,Math.max(1,n)):7,from=new Date(start+"T00:00:00Z");if(!Number.isFinite(from.getTime()))return json({ok:false,error:"Ogiltigt datum."},400);const to=new Date(from.getTime()+(days-1)*86400000).toISOString().slice(0,10);
  const results=await Promise.all(keys.map(async k=>{try{return await espnFixtures(k,start,to)}catch(e){return [{_sourceError:LEAGUES[k].name+": "+e.message}]}})),errors=results.flat().filter(x=>x._sourceError).map(x=>x._sourceError),matches=results.flat().filter(x=>!x._sourceError).sort((a,b)=>new Date(a.date)-new Date(b.date));
  if(env.ODDS_API_KEY)await attachOdds(matches,keys,env.ODDS_API_KEY);
  await enrich(matches,keys);
  return json({ok:true,source:"ESPN"+(env.ODDS_API_KEY?" + The Odds API":"") ,dateFrom:start,days,leagues:keys.map(k=>LEAGUES[k].name),count:matches.length,oddsCount:matches.filter(m=>m.oddsAvailable).length,response:matches,sourceErrors:errors,notes:["Marknadsodds och modellens sannolikheter redovisas separat.","Modellen använder viktad målform från upp till åtta senaste ligamatcher.","Ingen liveinformation om skador eller bekräftade startelvor ingår."]});
 }
 if(u.pathname==="/trotting/games"){
  if(!env.TRAVMASKINEN_API_KEY)return json({ok:false,status:"not-configured",error:"Travdatakällan är inte ansluten. Lägg till TRAVMASKINEN_API_KEY i Cloudflare Worker Secrets och se till att API-nyckeln har aktiv åtkomst."},503);
  const n=Number(u.searchParams.get("days")||7),days=Number.isInteger(n)?Math.min(14,Math.max(1,n)):7,games=await fetchTrotting(days,env.TRAVMASKINEN_API_KEY);return json({ok:true,source:"Travmaskinen API",count:games.length,games,notes:["Vinstsannolikheter och poolandelar är leverantörens modell-/marknadsdata.","Kontrollera strykningar och sena ändringar före spel."]});
 }
 return json({ok:false,error:"Endpoint hittades inte.",available:["/health","/football/leagues","/football/fixtures?league=all&days=7","/trotting/games?days=7"]},404);
 }catch(e){return json({ok:false,error:String(e.message||e)},502)}
 }};
