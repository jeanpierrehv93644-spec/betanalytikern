// BetAnalytikern AI API — verified public fixtures + optional paid odds and Nordic trotting data.
// Secrets (Cloudflare Worker): ODDS_API_KEY (optional), ATG Racinginfo (public, unofficial; no key).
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
const ATG="https://www.atg.se/services/racinginfo/v1/api/";
const GAME_TYPES=new Set(["V85","V75","V86","V64","V65","V5","V4"]);
async function atgJson(path){
 const r=await fetch(ATG+path,{headers:{Accept:"application/json","User-Agent":"BetAnalytikern/1.0 contact: betanalytikern"}});
 if(!r.ok)throw Error("ATG svarade HTTP "+r.status+" på "+path);
 return r.json();
}
function collectAtgGames(calendar){
 const found=new Map(),types=GAME_TYPES;
 const add=(type,item,keyHint)=>{
  const t=String(type||item?.type||item?.gameType||item?.game_type||"").toUpperCase();
  if(!types.has(t))return;
  const rawId=(typeof item==="string"?item:null)||item?.id||item?.gameId||item?.game_id||item?.game?.id||keyHint;
  if(rawId==null)return;
  const id=String(rawId);
  if(!id.startsWith(t+"_")&&!/^\d+$/.test(id))return;
  found.set(id,{...(item&&typeof item==="object"?item:{}),id,type:t});
 };
 const walk=(node,inheritedType="",keyHint="")=>{
  if(typeof node==="string"){
   const type=String(inheritedType||"").toUpperCase();
   if(types.has(type))add(type,node,keyHint);
   return;
  }
  if(Array.isArray(node)){
   for(const value of node)walk(value,inheritedType,"");
   return;
  }
  if(!node||typeof node!=="object")return;
  const ownType=String(node.type||node.gameType||node.game_type||inheritedType||"").toUpperCase();
  const keyType=types.has(String(keyHint).toUpperCase())?String(keyHint).toUpperCase():ownType;
  const directId=node.id||node.gameId||node.game_id||node.game?.id;
  if(types.has(keyType)&&directId!=null)add(keyType,node);
  for(const [key,value] of Object.entries(node)){
   const upper=key.toUpperCase();
   if(types.has(upper)){
    walk(value,upper,"");
   }else if(types.has(keyType)&&/^[A-Z0-9]+_\d{4}-\d{2}-\d{2}_/.test(key)){
    add(keyType,value,key);
   }else if(types.has(keyType)&&/^\d+$/.test(key)&&value&&typeof value==="object"){
    add(keyType,value,key);
   }else{
    walk(value,keyType,key);
   }
  }
 };
 walk(calendar.games||{});
 return [...found.values()];
}
function atgHorse(s){
 const h=s.horse||{},driver=s.driver||{},trainer=s.trainer||{},result=s.result||{};
 const pct=s.pools?.V85?.betDistribution??s.pools?.V75?.betDistribution??s.pools?.V86?.betDistribution??s.betDistribution??null;
 const records=(s.results?.records||s.horse?.results?.records||[]).slice(0,8);
 const parsed=records.map(x=>{
  const raw=x.place??x.position??x.result,txt=String(raw??"").trim().toLowerCase();
  const n=Number(txt.replace(/[^0-9]/g,""));
  const gallop=Boolean(x.galloped||x.disqualified||["g","d","dg","disk","galopp"].includes(txt)||/^(g|d|dg)/.test(txt));
  return {place:Number.isFinite(n)&&n>=1&&n<=30?n:null,gallop,date:x.date||x.startDate||x.raceDate||null,distance:Number(x.distance)||null,track:x.track?.name||x.trackName||x.track||null,driver:x.driver?.name||x.driverName||null};
 });
 const valid=parsed.filter(x=>x.place!==null),weights=valid.map((x,i)=>Math.pow(.78,parsed.indexOf(x)));
 const points=p=>p===1?100:p===2?86:p===3?76:p===4?68:p===5?61:p===6?55:p===7?49:p===8?44:p<=10?36:p<=12?29:20;
 const weightSum=weights.reduce((a,b)=>a+b,0);
 const weightedScore=weightSum?valid.reduce((sum,x,i)=>sum+points(x.place)*weights[i],0)/weightSum:null;
 const gallops=parsed.filter(x=>x.gallop).length,wins=valid.filter(x=>x.place===1).length,top3=valid.filter(x=>x.place<=3).length;
 const avg=valid.length?valid.reduce((a,x)=>a+x.place,0)/valid.length:null;
 const recent=valid.slice(0,3),older=valid.slice(3,6);
 const recentAvg=recent.length?recent.reduce((a,x)=>a+x.place,0)/recent.length:null,olderAvg=older.length?older.reduce((a,x)=>a+x.place,0)/older.length:null;
 const trend=recentAvg==null||olderAvg==null?null:+(olderAvg-recentAvg).toFixed(2);
 const formIndex=weightedScore==null?null:Math.max(0,Math.min(100,Math.round(weightedScore-gallops*5)));
 const dist=s.distance??s.raceDistance??null;
 const sameDistance=dist?parsed.filter(x=>x.distance===Number(dist)&&x.place!==null):[];
 return {number:s.startNumber??s.number??s.postPosition??null,name:h.name||s.horseName||s.name||"Okänd häst",driver:[driver.firstName,driver.lastName].filter(Boolean).join(" ")||driver.shortName||s.driverName||null,trainer:[trainer.firstName,trainer.lastName].filter(Boolean).join(" ")||trainer.shortName||s.trainerName||null,poolPct:pct==null?null:Number(pct)>100?Number(pct)/100:Number(pct),winProbability:null,impliedOdds:result.finalOdds??s.finalOdds??s.odds??null,value:null,scratched:Boolean(result.scratched||s.scratched),form:parsed.slice(0,5).map(x=>x.place??(x.gallop?"g":"—")).join("-")||null,formSample:valid.length,formAveragePlace:avg==null?null:+avg.toFixed(2),formWins:wins,formTop3:top3,formGallops:gallops,formWinRate:valid.length?Math.round(wins/valid.length*100):null,formTop3Rate:valid.length?Math.round(top3/valid.length*100):null,formIndex,formTrend:trend,formRecentAverage:recentAvg==null?null:+recentAvg.toFixed(2),sameDistanceStarts:sameDistance.length,sameDistanceTop3:sameDistance.filter(x=>x.place<=3).length,horseId:h.id||null,record:h.record?.time||null,money:h.money??null};
}
const raceHistoryCache=new Map();
async function enrichAtgRace(race){
 const starts=race.starts||race.starters||race.horses||[];
 if(starts.length&&starts.every(s=>(s.results?.records||s.horse?.results?.records||[]).length))return race;
 const raceId=race.id||race.raceId||race.race_id;
 if(!raceId)return race;
 const cached=raceHistoryCache.get(String(raceId));
 if(cached&&Date.now()-cached.at<30*60*1000)return cached.data;
 try{
  const data=await atgJson("races/"+encodeURIComponent(raceId)+"/extended");
  const enriched={...race,...data,starts:data.starts||race.starts||race.starters||race.horses||[]};
  raceHistoryCache.set(String(raceId),{at:Date.now(),data:enriched});
  return enriched;
 }catch(e){
  raceHistoryCache.set(String(raceId),{at:Date.now(),data:race});
  return {...race,historyError:e.message};
 }
}
async function normalizeAtgGame(g,day){
 const legs=g.races||g.legs||[];
 const expanded=await Promise.all(legs.map(enrichAtgRace));
 const races=expanded.map((race,i)=>{
  const starts=race.starts||race.starters||race.horses||[];
  const horses=starts.map(s=>atgHorse({...s,distance:race.distance??race.raceDistance})),eligible=horses.filter(h=>!h.scratched&&h.formSample>=3&&h.formIndex!=null);
  const ranked=[...eligible].sort((a,b)=>b.formIndex-a.formIndex),rankMap=new Map(ranked.map((h,index)=>[String(h.number),index+1]));
  const withModel=eligible.filter(h=>h.formIndex!=null),formRaw=withModel.map(h=>Math.exp((h.formIndex-75)/18)),formSum=formRaw.reduce((a,b)=>a+b,0);
  const marketRaw=withModel.map(h=>Math.max(0,Number(h.poolPct)||0)),marketSum=marketRaw.reduce((a,b)=>a+b,0);
  withModel.forEach((h,i)=>{
   const formProb=formSum?formRaw[i]/formSum:null,marketProb=marketSum?marketRaw[i]/marketSum:null;
   h.formModelProbability=formProb==null?null:+(formProb*100).toFixed(1);
   h.marketShareProbability=marketProb==null?null:+(marketProb*100).toFixed(1);
   h.estimatedWinProbability=formProb==null?null:+((marketProb==null?formProb:formProb*.5+marketProb*.5)*100).toFixed(1);
   h.valueEdge=marketProb==null||formProb==null?null:+((formProb-marketProb)*100).toFixed(1);
   h.probabilityMethod=marketProb==null?"Experimentell formbaserad softmax, ej kalibrerad":"50% formmodell och 50% normaliserad streckandel, ej kalibrerad";
   h.probabilityConfidence=h.formSample>=6?"Låg–medel": "Låg";
  });
  const probabilityRank=new Map([...withModel].sort((a,b)=>(b.estimatedWinProbability||0)-(a.estimatedWinProbability||0)).map((h,i)=>[String(h.number),i+1]));
  for(const horse of horses){const rank=rankMap.get(String(horse.number));horse.formRank=rank||null;horse.probabilityRank=probabilityRank.get(String(horse.number))||null;horse.formSignal=rank?(rank===1?"Högst formindex i avdelningen":rank<=3?"Topp 3 i avdelningens formindex":"Lägre formindex i avdelningen"):null;horse.analysisBasis=horse.formSample>=3?"Viktad resultatform, senaste starter väger tyngre":"Otillräcklig historisk resultatform";}
  return {id:race.id||race.raceId||null,number:race.number||i+1,name:race.name||("Avdelning "+(race.number||i+1)),startTime:race.startTime||race.scheduledStartTime||null,distance:race.distance??null,startMethod:race.startMethod||null,track:race.track?.name||null,trackCondition:race.track?.condition||null,historyError:race.historyError||null,horses};
 });
 const firstRace=expanded[0]||{};
 const horseCount=races.reduce((sum,r)=>sum+r.horses.length,0),rankedCount=races.reduce((sum,r)=>sum+r.horses.filter(h=>h.formRank).length,0),historyErrors=races.filter(r=>r.historyError).length;
 return {...g,id:g.id||g.gameId||null,name:g.name||g.type||g.gameType||"Travomgång",type:g.type||g.gameType||"",date:g.date||firstRace.date||day,track:firstRace.track?.name||g.track?.name||g.track||null,races,analysis:{horseCount,rankedCount,historyErrors,coverage:horseCount?Math.round(rankedCount/horseCount*100):0,method:"Formindex plus experimentell sannolikhetsfördelning; ej kalibrerad mot historiska lopp och får inte tolkas som säker vinstchans."},source:"ATG Racinginfo"};
}
async function fetchAtgTrotting(days,gameType){
 const today=new Date(),dates=[];
 for(let i=0;i<days;i++){const d=new Date(today);d.setUTCDate(d.getUTCDate()+i);dates.push(d.toISOString().slice(0,10));}
 const settled=await Promise.allSettled(dates.map(async day=>({day,data:await atgJson("calendar/day/"+day)})));
 const calendars=settled.filter(x=>x.status==="fulfilled").map(x=>x.value);
 const ids=new Map(),debug={calendarDays:dates.length,calendarSuccess:calendars.length,calendarErrors:settled.filter(x=>x.status==="rejected").length,calendarGameKeys:[],discoveredTypes:{}};
 for(const {day,data} of calendars){
  if(data.games&&typeof data.games==="object")debug.calendarGameKeys.push(...Object.keys(data.games));
  for(const g of collectAtgGames(data)){
   debug.discoveredTypes[g.type]=(debug.discoveredTypes[g.type]||0)+1;
   if(!gameType||g.type===gameType)ids.set(g.id,{...g,day});
  }
 }
 const settledGames=await Promise.allSettled([...ids.values()].map(async item=>{
  const detail=await atgJson("games/"+encodeURIComponent(item.id));
  return normalizeAtgGame({...detail,id:item.id,type:item.type},item.day);
 }));
 const rows=await Promise.all(settledGames.filter(x=>x.status==="fulfilled").map(x=>x.value));
 debug.gameDetailsFailed=settledGames.filter(x=>x.status==="rejected").length;
 debug.gameIdsMatched=ids.size;
 return {games:rows.sort((a,b)=>new Date(a.date)-new Date(b.date)),debug};
}

