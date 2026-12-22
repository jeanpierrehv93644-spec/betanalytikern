// BetAnalytikern AI API — verified public fixtures + optional paid odds and Nordic trotting data.
// Secrets (Cloudflare Worker): ODDS_API_KEY (optional), ATG Racinginfo (public, unofficial; no key).
const CORS={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Methods":"GET, OPTIONS","Access-Control-Allow-Headers":"Content-Type"};
const LEAGUES={epl:{code:"eng.1",name:"Premier League",oddsKey:"soccer_epl"},laliga:{code:"esp.1",name:"La Liga",oddsKey:"soccer_spain_la_liga"},bundesliga:{code:"ger.1",name:"Bundesliga",oddsKey:"soccer_germany_bundesliga"},seriea:{code:"ita.1",name:"Serie A",oddsKey:"soccer_italy_serie_a"},ligue1:{code:"fra.1",name:"Ligue 1",oddsKey:"soccer_france_ligue_one"},championship:{code:"eng.2",formCode:"eng.2",name:"Championship",oddsKey:"soccer_efl_champ"},eredivisie:{code:"ned.1",formCode:"ned.1",name:"Eredivisie",oddsKey:"soccer_netherlands_eredivisie"},primeira:{code:"por.1",formCode:"por.1",name:"Primeira Liga",oddsKey:"soccer_portugal_primeira_liga"},ucl:{code:"uefa.champions",name:"Champions League",oddsKey:"soccer_uefa_champs_league"},uel:{code:"uefa.europa",name:"Europa League",oddsKey:"soccer_uefa_europa_league"},uecl:{code:"uefa.europa.conf",name:"Conference League",oddsKey:"soccer_uefa_europa_conference_league"},facup:{code:"eng.fa",formCode:"eng.1",name:"FA Cup",oddsKey:"soccer_fa_cup"},eflcup:{code:"eng.league_cup",formCode:"eng.1",name:"Carabao Cup",oddsKey:"soccer_england_efl_cup"},copadelrey:{code:"esp.copa_del_rey",formCode:"esp.1",name:"Copa del Rey",oddsKey:"soccer_spain_copa_del_rey"},dfbpokal:{code:"ger.dfb_pokal",formCode:"ger.1",name:"DFB-Pokal",oddsKey:"soccer_germany_dfb_pokal"},coppaitalia:{code:"ita.coppa_italia",formCode:"ita.1",name:"Coppa Italia",oddsKey:"soccer_italy_coppa_italia"},coupefrance:{code:"fra.coupe_de_france",formCode:"fra.1",name:"Coupe de France",oddsKey:"soccer_france_coupe_de_france"},supercopa:{code:"esp.super_cup",formCode:"esp.1",name:"Supercopa de España",oddsKey:null}};
const CUP_COMPETITIONS=new Set(["facup","eflcup","copadelrey","dfbpokal","coppaitalia","coupefrance","supercopa"]);
const CORE_ODDS_LEAGUES=new Set(["epl","laliga","bundesliga","seriea","ligue1"]);
const API="https://site.api.espn.com/apis/site/v2/sports/soccer/";
const TROTTING="https://api.travmaskinen.se/api/v1/data/";
function json(data,status=200){return new Response(JSON.stringify(data),{status,headers:{...CORS,"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store, max-age=0"}})}
function dateKey(d){return d.toISOString().slice(0,10).replaceAll("-","")}
function stockholmDateKey(date=new Date(),offset=0){
 const parts=new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Stockholm",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(date);
 const value=type=>Number(parts.find(part=>part.type===type)?.value);
 const day=new Date(Date.UTC(value("year"),value("month")-1,value("day")));
 day.setUTCDate(day.getUTCDate()+offset);
 return day.toISOString().slice(0,10);
}
function normalizeISODate(value){
 const raw=String(value??"").trim();
 let m=raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:$|T)/),y,mo,d;
 if(m){y=Number(m[1]);mo=Number(m[2]);d=Number(m[3]);}
 else if((m=raw.match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})$/))){d=Number(m[1]);mo=Number(m[2]);y=Number(m[3]);}
 else if((m=raw.match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/))){d=Number(m[1]);mo=Number(m[2]);y=Number(m[3]);}
 else return null;
 const iso=String(y).padStart(4,"0")+"-"+String(mo).padStart(2,"0")+"-"+String(d).padStart(2,"0");
 const parsed=new Date(iso+"T00:00:00Z");
 return Number.isFinite(parsed.getTime())&&parsed.toISOString().slice(0,10)===iso?iso:null;
}
function norm(s){return String(s||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]/g,"")}
function americanToDecimal(v){if(v==null||v==="")return null;const n=Number(String(v).replace("+",""));if(!Number.isFinite(n)||n===0)return null;return n>0?1+n/100:1+100/Math.abs(n)}
async function getJson(url,headers={}){
 const r=await fetch(url,{headers:{Accept:"application/json",...headers}}),body=await r.text();
 let data=null;try{data=body?JSON.parse(body):null}catch{}
 if(!r.ok){const detail=String(data?.message||data?.error||body||"").replace(/\s+/g," ").slice(0,180);throw Error("HTTP "+r.status+" från "+new URL(url).hostname+(detail?": "+detail:""));}
 if(data===null)throw Error("Ogiltigt JSON-svar från "+new URL(url).hostname);
 return data;
}
const formCache=new Map();
const standingsCache=new Map();
const oddsCache=new Map();
let oddsQuotaBlockedUntil=0;
const apiFootballOddsCache=new Map();
const liveRangeCache=new Map();
const leagueFormCache=new Map();
async function fetchTeamIds(league){const d=await getJson(API+league+"/teams"),teams=d.sports?.[0]?.leagues?.[0]?.teams||d.teams||[];return teams.map(x=>x.team||x).filter(t=>t.id&&t.displayName)}
function formFromEvents(events,id){
 const done=(Array.isArray(events)?events:[]).map(e=>{
  const c=e.competitions?.[0]||e.competition||{},ts=c.competitors||e.competitors||[];
  const state=c.status?.type?.state||e.status?.type?.state||"";
  if(!(c.status?.type?.completed||e.status?.type?.completed||String(state).toLowerCase()==="post"))return null;
  const teamId=x=>x.team?.id??x.id??x.teamId;
  const me=ts.find(x=>String(teamId(x))===String(id)),opp=ts.find(x=>String(teamId(x))!==String(id));
  if(!me||!opp)return null;
  const score=x=>Number(typeof x.score==="object"?(x.score.value??x.score.displayValue):x.score);
  const gf=score(me),ga=score(opp);if(!Number.isFinite(gf)||!Number.isFinite(ga))return null;
  return {date:e.date||c.date||null,gf,ga,home:(me.homeAway||me.home_away)==="home",result:gf>ga?"V":gf===ga?"O":"F"};
 }).filter(Boolean).sort((a,b)=>new Date(b.date)-new Date(a.date)).slice(0,8);
 return done.length>=3?{games:done.length,gf:done.reduce((a,x)=>a+x.gf,0),ga:done.reduce((a,x)=>a+x.ga,0),form:done.map(x=>x.result).join(""),last:done}:null;
}
async function recentLeagueForms(league){return new Map()}
async function fetchLeagueStandings(league){
 const cached=standingsCache.get(league);
 if(cached&&Date.now()-cached.at<20*60*1000)return cached.data;
 const d=await getJson("https://site.api.espn.com/apis/v2/sports/soccer/"+encodeURIComponent(league)+"/standings");
 const rows=[],seen=new Set();
 const readStat=(stats,names)=>{
  const all=Array.isArray(stats)?stats:[];
  const hit=all.find(x=>names.includes(String(x.name||x.abbreviation||"").toLowerCase()));
  const value=hit?.value??hit?.displayValue;
  const number=Number(value);return Number.isFinite(number)?number:null;
 };
 const walk=node=>{
  if(!node||typeof node!=="object")return;
  if(Array.isArray(node)){node.forEach(walk);return;}
  if(node.team&&node.team.id&&Array.isArray(node.stats)){
   const id=String(node.team.id);
   if(!seen.has(id)){
    seen.add(id);
    const gp=readStat(node.stats,["gamesplayed","games played","gp"]);
    const points=readStat(node.stats,["points","pts"]);
    // Derive PPG from the authoritative points and games-played fields;
    // some ESPN table variants expose a misleading zero-valued PPG field.
    let pointsPerGame=gp>0&&points!==null?points/gp:readStat(node.stats,["pointspergame","points per game","ppg"]);
    rows.push({id,name:node.team.displayName||node.team.name||"Okänt lag",rank:readStat(node.stats,["rank","playoffseed","playoff seed"]),games:gp,points,pointsPerGame,goalDifference:readStat(node.stats,["pointdifferential","point differential","goaldifference","goal difference","gd"]),goalsFor:readStat(node.stats,["pointsfor","points for","goalsfor","goals for","gf"]),goalsAgainst:readStat(node.stats,["pointsagainst","points against","goalsagainst","goals against","ga"])});
   }
  }
  for(const value of Object.values(node))if(value&&typeof value==="object")walk(value);
 };
 walk(d);
 const valid=rows.filter(r=>r.id&&Number.isFinite(r.pointsPerGame));
 const average=valid.length?valid.reduce((sum,r)=>sum+r.pointsPerGame,0)/valid.length:1.35;
 const gdRows=valid.filter(r=>Number.isFinite(r.goalDifference)&&r.games>0);
 const averageGdPerGame=gdRows.length?gdRows.reduce((sum,r)=>sum+r.goalDifference/r.games,0)/gdRows.length:0;
 // Composite season-strength index: points per game is primary, with goal
 // difference per game as a smaller signal. Normalize to the league average.
 const enriched=valid.map(r=>{
  const gdpg=Number.isFinite(r.goalDifference)&&r.games>0?r.goalDifference/r.games:averageGdPerGame;
  const score=(r.pointsPerGame-average)+.12*(gdpg-averageGdPerGame);
  return {...r,goalDifferencePerGame:+gdpg.toFixed(3),strengthScore:+score.toFixed(3),strengthIndex:Math.round(100+score*18)};
 });
 const data=enriched.length?{rows:enriched,byTeam:Object.fromEntries(enriched.map(r=>[r.id,r])),averagePointsPerGame:average,averageGdPerGame,source:"ESPN league standings (PPG + goal difference per game)",checkedAt:new Date().toISOString()}:null;
 standingsCache.set(league,{at:Date.now(),data});return data;
}
async function teamForm(league,id){
 const key=league+":"+id,hit=formCache.get(key);if(hit&&Date.now()-hit.at<15*60*1000)return hit.data;
 const d=await getJson(API+league+"/teams/"+id+"/schedule");
 const events=Array.isArray(d?.events)?d.events:Array.isArray(d?.schedule)?d.schedule:Array.isArray(d?.items)?d.items:[];
 const done=events.map(e=>{
   const c=e?.competitions?.[0]||e?.competition||{},ts=Array.isArray(c.competitors)?c.competitors:Array.isArray(e?.competitors)?e.competitors:[];
   const state=String(c.status?.type?.state||c.status?.type?.name||e.status?.type?.state||e.status?.type?.name||"").toLowerCase();
   const completed=Boolean(c.status?.type?.completed||e.status?.type?.completed||/post|final|complete/.test(state));
   if(!completed)return null;
   const teamId=x=>x.team?.id??x.team?.uid??x.id??x.teamId;
   const me=ts.find(x=>String(teamId(x))===String(id)),opp=ts.find(x=>String(teamId(x))!==String(id));
   if(!me||!opp)return null;
   const scoreValue=x=>{const v=x.score&&typeof x.score==="object"?(x.score.value??x.score.displayValue??x.score.value):x.score;const n=Number(v);return Number.isFinite(n)?n:null;};
   const gf=scoreValue(me),ga=scoreValue(opp);
   if(gf===null||ga===null)return null;
   const venue=String(me.homeAway||me.home_away||"").toLowerCase();
   return {date:e.date||c.date||null,gf,ga,home:venue==="home",opponentId:String(teamId(opp)),opponent:opp.team?.displayName||opp.team?.name||"Okänd motståndare",result:gf>ga?"V":gf===ga?"O":"F"};
  }).filter(Boolean).sort((a,b)=>new Date(b.date||0)-new Date(a.date||0)).slice(0,8);
 const data=done.length?{games:done.length,gf:done.reduce((s,x)=>s+x.gf,0),ga:done.reduce((s,x)=>s+x.ga,0),form:done.map(x=>x.result).join(""),last:done}:null;
 formCache.set(key,{at:Date.now(),data});return data;
}
function poisson(l,k){let p=Math.exp(-l);for(let i=1;i<=k;i++)p*=l/i;return p}
function weightedRate(games,key){const rows=Array.isArray(games)?games:[];let total=0,weight=0;rows.forEach((g,i)=>{const value=Number(g?.[key]);if(!Number.isFinite(value))return;const w=Math.pow(.86,i);total+=value*w;weight+=w});return weight?total/weight:0}
function splitRate(team,venue,key,fallback){
 const sample=(Array.isArray(team?.last)?team.last:[]).filter(g=>g.home===venue);
 return {value:sample.length>=3?weightedRate(sample,key):fallback.value,n:sample.length,usedVenue:sample.length>=3};
}
function adjustForOpponentStrength(team,standings){
 if(!team?.last)return team;
 const average=standings?.averagePointsPerGame||1.35;
 const last=team.last.map(g=>{
  const opponent=standings?.byTeam?.[String(g.opponentId)];
  const ppg=opponent?.pointsPerGame,gdpg=opponent?.goalDifferencePerGame;
  const ppgDelta=Number.isFinite(ppg)?ppg-average:0;
  const gdDelta=Number.isFinite(gdpg)?gdpg-(standings?.averageGdPerGame||0):0;
  const strengthDelta=ppgDelta+.12*gdDelta;
  const factor=Math.max(.88,Math.min(1.12,1+strengthDelta*.085));
  return {...g,adjGf:g.gf*factor,adjGa:g.ga/factor,opponentRank:opponent?.rank??null,opponentPPG:Number.isFinite(ppg)?ppg:null,opponentStrengthIndex:opponent?.strengthIndex??null,strengthFactor:factor};
 });
 return {...team,last,opponentAdjustedGames:last.filter(g=>g.strengthFactor!==1).length,tableRank:standings?.byTeam?.[String(team.teamId)]?.rank??null};
}
function modelFromForm(home,away,standings){
 if(!home||!away||home.games<3||away.games<3)return null;
 const h=adjustForOpponentStrength(home,standings),a=adjustForOpponentStrength(away,standings);
 const hAllGF=weightedRate(h.last,"adjGf"),hAllGA=weightedRate(h.last,"adjGa"),aAllGF=weightedRate(a.last,"adjGf"),aAllGA=weightedRate(a.last,"adjGa");
 const hGF=splitRate(h,true,"adjGf",{value:hAllGF}),hGA=splitRate(h,true,"adjGa",{value:hAllGA});
 const aGF=splitRate(a,false,"adjGf",{value:aAllGF}),aGA=splitRate(a,false,"adjGa",{value:aAllGA});
 const homeStanding=standings?.byTeam?.[String(home.teamId)],awayStanding=standings?.byTeam?.[String(away.teamId)];
 const teamStrengthDelta=homeStanding&&awayStanding?Number(homeStanding.strengthScore||0)-Number(awayStanding.strengthScore||0):0;
 // Season-long team quality nudges the goal rates without overpowering recent
 // home/away performance. Clamp prevents table noise from dominating the model.
 const strengthMultiplier=Math.max(.88,Math.min(1.12,Math.exp(teamStrengthDelta*.055)));
 const lh=Math.max(.15,Math.min(3.8,1.42*(hGF.value/1.30)*(aGA.value/1.30)*strengthMultiplier)),la=Math.max(.15,Math.min(3.8,1.12*(aGF.value/1.30)*(hGA.value/1.30)/strengthMultiplier));
 const hp=Array.from({length:10},(_,i)=>poisson(lh,i)),ap=Array.from({length:10},(_,i)=>poisson(la,i));let p1=0,px=0,p2=0;
 for(let i=0;i<10;i++)for(let j=0;j<10;j++){const p=hp[i]*ap[j];if(i>j)p1+=p;else if(i===j)px+=p;else p2+=p}
 const total=p1+px+p2,homeP=p1/total,drawP=px/total,awayP=p2/total;
 const reasons=[];
 reasons.push(hGF.usedVenue?"Hemmalagets målproduktion bygger på dess senaste hemmamatcher.":"För få hemmamatcher i urvalet – hemmalagets totala form används i stället.");
 reasons.push(aGF.usedVenue?"Bortalagets målproduktion bygger på dess senaste bortamatcher.":"För få bortamatcher i urvalet – bortalagets totala form används i stället.");
 if(hGF.value>aGF.value)reasons.push("Hemmalaget har högre viktad målproduktion i relevant urval.");else if(aGF.value>hGF.value)reasons.push("Bortalaget har högre viktad målproduktion i relevant urval.");
 if(hGA.value<aGA.value)reasons.push("Hemmalaget släpper in färre mål i sitt relevanta urval.");else if(aGA.value<hGA.value)reasons.push("Bortalaget släpper in färre mål i sitt relevanta urval.");
 reasons.push("Hemmaplansfaktorn ingår i beräkningen av förväntade mål.");
 const margin=Math.max(homeP,drawP,awayP),sample=Math.min(home.games,away.games),confidence=sample<5?"Lågt underlag – preliminär modell":margin>=.58?"Relativt tydlig modellfavorit":margin>=.45?"Måttlig modellfördel":"Öppet utfall – ingen tydlig modellfavorit";
 return {home:Math.round(homeP*1000)/10,draw:Math.round(drawP*1000)/10,away:Math.round(awayP*1000)/10,lambdaHome:+lh.toFixed(2),lambdaAway:+la.toFixed(2),method:"Viktad Poisson med hemma-/bortasplit, motståndarkvalitet och sammansatt säsongsstyrka",confidence,homeGames:home.games,awayGames:away.games,sampleQuality:sample<5?"low":"normal",homeForm:home.form,awayForm:away.form,homeVenueGames:hGF.n,awayVenueGames:aGF.n,homeVenueSplit:hGF.usedVenue,awayVenueSplit:aGF.usedVenue,homeGoalsFor:+hGF.value.toFixed(2),homeGoalsAgainst:+hGA.value.toFixed(2),awayGoalsFor:+aGF.value.toFixed(2),awayGoalsAgainst:+aGA.value.toFixed(2),homeTable:homeStanding||null,awayTable:awayStanding||null,teamStrengthDelta:+teamStrengthDelta.toFixed(3),strengthMultiplier:+strengthMultiplier.toFixed(3),homeOpponentAdjustedGames:h.opponentAdjustedGames||0,awayOpponentAdjustedGames:a.opponentAdjustedGames||0,tableStrengthApplied:(h.opponentAdjustedGames+a.opponentAdjustedGames)>=3,opponentAdjustedGamesTotal:(h.opponentAdjustedGames+a.opponentAdjustedGames),reasons:[...reasons,(h.opponentAdjustedGames+a.opponentAdjustedGames)>=3?"Målresultat har justerats efter motståndarnas poäng per match i aktuell ligatabell.":"För få av de senaste motståndarna kunde matchas mot ligatabellen – tabelljusteringen är otillräcklig."],limitations:["xG-data finns inte verifierad i denna datakälla och ingår inte.","Startelvor, skador, avstängningar och väder ingår inte i grundmodellen.","Lagstyrka bygger på poäng per match och målskillnad per match; det är en proxy, inte en fullständig Elo- eller xG-modell.","Sannolikheterna är inte historiskt kalibrerade som garanterade spelchanser."]};
}
const injuryCache=new Map();
async function teamInjuries(league,id){
 const key=league+":"+id,hit=injuryCache.get(key);
 if(hit&&Date.now()-hit.at<10*60*1000)return hit.data;
 const d=await getJson(API+league+"/teams/"+id+"/injuries");
 const items=d?.items||d?.injuries||d?.athletes||d?.team?.injuries||[];
 const rows=[];
 for(const item of items){const athlete=item.athlete||item.player||item;const entries=item.injuries||item.status||item.details||[];for(const entry of (Array.isArray(entries)?entries:[entries])){if(entry)rows.push({player:athlete.displayName||athlete.fullName||athlete.name||item.displayName||"Spelare ej angiven",status:entry.status||entry.type||entry.description||"Status ej angiven",detail:entry.details||entry.detail||entry.comment||null,date:entry.date||entry.startDate||null});}}
 const data={count:rows.length,players:rows.slice(0,20),source:"ESPN",checkedAt:new Date().toISOString()};
 injuryCache.set(key,{at:Date.now(),data});return data;
}
async function enrich(matches,leagueKeys){
 // Cup fixtures can pair clubs from very different divisions. The current
 // goal-only form model uses a single league context and is not qualified
 // to rate cross-division strength. Never let it create a cup upset pick.
 const selected=matches.filter(m=>m.id&&m.state!=="post"&&!CUP_COMPETITIONS.has(m.leagueCode)).slice(0,6),formJobs=new Map();
 const formLeagues=[...new Set(selected.map(m=>LEAGUES[m.leagueCode]?.formCode||LEAGUES[m.leagueCode]?.code).filter(Boolean))];
 const standingsRows=await Promise.all(formLeagues.map(async league=>[league,await fetchLeagueStandings(league).catch(()=>null)]));
 const standingsByLeague=new Map(standingsRows);
 for(const m of selected){
  const league=LEAGUES[m.leagueCode]?.formCode||LEAGUES[m.leagueCode]?.code;
  for(const id of [m.homeTeamId,m.awayTeamId])if(id&&league){
   const key=league+":"+id;
   if(!formJobs.has(key))formJobs.set(key,teamForm(league,String(id)).catch(e=>({__error:String(e?.message||e)})));
  }
 }
 const formRows=new Map(await Promise.all([...formJobs.entries()].map(async ([key,p])=>[key,await p])));
 for(const m of matches){
  m.injuries={home:{unavailable:true,players:[],source:"ESPN"},away:{unavailable:true,players:[],source:"ESPN"},checkedAt:new Date().toISOString()};
  if(CUP_COMPETITIONS.has(m.leagueCode)){m.model=null;m.modelError="Cupmatch mellan lag från potentiellt olika divisioner. Formmodellen saknar verifierad jämförelse av klubbarnas nivå och får därför inte utse favorit. Använd endast färska kompletta marknadsodds; annars avstå.";m.modelStatus="market_only";continue;}
  if(!selected.includes(m)){m.modelError="Matchen finns i listan men ingår inte i dagens begränsade modellhämtning.";continue;}
  const league=LEAGUES[m.leagueCode]?.formCode||LEAGUES[m.leagueCode]?.code;
  const home=formRows.get(league+":"+m.homeTeamId),away=formRows.get(league+":"+m.awayTeamId),standings=standingsByLeague.get(league);
  const errors=[home?.__error&&"Hemmalagets formdata: "+home.__error,away?.__error&&"Bortalagets formdata: "+away.__error].filter(Boolean);
  m.model=modelFromForm(home&&{...home,teamId:String(m.homeTeamId)},away&&{...away,teamId:String(m.awayTeamId)},standings);
  if(!m.model){
   const homeGames=Number(home?.games)||0,awayGames=Number(away?.games)||0;
   m.modelError=errors.length?errors.join(" · "):"För få verifierade historiska matcher från ESPN (hemma: "+homeGames+", borta: "+awayGames+"). Minst tre krävs för modell och fem för kupongurval.";
  }
 }
 return matches;
}
async function espnFixtures(key,from,to){
 const l=LEAGUES[key],start=new Date(from+"T00:00:00Z"),end=new Date(to+"T00:00:00Z");
 if(!Number.isFinite(start.getTime())||!Number.isFinite(end.getTime())||end<start)throw Error("Ogiltigt datumintervall.");
 if(from!==to)throw Error("ESPN kräver en separat dagsfråga per datum.");
 const day=dateKey(start),page=await getJson(API+l.code+"/scoreboard?dates="+day+"&limit=1000");
 const all=Array.isArray(page.events)?page.events:[];
 return [...new Map(all.map(e=>[e.id,e])).values()].map(e=>{
  const c=e.competitions?.[0]||{},ts=c.competitors||[],h=ts.find(x=>x.homeAway==="home")||ts[0]||{},a=ts.find(x=>x.homeAway==="away")||ts[1]||{};
  const st=c.status?.type||e.status?.type||{},rawState=String(st.state||"").toLowerCase();
  const state=st.completed||["post","final","completed"].includes(rawState)?"post":st.inProgress||["in","live"].includes(rawState)?"in":"pre";
  return {id:e.id,league:l.name,leagueCode:key,home:h.team?.displayName||h.team?.name||"Okänt hemmalag",away:a.team?.displayName||a.team?.name||"Okänt bortalag",homeTeamId:h.team?.id||null,awayTeamId:a.team?.id||null,date:e.date||c.date||null,status:st.shortDetail||e.status?.type?.shortDetail||"Okänd status",state,score:(h.score!=null&&a.score!=null)?String(h.score)+"-"+String(a.score):null,clock:c.status?.displayClock||c.status?.status?.displayClock||null,period:c.status?.period||null,odds:null,oddsProviders:[],oddsAvailable:false,source:"ESPN"};
 });
}
async function attachLineups(matches){
 const upcoming=matches.filter(m=>m.id&&m.state!=="post"&&m.date&&new Date(m.date).getTime()>Date.now()-3*3600000).slice(0,4);
 await Promise.all(upcoming.map(async m=>{
  try{
   const league=LEAGUES[m.leagueCode]?.code;if(!league)return;
   const d=await getJson(API+league+"/summary?event="+encodeURIComponent(m.id));
   const groups=d.rosters||d.lineups||d.boxscore?.players||[],teams=[];
   for(const group of groups){
    const team=group.team||group,raw=group.roster||group.players||group.athletes||[];
    const players=raw.map(p=>{const a=p.athlete||p.player||p;return {name:a.displayName||a.fullName||a.name||null,position:p.position?.abbreviation||p.position?.name||null,starter:p.starter===true||p.starting===true}}).filter(p=>p.name);
    if(players.length)teams.push({team:team.displayName||team.name||null,teamId:team.id||null,players});
   }
   m.lineups={status:teams.length?"available":"unavailable",teams,source:"ESPN",checkedAt:new Date().toISOString()};
  }catch(e){m.lineups={status:"unavailable",teams:[],source:"ESPN",checkedAt:new Date().toISOString()};}
 }));
}
function oddsTeamKey(value){
 const s=norm(value).replace(/^(fc|sc|sv|vfb|1fc|1f|ac|as|ss|afc|cf|rc|real|club)/,"").replace(/(fc|sc|sv)$/,"");
 const aliases={"munchen":"munich","parissaintgermain":"psg","internazionale":"inter","manchesterunited":"manutd","manchestercity":"mancity"};
 return aliases[s]||s;
}
function oddsTeamSimilarity(a,b){
 const x=oddsTeamKey(a),y=oddsTeamKey(b);if(!x||!y)return 0;if(x===y)return 1;
 // Keep word boundaries: norm() intentionally removes spaces and must not
 // be used for fuzzy token matching ("Man City" vs "Manchester City").
 const aliases={man:"manchester",utd:"united",munchen:"munich",muenchen:"munich",ath:"athletic",dep:"deportivo"};
 const stop=new Set(["fc","sc","afc","cf","club","the","football"]);
 const tokens=value=>String(value||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase()
  .replace(/&/g," and ").replace(/[^a-z0-9]+/g," ").trim().split(/\s+/)
  .filter(t=>t&&!stop.has(t)).map(t=>aliases[t]||t);
 const xt=tokens(a),yt=tokens(b);if(!xt.length||!yt.length)return 0;
 const overlap=xt.filter(t=>yt.includes(t)).length;
 return overlap/Math.max(xt.length,yt.length);
}
async function attachOdds(matches,keys,apiKey){
 if(oddsQuotaBlockedUntil>Date.now())return {configured:true,provider:"The Odds API",leagues:[],eventCount:0,matchedEvents:0,providerRows:0,errors:[{league:"Alla",error:"The Odds API-kvoten är förbrukad. Vänta tills kvoten återställs, uppgradera abonnemanget eller lägg till API_FOOTBALL_KEY som reservkälla."}]};
 const byTeamDate=new Map();
 for(const m of matches){if(!m.date)continue;byTeamDate.set(norm(m.home)+"|"+norm(m.away)+"|"+new Date(m.date).toISOString().slice(0,10),m);m.oddsStatus="Ingen matchande marknadsnotering hittades ännu.";}
 const oddsKeys=keys.filter(key=>LEAGUES[key]?.oddsKey&&matches.some(m=>m.leagueCode===key)).sort((a,b)=>matches.filter(m=>m.leagueCode===b).length-matches.filter(m=>m.leagueCode===a).length);
 const results=await Promise.all(oddsKeys.map(async key=>{try{
  const l=LEAGUES[key],times=matches.filter(m=>m.leagueCode===key&&m.date).map(m=>new Date(m.date).getTime()).filter(Number.isFinite);
  const from=times.length?new Date(Math.min(...times)-6*3600000):new Date(),to=times.length?new Date(Math.max(...times)+30*3600000):new Date(Date.now()+5*86400000);
  const cacheKey=key+"|"+from.toISOString().slice(0,10)+"|"+to.toISOString().slice(0,10),cached=oddsCache.get(cacheKey);
  if(cached&&Date.now()-cached.at<2*60*1000)return {league:key,events:cached.events,error:null,cached:true};
  const params=new URLSearchParams({regions:"eu",markets:"h2h",oddsFormat:"decimal",commenceTimeFrom:from.toISOString().slice(0,19)+"Z",commenceTimeTo:to.toISOString().slice(0,19)+"Z"}),url="https://api.the-odds-api.com/v4/sports/"+l.oddsKey+"/odds?"+params.toString();
  const raw=await getJson(url,{"x-api-key":apiKey}),events=Array.isArray(raw)?raw:[];
  oddsCache.set(cacheKey,{at:Date.now(),events});return {league:key,events,error:null,cached:false,window:{from:from.toISOString().slice(0,19)+"Z",to:to.toISOString().slice(0,19)+"Z"}};
 }catch(e){let error=String(e.message||e);if(/Usage quota has been reached/i.test(error)){oddsQuotaBlockedUntil=Date.now()+12*60*60*1000;error="The Odds API-kvoten är förbrukad. Vänta tills kvoten återställs, uppgradera abonnemanget eller lägg till API_FOOTBALL_KEY som reservkälla.";}return {league:key,events:[],error,cached:false}}}));
 let matchedEvents=0,providerRows=0;
 for(const result of results){if(result.error)continue;for(const e of result.events){
  if(!e.commence_time)continue;const dt=new Date(e.commence_time);if(!Number.isFinite(dt.getTime()))continue;
  let m=byTeamDate.get(norm(e.home_team)+"|"+norm(e.away_team)+"|"+dt.toISOString().slice(0,10));
  if(!m){
   const candidates=matches.filter(x=>x.leagueCode===result.league&&Math.abs(new Date(x.date).getTime()-dt.getTime())<=36*3600000)
    .map(x=>({match:x,home:oddsTeamSimilarity(x.home,e.home_team),away:oddsTeamSimilarity(x.away,e.away_team)}))
    .filter(x=>x.home>=.8&&x.away>=.8).sort((a,b)=>(b.home+b.away)-(a.home+a.away));
   if(candidates.length===1)m=candidates[0].match;
   else if(candidates.length>1&&(candidates[0].home+candidates[0].away)-(candidates[1].home+candidates[1].away)>=.35)m=candidates[0].match;
  }
  if(!m)continue;
  const providers=(e.bookmakers||[]).map(b=>{
   const market=(b.markets||[]).find(x=>x.key==="h2h");if(!market)return null;
   const find=n=>market.outcomes?.find(o=>String(o.name).toLowerCase()===String(n).toLowerCase())?.price??null;
   return {provider:b.title||b.key,format:"decimal",lastUpdate:market.last_update||b.last_update||null,decimal:{home:find(e.home_team),draw:find("Draw"),away:find(e.away_team)}};
  }).filter(Boolean);
  if(!providers.length)continue;
  m.oddsProviders=providers;m.odds=providers[0];m.oddsAvailable=providers.some(p=>p.decimal.home&&p.decimal.draw&&p.decimal.away);providerRows+=providers.length;matchedEvents++;
  const updates=providers.map(p=>p.lastUpdate).filter(Boolean).map(x=>new Date(x)).filter(x=>Number.isFinite(x.getTime()));
  m.oddsUpdatedAt=updates.length?new Date(Math.max(...updates.map(x=>x.getTime()))).toISOString():null;
  m.oddsAgeMinutes=m.oddsUpdatedAt?Math.max(0,Math.round((Date.now()-new Date(m.oddsUpdatedAt).getTime())/60000)):null;
  m.oddsStatus=!m.oddsAvailable?"Ofullständiga odds – minst ett utfall saknas.":m.oddsAgeMinutes===null?"Odds hämtade men uppdateringstid saknas.":m.oddsAgeMinutes>360?"Odds äldre än sex timmar – används inte för kupongförslag.":"Kompletta odds hämtade och tidsstämplade.";
  m.oddsSource="The Odds API";
 }}
 const errors=results.filter(x=>x.error).map(x=>({league:LEAGUES[x.league]?.name||x.league,error:x.error}));
 const diagnostics={configured:true,provider:"The Odds API",leagues:results.map(x=>({league:LEAGUES[x.league]?.name||x.league,events:x.events.length,error:x.error||null,cached:!!x.cached,window:x.window||null})),eventCount:results.reduce((n,x)=>n+x.events.length,0),matchedEvents,providerRows,errors};
 if(!matchedEvents){const reason=errors.length?"Oddsleverantören svarade med fel: "+errors.map(x=>x.error).join("; "):diagnostics.eventCount===0?"Oddsleverantören returnerade inga evenemang för de valda ligorna.":"Matcher hittades hos oddsleverantören men kunde inte matchas mot ESPN-fixturerna.";for(const m of matches)m.oddsStatus=reason;}
 return diagnostics;
}

function apiFootballOutcome(values,team,side="home"){
 const rows=Array.isArray(values)?values:[];
 const hit=rows.find(x=>{
  const label=String(x.value||"").trim();
  if(side==="draw")return /^draw$/i.test(label)||/^tie$/i.test(label);
  if(side==="home")return /^home$/i.test(label)||oddsTeamSimilarity(team,label)>=.8;
  if(side==="away")return /^away$/i.test(label)||oddsTeamSimilarity(team,label)>=.8;
  return false;
 });
 const n=Number(hit?.odd);return Number.isFinite(n)&&n>1?n:null;
}
async function attachApiFootballOdds(matches,apiKey){
 const localDate=value=>new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Stockholm",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(value));
 const dates=[...new Set(matches.filter(m=>m.date).map(m=>localDate(m.date)))].sort();
 let eventCount=0,matchedEvents=0,providerRows=0;const errors=[];
 for(const date of dates){
  let rows=[];
  for(let page=1;page<=4;page++){
   const cacheKey=date+"|"+page,cached=apiFootballOddsCache.get(cacheKey);
   if(cached&&Date.now()-cached.at<3*60*60*1000){rows.push(...cached.rows);if(cached.rows.length<10)break;continue;}
   try{
    const url="https://v3.football.api-sports.io/odds?"+new URLSearchParams({date,timezone:"Europe/Stockholm",page:String(page)}).toString();
    const data=await getJson(url,{"x-apisports-key":apiKey});
    if(data?.errors&&Object.keys(data.errors).length)throw Error(JSON.stringify(data.errors).slice(0,180));
    const pageRows=Array.isArray(data?.response)?data.response:[];
    apiFootballOddsCache.set(cacheKey,{at:Date.now(),rows:pageRows});rows.push(...pageRows);
    if(pageRows.length<10)break;
   }catch(e){errors.push({date,error:String(e.message||e)});break;}
  }
  eventCount+=rows.length;
  for(const item of rows){
   const fixture=item.fixture||{},teams=item.teams||{},home=teams.home?.name,away=teams.away?.name,dt=new Date(fixture.date||date);
   if(!home||!away||!Number.isFinite(dt.getTime()))continue;
   const candidates=matches.filter(m=>m.date&&Math.abs(new Date(m.date).getTime()-dt.getTime())<=36*3600000)
    .map(m=>({match:m,home:oddsTeamSimilarity(m.home,home),away:oddsTeamSimilarity(m.away,away)}))
    .filter(x=>x.home>=.8&&x.away>=.8).sort((a,b)=>(b.home+b.away)-(a.home+a.away));
   const best=candidates[0];if(!best||(candidates[1]&&(best.home+best.away)-(candidates[1].home+candidates[1].away)<.25))continue;
   const m=best.match;
   const providers=(item.bookmakers||[]).map(b=>{
    const market=(b.bets||[]).find(x=>/match winner|1x2|full.?time result/i.test(String(x.name||"")));
    if(!market)return null;
    const values=market.values||[];
    return {provider:b.name||"API-Football bookmaker",format:"decimal",lastUpdate:item.update||null,decimal:{home:apiFootballOutcome(values,home,"home"),draw:apiFootballOutcome(values,"","draw"),away:apiFootballOutcome(values,away,"away")}};
   }).filter(Boolean);
   if(!providers.length)continue;
   m.oddsProviders=providers;m.odds=providers[0];m.oddsAvailable=providers.some(p=>p.decimal.home&&p.decimal.draw&&p.decimal.away);
   providerRows+=providers.length;matchedEvents++;
   const updated=providers.map(p=>p.lastUpdate).filter(Boolean).map(x=>new Date(x)).filter(x=>Number.isFinite(x.getTime()));
   m.oddsUpdatedAt=updated.length?new Date(Math.max(...updated.map(x=>x.getTime()))).toISOString():null;
   m.oddsAgeMinutes=m.oddsUpdatedAt?Math.max(0,Math.round((Date.now()-new Date(m.oddsUpdatedAt).getTime())/60000)):null;
   m.oddsStatus=!m.oddsAvailable?"Ofullständiga odds – minst ett utfall saknas.":m.oddsAgeMinutes===null?"Odds hämtade men leverantörens uppdateringstid saknas – kontrollera färskheten.":m.oddsAgeMinutes>360?"Odds äldre än sex timmar – används inte för kupongförslag.":"Kompletta odds hämtade och tidsstämplade.";
   m.oddsSource="API-Football";
  }
 }
 return {configured:true,provider:"API-Football",eventCount,matchedEvents,providerRows,errors};
}
const USER_SCREENSHOT_ODDS_DATE="2026-12-15";
const USER_SCREENSHOT_ODDS=[
 {home:"Bologna",away:"Palermo",homeOdd:1.62,drawOdd:3.80,awayOdd:5.25},
 {home:"Zamora CF",away:"Real Betis",homeOdd:8.00,drawOdd:4.90,awayOdd:1.37},
 {home:"CE Europa",away:"Malaga",homeOdd:3.20,drawOdd:3.40,awayOdd:2.18},
 {home:"Real Zaragoza",away:"FC Barcelona",homeOdd:19.00,drawOdd:11.50,awayOdd:1.09},
 {home:"Antequera CF",away:"Villarreal",homeOdd:8.50,drawOdd:5.40,awayOdd:1.32},
 {home:"FC Cartagena",away:"Sevilla",homeOdd:5.10,drawOdd:4.20,awayOdd:1.58},
 {home:"Manchester City",away:"Bradford City",homeOdd:1.14,drawOdd:8.50,awayOdd:15.00}
];
function attachUserScreenshotOdds(matches){
 let matchedEvents=0;
 for(const m of matches){
  const day=m.date?new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Stockholm",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(m.date)):null;
  if(day!==USER_SCREENSHOT_ODDS_DATE)continue;
  const hit=USER_SCREENSHOT_ODDS.find(x=>oddsTeamSimilarity(m.home,x.home)>=.65&&oddsTeamSimilarity(m.away,x.away)>=.65);
  if(!hit||m.oddsAvailable)continue;
  const decimal={home:hit.homeOdd,draw:hit.drawOdd,away:hit.awayOdd};
  m.odds={provider:"Unibet (skärmbild)",format:"decimal",lastUpdate:"2026-12-15T18:46:00+01:00",decimal};
  m.oddsProviders=[m.odds];m.oddsAvailable=true;m.oddsSource="Unibet-skärmbild";
  m.oddsUpdatedAt=m.odds.lastUpdate;m.oddsAgeMinutes=Math.max(0,Math.round((Date.now()-Date.parse(m.odds.lastUpdate))/60000));
  m.oddsStatus="Tillfälliga odds manuellt avlästa från din Unibet-skärmbild 15 december. Inte liveverifierade.";
  matchedEvents++;
 }
 return {provider:"Unibet-skärmbild (tillfällig)",matchedEvents,sourceDate:USER_SCREENSHOT_ODDS_DATE,liveVerified:false};
}
function getOddsApiKey(env){return env.ODDS_API_KEY||env.THE_ODDS_API_KEY||env.ODDS_API_TOKEN||env.ODDS_API_ACCESS_KEY||null;}
function getApiFootballKey(env){return env.API_FOOTBALL_KEY||env.API_FOOTBALL_API_KEY||env.APIFOOTBALL_KEY||env.APIFOOTBALL_API_KEY||env.API_SPORTS_KEY||env.API_SPORTS_API_KEY||null;}
async function attachAvailableOdds(matches,keys,env){
 const oddsApiKey=getOddsApiKey(env),apiFootballKey=getApiFootballKey(env);
 let primary=null,fallback=null;
 if(oddsApiKey){
  primary=await attachOdds(matches,keys,oddsApiKey);
 }
 // Treat providers as complementary feeds, not all-or-nothing fallbacks.
 // Query API-Football only for fixtures that still lack complete 1X2 odds,
 // so a partial result from The Odds API cannot hide missing markets.
 const missing=matches.filter(m=>!m.oddsAvailable);
 if(apiFootballKey&&missing.length){
  fallback=await attachApiFootballOdds(missing,apiFootballKey);
  fallback.fallbackConfigured=true;
 }
 const primaryMatches=primary?.matchedEvents||0,fallbackMatches=fallback?.matchedEvents||0;
 const errors=[...(primary?.errors||[]),...(fallback?.errors||[])];
 if(primary||fallback){
  return {
   configured:true,
   provider:[primary?.provider,fallbackMatches?fallback.provider:null].filter(Boolean).join(" + ")||primary?.provider||fallback?.provider||null,
   eventCount:(primary?.eventCount||0)+(fallback?.eventCount||0),
   matchedEvents:primaryMatches+fallbackMatches,
   providerRows:(primary?.providerRows||0)+(fallback?.providerRows||0),
   primary:{provider:primary?.provider||null,matchedEvents:primaryMatches,errors:primary?.errors||[]},
   apiFootball:{configured:Boolean(apiFootballKey),queried:Boolean(fallback),matchedEvents:fallbackMatches,errors:fallback?.errors||[]},
   fallbackConfigured:Boolean(apiFootballKey),
   errors
  };
 }
 return {configured:false,provider:null,eventCount:0,matchedEvents:0,providerRows:0,errors:[],apiFootball:{configured:Boolean(apiFootballKey),queried:false,matchedEvents:0,errors:[]},fallbackConfigured:Boolean(apiFootballKey)};
}
const ATG="https://www.atg.se/services/racinginfo/v1/api/";
const GAME_TYPES=new Set(["V85","V75","V86","V64","V65","V5","V4"]);
const atgResponseCache=new Map();
async function atgJson(path){
 const ttl=path.startsWith("calendar/day/")?120000:path.startsWith("games/")?300000:path.includes("/extended")?1800000:60000;
 const cached=atgResponseCache.get(path);
 if(cached&&Date.now()-cached.at<ttl)return cached.data;
 const r=await fetch(ATG+path,{headers:{Accept:"application/json","User-Agent":"BetAnalytikern/1.0 contact: betanalytikern"}});
 if(!r.ok)throw Error("ATG svarade HTTP "+r.status+" på "+path);
 const data=await r.json();atgResponseCache.set(path,{at:Date.now(),data});
 if(atgResponseCache.size>350){const oldest=[...atgResponseCache.entries()].sort((a,b)=>a[1].at-b[1].at).slice(0,70);for(const [key] of oldest)atgResponseCache.delete(key);}
 return data;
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
  const rankScore=h=>Number(h.formIndex||0)+(h.formTrend==null?0:Math.max(-3,Math.min(3,h.formTrend))*1.5)+(Number(h.formWinRate)||0)*.035+(Number(h.formTop3Rate)||0)*.018-(Number(h.formGallops)||0)*1.5;
  const ranked=[...eligible].sort((a,b)=>rankScore(b)-rankScore(a)),rankMap=new Map(ranked.map((h,index)=>[String(h.number),index+1]));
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
  for(const horse of horses){const rank=rankMap.get(String(horse.number));horse.formRank=rank||null;horse.probabilityRank=probabilityRank.get(String(horse.number))||null;horse.formSignal=rank?(rank===1?"Starkast samlad form":rank===2?"Främsta motbud":rank===3?"Gardering utifrån form":"Lägre samlad form"):null;horse.recommendationRole=rank===1?"Spikidé":rank===2?"Motbud":rank===3?"Gardering":rank?"Skräll/övrig":null;horse.recommendationReason=horse.formSample<3?"För få registrerade resultat":([horse.formTrend>0.5?"Formkurvan pekar uppåt":horse.formTrend<-.5?"Formkurvan pekar nedåt":"Formkurvan är stabil",horse.formWinRate>=25?"Visar segerresultat i närtid":null,horse.formTop3Rate>=50?"Återkommer ofta bland de tre främsta":null,horse.formGallops?"Galopp/diskvalifikationer drar ned bedömningen":null].filter(Boolean).join(" · ")||"Resultatraden är jämn men utan tydlig spetsignal");horse.analysisBasis=horse.formSample>=3?"Viktad resultatform med trend, segrar, topp-3 och galoppjustering":"Otillräcklig historisk resultatform";}
  return {id:race.id||race.raceId||null,number:race.number||i+1,name:race.name||("Avdelning "+(race.number||i+1)),startTime:race.startTime||race.scheduledStartTime||null,distance:race.distance??null,startMethod:race.startMethod||null,track:race.track?.name||null,trackCondition:race.track?.condition||null,historyError:race.historyError||null,horses};
 });
 const firstRace=expanded[0]||{};
 const horseCount=races.reduce((sum,r)=>sum+r.horses.length,0),rankedCount=races.reduce((sum,r)=>sum+r.horses.filter(h=>h.formRank).length,0),historyErrors=races.filter(r=>r.historyError).length;
 return {...g,id:g.id||g.gameId||null,name:g.name||g.type||g.gameType||"Travomgång",type:g.type||g.gameType||"",date:g.date||firstRace.date||day,track:firstRace.track?.name||g.track?.name||g.track||null,races,analysis:{horseCount,rankedCount,historyErrors,coverage:horseCount?Math.round(rankedCount/horseCount*100):0,method:"Formindex plus experimentell sannolikhetsfördelning; ej kalibrerad mot historiska lopp och får inte tolkas som säker vinstchans."},source:"ATG Racinginfo"};
}
async function fetchAtgTrotting(days,gameType){
 const dates=[];
 for(let i=0;i<days;i++)dates.push(stockholmDateKey(new Date(),i));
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
 // Cloudflare Workers has a per-invocation subrequest ceiling. Keep this backtest safely below it.
 const scanDays=Math.min(Math.max(1,Number(days)||14),30);
 const dates=[];
 for(let i=1;i<=scanDays;i++)dates.push(stockholmDateKey(new Date(),-i));
 const calendars=[];
 for(let i=0;i<dates.length;i+=5){
  const batch=await Promise.allSettled(dates.slice(i,i+5).map(async day=>({day,data:await atgJson("calendar/day/"+day)})));
  calendars.push(...batch.filter(x=>x.status==="fulfilled").map(x=>x.value));
 }
 const gameMap=new Map(),calendarDiagnostics=[];
 for(const {day,data} of calendars){
  const found=collectAtgGames(data);
  const selected=found.filter(g=>g.type===gameType);
  calendarDiagnostics.push({day,topKeys:Object.keys(data||{}),gameKeys:Object.keys(data?.games||{}),allTypes:found.reduce((o,g)=>(o[g.type]=(o[g.type]||0)+1,o),{}),selected:selected.length,sample:selected.slice(0,2).map(g=>({id:g.id,type:g.type,keys:Object.keys(g)}))});
  for(const g of selected)gameMap.set(g.id,{...g,day});
 }
 const gameList=[...gameMap.values()].slice(0,2),raceMap=new Map(),gameFailures=[],gameDiagnostics=[];
 for(let i=0;i<gameList.length;i+=3){
  const batch=await Promise.allSettled(gameList.slice(i,i+3).map(async item=>{
   const data=await atgJson("games/"+encodeURIComponent(item.id));
   const root=data.game||data.data?.game||data;
   const candidate=[root.races,root.legs,root.events,data.races,data.legs,data.events].find(Array.isArray)||[];
   return {item,data,root,candidate};
  }));
  for(let k=0;k<batch.length;k++){
   const x=batch[k],item=gameList[i+k];
   if(x.status!=="fulfilled"){gameFailures.push({gameId:item.id,error:String(x.reason?.message||x.reason).slice(0,180)});continue;}
   const {data,root,candidate}=x.value;
   gameDiagnostics.push({gameId:item.id,topKeys:Object.keys(data||{}),rootKeys:Object.keys(root||{}),candidateCount:candidate.length,candidateSample:candidate.slice(0,2).map(r=>typeof r==="object"?{id:r.id,raceId:r.raceId,race_id:r.race_id,keys:Object.keys(r)}:r)});
   for(const race of candidate){
    const id=typeof race==="string"?race:(race.id||race.raceId||race.race_id);
    if(id)raceMap.set(String(id),{id:String(id),day:item.day,gameId:item.id});
   }
  }
 }
 const raceList=[...raceMap.values()].slice(0,10),results=[],skipped={noStarters:0,noHistory:0,noResults:0,lowCoverage:0,noWinner:0},raceFailures=[],raceDiagnostics=[];
 for(let i=0;i<raceList.length;i+=3){
  const batch=await Promise.allSettled(raceList.slice(i,i+3).map(async row=>{
   const race=await atgJson("races/"+encodeURIComponent(row.id)+"/extended"),starts=race.starts||race.starters||race.horses||[];
   if(!starts.length)return {skip:"noStarters",diag:{raceId:row.id,keys:Object.keys(race||{}),startKeys:[]}};
   const horses=starts.filter(s=>!(s.result?.scratched||s.scratched)).map(s=>{
    const finish=Number(s.result?.finishOrder??s.finishOrder??s.result?.place??s.place);
    return {...atgHorse({...s,distance:race.distance??race.raceDistance}),actualPlace:Number.isFinite(finish)&&finish>0&&finish<40?finish:null};
   });
   const eligible=horses.filter(h=>h.formSample>=3&&h.formIndex!=null&&h.actualPlace!=null);
   if(!eligible.length)return {skip:horses.some(h=>h.actualPlace!=null)?"noHistory":"noResults",diag:{raceId:row.id,keys:Object.keys(race||{}),starterCount:starts.length,starterKeys:Object.keys(starts[0]||{}),resultSample:starts[0]?.result||null}};
   if(eligible.length/Math.max(1,horses.length)<.8)return {skip:"lowCoverage"};
   const raw=eligible.map(h=>Math.exp((h.formIndex-75)/18)),sum=raw.reduce((x,y)=>x+y,0),market=eligible.filter(h=>h.poolPct!=null&&h.poolPct>0),marketSum=market.reduce((s,h)=>s+h.poolPct,0),hasMarket=market.length/eligible.length>=.8&&marketSum>0;
   eligible.forEach((h,j)=>{const fp=raw[j]/sum,mp=hasMarket?(h.poolPct||0)/marketSum:null;h.p=hasMarket?fp*.5+mp*.5:fp;});
   const pick=[...eligible].sort((x,y)=>y.p-x.p)[0],top3=new Set(eligible.filter(h=>h.actualPlace<=3)),marketPick=hasMarket?[...market].sort((x,y)=>y.poolPct-x.poolPct)[0]:null,brier=eligible.reduce((s,h)=>s+Math.pow(h.p-(h.actualPlace===1?1:0),2),0);
   return {value:{gameId:row.gameId,date:row.day,raceId:row.id,field:eligible.length,predictedWinner:pick.name,modelTop3:top3.has(pick),marketFavorite:marketPick?.name||null,marketTop3:marketPick?top3.has(marketPick):null,modelWin:pick.actualPlace===1,marketWin:marketPick?marketPick.actualPlace===1:null,hasMarket,brier:+(brier/eligible.length).toFixed(4)}};
  }));
  for(let k=0;k<batch.length;k++){const x=batch[k];if(x.status!=="fulfilled")raceFailures.push({raceId:raceList[i+k].id,error:String(x.reason?.message||x.reason).slice(0,180)});else if(x.value.skip){skipped[x.value.skip]++;if(x.value.diag)raceDiagnostics.push(x.value.diag);}else if(x.value.value)results.push(x.value.value);}
 }
 const marketRows=results.filter(x=>x.hasMarket),avg=(rows,key)=>rows.length?+(rows.filter(x=>x[key]).length/rows.length*100).toFixed(1):null;
 return {ok:true,source:"ATG Racinginfo",type:gameType,lookbackDays:scanDays,requestedDays:days,gamesFound:gameMap.size,gamesSelected:gameList.length,gamesChecked:gameList.length-gameFailures.length,gameFailures:gameFailures.slice(0,8),gameDiagnostics:gameDiagnostics.slice(0,8),calendarDiagnostics:calendarDiagnostics.slice(-10),racesFound:raceMap.size,racesChecked:raceList.length,raceFailures:raceFailures.slice(0,8),raceDiagnostics:raceDiagnostics.slice(0,8),validRaces:results.length,marketComparableRaces:marketRows.length,modelWinRate:avg(results,"modelWin"),marketFavoriteWinRate:avg(marketRows,"marketWin"),modelTop3Rate:avg(results,"modelTop3"),marketFavoriteTop3Rate:avg(marketRows,"marketTop3"),meanBrier:results.length?+(results.reduce((s,x)=>s+x.brier,0)/results.length).toFixed(4):null,skipped,results:results.slice(0,40),limitations:["Historiska resultat måste kunna kopplas till samma lopp och startlista för att räknas.","Endast lopp med minst 80% täckning av hästar med minst tre tidigare resultat ingår.","Testresultat är inte en garanti för framtida utfall."]};
}
export default {async fetch(request,env){
 const u=new URL(request.url);if(request.method==="OPTIONS")return new Response(null,{status:204,headers:CORS});if(request.method!=="GET")return json({ok:false,error:"Endast GET stöds."},405);
 try{
 if(u.pathname==="/v10/status")return json({
  ok:true,product:"BetAnalytikern",productTrack:"10.0",apiVersion:"5.3",releaseStage:"foundation",generatedAt:new Date().toISOString(),
  sources:{football:{provider:"ESPN",status:"available",markets:getOddsApiKey(env)||getApiFootballKey(env)?"Bookmaker odds provider configured":"No bookmaker API key configured"},trotting:{provider:"ATG Racinginfo",status:"available_unofficial",warning:"Public undocumented endpoint; coverage may vary"}},
  engines:{football:{method:"Weighted Poisson goal model",status:"experimental",usesXg:false,usesConfirmedLineups:false,calibrated:false},trotting:{method:"Historical form ranking",status:"experimental",calibrated:false}},
  evaluation:{football:{status:"scheduled_collection_enabled",cadence:"Every 6 hours",metrics:["top-pick accuracy","Brier score"],automatedWeightUpdates:false},trotting:{status:"manual_backtest_endpoint_available",automatedCollection:false}},
  roadmap:[{id:"data-quality",label:"Source freshness and completeness",status:"in_progress"},{id:"football-model",label:"Football model calibration and validation",status:"planned"},{id:"trotting-model",label:"Trotting historical validation",status:"planned"},{id:"value-engine",label:"Odds value and risk engine",status:"planned"},{id:"portfolio",label:"Bet history and bankroll tracking",status:"planned"},{id:"live",label:"Live match intelligence",status:"planned"}],
  principles:["Never fabricate missing data","Separate market probabilities from model probabilities","Show uncertainty and sample size","No automatic bet placement"]
 });
 if(u.pathname==="/health")return json({ok:true,service:"BetAnalytikern API",version:"27.1",footballSource:"ESPN fixtures + The Odds API / API-Football odds fallback",leagues:Object.keys(LEAGUES),odds:getOddsApiKey(env)?"The Odds API ansluten – kvot kontrolleras vid hämtning":getApiFootballKey(env)?"API-Football oddsreserv aktiverad":"INGEN ODDSNYCKEL – ODDS_API_KEY eller API_FOOTBALL_KEY krävs",oddsFallback:getApiFootballKey(env)?"API-Football reserv aktiv":"API-Football reserv saknas",oddsProviders:{theOddsApiConfigured:Boolean(getOddsApiKey(env)),apiFootballConfigured:Boolean(getApiFootballKey(env))},apiFootballOddsFallbackConfigured:Boolean(getApiFootballKey(env)),trotting:"ATG Racinginfo – publikt, inofficiellt API",analysis:"Poisson + marknadsjämförelse; oddsens färskhet och datakällestatus kontrolleras"});
 if(u.pathname==="/football/leagues")return json({ok:true,leagues:Object.entries(LEAGUES).map(([id,v])=>({id,...v}))});
 if(u.pathname==="/football/match-details"){
  const league=u.searchParams.get("league"),id=u.searchParams.get("id"),homeTeamId=u.searchParams.get("homeTeamId"),awayTeamId=u.searchParams.get("awayTeamId"),date=u.searchParams.get("date");
  if(!LEAGUES[league]||!id||!homeTeamId||!awayTeamId)return json({ok:false,error:"Matchens liga eller lag-ID saknas."},400);
  const formLeague=LEAGUES[league].formCode||LEAGUES[league].code;
  const [home,away]=await Promise.all([teamInjuries(formLeague,String(homeTeamId)).catch(()=>null),teamInjuries(formLeague,String(awayTeamId)).catch(()=>null)]);
  const match={id,leagueCode:league,homeTeamId,awayTeamId,date,state:"pre"};await attachLineups([match]);
  return json({ok:true,checkedAt:new Date().toISOString(),injuries:{home:home?{...home,unavailable:false}:{unavailable:true,players:[]},away:away?{...away,unavailable:false,players:[]}: {unavailable:true,players:[]}},lineups:match.lineups||{status:"unavailable",teams:[],source:"ESPN"}});
 }
 if(u.pathname==="/football/live"){
  const rawRequested=u.searchParams.get("date")||stockholmDateKey();
  const requested=normalizeISODate(rawRequested);
  if(!requested)return json({ok:false,error:"Ogiltigt datum. Använd ÅÅÅÅ-MM-DD eller DD/MM/ÅÅÅÅ i datumfältet."},400);
  const league=(u.searchParams.get("league")||"all").toLowerCase();
  const keys=league==="all"?[...CORE_ODDS_LEAGUES,"eflcup","coppaitalia","copadelrey"]: [league];
  if(keys.some(k=>!LEAGUES[k]))return json({ok:false,error:"Ogiltig liga."},400);
  const daysRaw=Number(u.searchParams.get("days")||1),days=Number.isInteger(daysRaw)?Math.min(5,Math.max(1,daysRaw)):1;
  const start=new Date(requested+"T00:00:00Z");
  if(!Number.isFinite(start.getTime()))return json({ok:false,error:"Ogiltigt datum."},400);
  const dates=Array.from({length:days},(_,i)=>{const d=new Date(start);d.setUTCDate(d.getUTCDate()+i);return d.toISOString().slice(0,10)});
  const cacheKey=keys.slice().sort().join(",")+"|"+dates.join(",");
  const cached=liveRangeCache.get(cacheKey);
  if(cached&&Date.now()-cached.at<60000)return json({...cached.data,cache:"hit"});
  const jobs=await Promise.all(dates.flatMap(date=>keys.map(async key=>{
   try{return {date,key,matches:await espnFixtures(key,date,date),error:null}}
   catch(e){return {date,key,matches:[],error:LEAGUES[key].name+": "+e.message}}
  })));
  const all=jobs.flatMap(x=>x.matches).sort((a,b)=>new Date(a.date)-new Date(b.date));
  const live=all.filter(x=>x.state==="in"),upcoming=all.filter(x=>x.state==="pre");
  await enrich(upcoming,keys);
  const oddsDiagnostics=await attachAvailableOdds(upcoming,keys,env);
  const screenshotOdds=attachUserScreenshotOdds(upcoming);
  if(screenshotOdds.matchedEvents){oddsDiagnostics.screenshotFallback=screenshotOdds;oddsDiagnostics.matchedEvents=(oddsDiagnostics.matchedEvents||0)+screenshotOdds.matchedEvents;}
  if(!getOddsApiKey(env)&&!getApiFootballKey(env))for(const m of upcoming)m.oddsStatus="Ingen oddsleverantör ansluten. Lägg till ODDS_API_KEY eller API_FOOTBALL_KEY i Cloudflare Worker Secrets.";
  const sourceErrors=jobs.filter(x=>x.error).map(x=>x.error);
  const data={ok:true,source:"ESPN"+(screenshotOdds.matchedEvents?" + Unibet-skärmbild (manuellt avlästa)":"")+(oddsDiagnostics?.provider?" + "+oddsDiagnostics.provider:""),updatedAt:new Date().toISOString(),dateFrom:dates[0],dateTo:dates[dates.length-1],days,fixtureCount:all.length,modelledCount:upcoming.filter(m=>m.model).length,oddsCount:upcoming.filter(m=>m.oddsAvailable).length,oddsDiagnostics,live,upcoming,sourceErrors,leagueCounts:keys.map(k=>({league:LEAGUES[k].name,count:all.filter(m=>m.leagueCode===k).length,error:sourceErrors.find(x=>x.startsWith(LEAGUES[k].name+":"))||null})),cache:"miss"};
  liveRangeCache.set(cacheKey,{at:Date.now(),data});
  if(liveRangeCache.size>30){const oldest=[...liveRangeCache.entries()].sort((a,b)=>a[1].at-b[1].at).slice(0,10);for(const [key] of oldest)liveRangeCache.delete(key);}
  return json(data);
 }

 if(u.pathname==="/football/fixtures"){
  const lp=(u.searchParams.get("league")||"all").toLowerCase(),keys=lp==="all"?Object.keys(LEAGUES):[lp];
  if(keys.some(k=>!LEAGUES[k]))return json({ok:false,error:"Ogiltig liga."},400);
  const rawStart=u.searchParams.get("date")||stockholmDateKey();
  const start=normalizeISODate(rawStart);
  if(!start)return json({ok:false,error:"Ogiltigt datum. Använd ÅÅÅÅ-MM-DD eller DD/MM/ÅÅÅÅ."},400);
  const results=await Promise.all(keys.map(async k=>{try{return await espnFixtures(k,start,start)}catch(e){return [{_sourceError:LEAGUES[k].name+": "+e.message}]}}));
  const errors=results.flat().filter(x=>x._sourceError).map(x=>x._sourceError),matches=results.flat().filter(x=>!x._sourceError).sort((a,b)=>new Date(a.date)-new Date(b.date));
  await enrich(matches,keys);
  const oddsDiagnostics=await attachAvailableOdds(matches,keys,env);
  if(!getOddsApiKey(env)&&!getApiFootballKey(env))for(const m of matches)m.oddsStatus="Ingen oddsleverantör ansluten. Lägg till ODDS_API_KEY eller API_FOOTBALL_KEY i Cloudflare Worker Secrets.";
  return json({ok:true,source:"ESPN"+(oddsDiagnostics?.provider?" + "+oddsDiagnostics.provider:""),dateFrom:start,days:1,leagues:keys.map(k=>LEAGUES[k].name),count:matches.length,oddsCount:matches.filter(m=>m.oddsAvailable).length,oddsDiagnostics,response:matches,sourceErrors:errors,notes:["ESPN hämtas datum för datum eftersom datumintervall ger HTTP 400.","Lagform hämtas från respektive lags spelschema.","Skador och bekräftade startelvor visas endast när separat datakälla ger verifierade uppgifter."]});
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