async function fetchAtgBacktest(days,gameType){
 const dates=[];
 for(let i=1;i<=days;i++){const d=new Date();d.setUTCDate(d.getUTCDate()-i);dates.push(d.toISOString().slice(0,10));}
 const calendarRows=[];
 for(let i=0;i<dates.length;i+=5){
  const batch=await Promise.allSettled(dates.slice(i,i+5).map(async day=>({day,data:await atgJson("calendar/day/"+day)})));
  calendarRows.push(...batch.filter(x=>x.status==="fulfilled").map(x=>x.value));
 }
 const ids=new Map();
 for(const {day,data} of calendarRows)for(const g of collectAtgGames(data)){
  if(g.type===gameType&&(!g.status||String(g.status).toLowerCase()==="results"))ids.set(g.id,{...g,day});
 }
 const selected=[...ids.values()].slice(0,20),gameRows=[];
 for(let i=0;i<selected.length;i+=3){
  const batch=await Promise.allSettled(selected.slice(i,i+3).map(async item=>({item,data:await atgJson("games/"+encodeURIComponent(item.id))})));
  gameRows.push(...batch.filter(x=>x.status==="fulfilled").map(x=>x.value));
 }
 const raceRows=[],raceShapeDiagnostics=[];
 for(const {item,data} of gameRows){
  const game=data.game||data.data?.game||data;
  const races=game.races||game.legs||game.events||data.races||data.legs||data.events||[];
  raceShapeDiagnostics.push({gameId:item.id,topKeys:Object.keys(data||{}).slice(0,20),raceCount:Array.isArray(races)?races.length:0});
  if(Array.isArray(races))for(const race of races)raceRows.push({gameId:item.id,date:item.day,race});
 }
 const results=[],skipped={noStarters:0,noHistory:0,noResults:0,lowCoverage:0,noWinner:0},marketRows=[];
 for(let i=0;i<raceRows.length;i+=4){
  const batch=await Promise.allSettled(raceRows.slice(i,i+4).map(async row=>{
   const raceId=row.race.id||row.race.raceId;
   const race=raceId?await atgJson("races/"+encodeURIComponent(raceId)+"/extended"):row.race;
   const starts=race.starts||race.starters||race.horses||row.race.starts||[];
   if(!starts.length)return {skip:"noStarters"};
   const active=starts.filter(s=>!(s.result?.scratched||s.scratched));
   const horses=active.map(s=>{
    const raw=s.result?.place??s.result?.finishOrder??s.result?.position??s.place??s.finishOrder??s.position;
    const actualPlace=Number(raw);
    return {...atgHorse({...s,distance:race.distance??race.raceDistance}),actualPlace:Number.isFinite(actualPlace)&&actualPlace>0?actualPlace:null};
   });
   const eligible=horses.filter(h=>h.formSample>=3&&h.formIndex!=null&&h.actualPlace!=null);
   if(!eligible.length)return {skip:horses.some(h=>h.actualPlace!=null)?"noHistory":"noResults"};
   if(eligible.length/Math.max(1,horses.length)<.8)return {skip:"lowCoverage"};
   const formRaw=eligible.map(h=>Math.exp((h.formIndex-75)/18)),formSum=formRaw.reduce((x,y)=>x+y,0);
   const marketEligible=eligible.filter(h=>h.poolPct!=null&&h.poolPct>0);
   const marketCoverage=marketEligible.length/eligible.length;
   const marketSum=marketEligible.reduce((sum,h)=>sum+h.poolPct,0);
   const hasMarket=marketCoverage>=.8&&marketSum>0;
   eligible.forEach((h,j)=>{
    const formP=formRaw[j]/formSum;
    const marketP=hasMarket?(h.poolPct||0)/marketSum:null;
    h.p=hasMarket?formP*.5+marketP*.5:formP;
   });
   const predicted=[...eligible].sort((x,y)=>y.p-x.p),winner=eligible.find(h=>h.actualPlace===1);
   if(!winner)return {skip:"noWinner"};
   const modelPick=predicted[0],top3=new Set(eligible.filter(h=>h.actualPlace<=3));
   const brier=eligible.reduce((sum,h)=>sum+Math.pow(h.p-(h.actualPlace===1?1:0),2),0);
   let marketPick=null;
   if(hasMarket)marketPick=[...marketEligible].sort((x,y)=>y.poolPct-x.poolPct)[0];
   return {gameId:row.gameId,date:row.date,track:race.track?.name||null,race:race.number||race.name||null,field:eligible.length,modelBasis:hasMarket?"50% form + 50% streck":"Endast formdata",predictedWinner:modelPick.name,predictedPlace:modelPick.actualPlace,marketFavorite:marketPick?.name||null,marketFavoritePlace:marketPick?.actualPlace||null,modelTop3:top3.has(modelPick),marketTop3:marketPick?top3.has(marketPick):null,modelWin:modelPick.actualPlace===1,marketWin:marketPick?marketPick.actualPlace===1:null,hasMarket,brier:+(brier/eligible.length).toFixed(4)};
  }));
  for(const x of batch)if(x.status==="fulfilled"){if(x.value?.skip)skipped[x.value.skip]++;else if(x.value){results.push(x.value);if(x.value.hasMarket)marketRows.push(x.value)}}else skipped.noResults++;
 }
 const n=results.length,m=marketRows.length,avg=(rows,k)=>rows.length?+(rows.reduce((s,x)=>s+(x[k]?1:0),0)/rows.length*100).toFixed(1):null;
 return {ok:true,source:"ATG Racinginfo historiska resultat",type:gameType,lookbackDays:days,gamesFound:ids.size,gamesChecked:gameRows.length,gameDetailFailures:selected.length-gameRows.length,racesChecked:raceRows.length,raceShapeDiagnostics,validRaces:n,marketComparableRaces:m,modelWinRate:avg(results,"modelWin"),marketFavoriteWinRate:avg(marketRows,"marketWin"),modelTop3Rate:avg(results,"modelTop3"),marketFavoriteTop3Rate:avg(marketRows,"marketTop3"),meanBrier:n?+(results.reduce((s,x)=>s+x.brier,0)/n).toFixed(4):null,coverage:n&&raceRows.length?+(n/raceRows.length*100).toFixed(1):0,skipped,results:results.slice(0,40),limitations:["Formmodellen kan testas utan historisk streckdata; marknadsjämförelse visas bara för lopp där streckdata finns.","Endast lopp där minst 80% av de aktiva hästarna har minst tre historiska placeringar ingår.","Detta är ett första historiskt test, inte bevis på framtida avkastning."]};
}
export default {async fetch(request,env){
 const u=new URL(request.url);if(request.method==="OPTIONS")return new Response(null,{status:204,headers:CORS});if(request.method!=="GET")return json({ok:false,error:"Endast GET stöds."},405);
 try{
 if(u.pathname==="/health")return json({ok:true,service:"BetAnalytikern API",version:"3.7",footballSource:"ESPN fixtures + optional odds",leagues:Object.keys(LEAGUES),odds:env.ODDS_API_KEY?"Aktiverat":"Inte anslutet – odds kan saknas",trotting:"ATG Racinginfo – publikt, inofficiellt API",analysis:"Viktad Poissonmodell med förklaringar"});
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
 if(u.pathname==="/trotting/backtest"){
  const n=Number(u.searchParams.get("days")||30),days=Number.isInteger(n)?Math.min(60,Math.max(7,n)):30,type=(u.searchParams.get("type")||"V75").toUpperCase();
  if(!GAME_TYPES.has(type))return json({ok:false,error:"Ogiltig spelform."},400);
  return json(await fetchAtgBacktest(days,type));
 }
 if(u.pathname==="/trotting/games"){
  const n=Number(u.searchParams.get("days")||7),days=Number.isInteger(n)?Math.min(14,Math.max(1,n)):7,type=(u.searchParams.get("type")||"").toUpperCase();
  if(type&&!GAME_TYPES.has(type))return json({ok:false,error:"Ogiltig spelform."},400);
  const result=await fetchAtgTrotting(days,type),games=result.games;
  return json({ok:true,source:"ATG Racinginfo",unofficial:true,count:games.length,games,diagnostics:result.debug,notes:["ATG:s publika men odokumenterade API används utan API-nyckel.","Streckprocent och odds visas bara när ATG returnerar dessa uppgifter.","Historisk form visas bara när den finns i API-svaret; saknade uppgifter fylls inte i."]});
 }
 return json({ok:false,error:"Endpoint hittades inte.",available:["/health","/football/leagues","/football/fixtures?league=all&days=7","/trotting/games?days=7"]},404);
 }catch(e){return json({ok:false,error:String(e.message||e)},502)}
 }};
