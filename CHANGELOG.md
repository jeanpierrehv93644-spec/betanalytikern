## 26.3 – Tre färdiga fotbollskuponger
- Överst på Fotboll visas tre färdiga kupongförslag: huvudförslag med 3–5 matcher, högoddsare med upp till 5 matcher och favoritkupong med upp till 10 matcher.
- Kupongerna visas i önskad ordning och innehåller matchval, sannolikheter och förklaringar från tillgängligt modellunderlag.
- Varje kupong visar en ungefärlig kombinerad sannolikhet. Totalodds visas bara när samtliga matcher har verifierade odds; kombinerad sannolikhet anges som en approximation.
- Backend har API-Football som reservkälla för pre-match 1X2-odds när The Odds API:s kvot är förbrukad. Kräver Cloudflare Worker Secret `API_FOOTBALL_KEY`.
- Reservkällan hämtar odds per datum med cache och använder leverantörens uppdateringstid för färskhetskontroll. Tillgängligheten varierar per liga och match.

## 26.2 – Tre kupongstrategier direkt i Fotboll
- Fotboll-fliken börjar nu med kupongcentret, före matchfilter och matchlista.
- Alla tre strategier visas direkt: Försiktig, Balanserad och Offensiv.
- Kupongkorten visar modellens förklaring, 1/X/2-fördelning, förväntade mål och oddsunderlag där det finns.
- Aktiv kupong visas efter strategikorten; befintliga knappar och sparade kuponger behålls.
- Backend begränsar den djupa formanalysen till sex kommande matcher och tar bort en dubbel reservhämtning per lag för att minska Cloudflare-subrequests.
- Fel från externa datakällor visar nu värd och eventuellt felmeddelande i stället för enbart HTTP-status.

## 26.1 – Kupongen först och tydligare datakontroll
- Startsidan visar kupongcentret direkt under varumärkesraden; den långa gamla hero-/statusdelen döljs.
- Tog bort den gamla separata statusremsan som hade en felaktig referens till en odefinierad variabel.
- Matchdatafel visas direkt i kupongens datastatus med faktiskt felmeddelande.
- Frontend behåller oddsdiagnostik från Worker och skiljer mellan saknad nyckel, leverantörsfel och matcher som inte kunde matchas.
- Odds-cache nycklas per liga och datumintervall; odds för en tidigare period återanvänds inte för en ny period.
- Försiktig namnmatchning hanterar vanliga namnvarianter med tidsgräns för att undvika felaktiga matchkopplingar.

## 26.0 – Enklare och mer professionell användarupplevelse
- Startsidan har skrivits om med tydligare svenska rubriker, färre tekniska etiketter och en tydlig huvudåtgärd.
- Huvudförslaget lyfts fram som primärt val; högodds- och favoritstrategier ligger bakom en separat utfällbar sektion.
- Match- och kupongkort får större text, tydligare informationshierarki och mer lättlästa förklaringar.
- Dubbla informationspaneler och äldre utvecklingsstatus döljs från standardvyn för att minska brus utan att ta bort datalogik eller funktioner.
- Mobilanpassning, tryckytor, kontrast och tangentbordsfokus har förbättrats.

## 25.12 – AI-huvudkupong och datumstyrda odds
- Ny huvudkupong visas först på startsidan och väljer 3–5 matcher efter högsta bedömda sannolikhet, med marknadsdata när färska odds finns.
- Huvudkupongen fylls inte ut med slumpval om modellunderlaget inte räcker; modellprognoser utan marknadsodds märks som experimentella.
- Oddsfrågor avgränsas till matchernas faktiska starttider och samtliga valda ligor med oddsnyckel söks, inte bara fem.

## 25.11 – Fix av renderloop och systemkontroll
- Åtgärdar en rekursiv renderkedja mellan livescorepanelen och startsidans matchyta som orsakade `Maximum call stack size exceeded`.
- Systemkontrollen använder samma femdagarsintervall som matchhämtningen.
- Knappkontrollen tar hänsyn till knappar som kopplas via `addEventListener`.
- Oddsdiagnostiken visar antal returnerade evenemang och hur många som kunde matchas mot matchlistan.

# BetAnalytikern AI — versionslogg

## 25.10 – Synlig felsökning av bookmakerodds
- Fotbollsvyn visar nu oddsleverantörens faktiska diagnostik efter hämtning.
- Skiljer på saknad API-nyckel, API-fel, inga evenemang, omatchade matcher och ofullständiga 1–X–2-priser.
- Visar hur många odds-evenemang som hämtats och hur många som matchats mot ESPN-fixturerna.
- Gör det möjligt att se om problemet ligger i Cloudflare-konfigurationen, oddsleverantören eller matchkopplingen utan att gissa.

## 25.9 – Skarpare kvalitetskrav för fotbollskupongen
- Kupongbyggaren kan använda redan hämtade kommande matcher från livepanelen om matchanalysen ännu inte har körts separat.
- Marknadssannolikheten räknas om enbart från kompletta odds med tidsstämpel, högst tre timmar gamla.
- Minst tre spelbolag krävs; odds som saknar tidsstämpel eller är framtidsdaterade sorteras bort.
- Spelförslag kräver minst fem historiska matcher per lag, tillräcklig tabell-/motståndsjustering, minst fyra procentenheters övertag och positivt förväntat värde.
- När inget spel kvalificerar visas en sammanfattning av varför matcher sorterades bort.

## 25.8 – Fotbollsanalys över flera matchdagar
- Fotbollsanalysen kan nu hämta 1, 3 eller 5 dagar framåt från valt startdatum.
- Hämtningen inkluderar föregående UTC-kalenderdag för att fånga sena matcher på svensk lokal kväll.
- Matcherna dedupliceras och filtreras efter svensk kalenderdag innan analys och kupongförslag.
- Resultatytan visar antal matcher med modellanalys och kompletta bookmakerodds samt eventuella källfel.

## 25.7 – Svenska datum och tidszoner
- Frontendens standarddatum och systemkontroll använder svensk lokal kalenderdag.
- Cloudflare Worker använder Europe/Stockholm för standarddatum, travkalender och historiskt backtest.
- Detta minskar risken att match- och travsökningar hamnar på fel kalenderdag runt midnatt.

## 25.0 — samlad release
- Ny kompakt datakvalitetspanel med antal kommande matcher, live-matcher, färska odds och modellanalyser.
- Manuell uppdateringsknapp som använder samma livescore-/matchflöde som appen.
- Tydligare status när data är ny, behöver uppdateras eller är gammal.
- Responsiv panel som fungerar på mobil och större skärmar.
- Versionsmärkning uppdaterad till 25.0.

## 24.9
- Tillgängligare statusyta med tydliga etiketter och fel-/varningslägen.

## 24.8
- Datastatusen kopplas till den befintliga sekvensskyddade livescore-uppdateringen så att äldre svar inte ska ersätta nyare resultat.

## 24.7
- Oddsstatus räknar endast kompletta 1-X-2-odds med verifierbar tidsstämpel och högst 180 minuters ålder.

## 24.6
- Separat räknare för matcher med användbar modellanalys; saknade modeller räknas inte som prognoser.

## 24.5
- Färskhetsbedömning visar när senaste lyckade hämtning börjar bli gammal.

## 24.4
- Manuell uppdatering tillgänglig direkt från översikten.

## 24.3
- Ny översiktspanel för datakvalitet och täckning.

## 24.2
- Dubbletter tas bort från matchlistan med match-ID som primär nyckel och lag/datum som reservnyckel.

## 24.1
- API-anrop får en 20-sekunders tidsgräns och ett begripligt felmeddelande i stället för att kunna fastna obegränsat.

## 25.1 – Odds synliga direkt på matchkorten
- Bookmakeroddsen 1/X/2 visas nu direkt på matchkorten utan att användaren behöver öppna detaljpanelen.
- När odds saknas visas backendens faktiska oddsstatus i kortet i stället för en tom yta.
- Samma tydliga oddsrad visas i både livescore/matchflödet och fotbollsanalysen.
- Detta förbättrar presentationen och felsökningen; faktisk oddsdata kräver fortfarande en aktiv och fungerande oddsleverantörsnyckel i Cloudflare Worker.

## 25.2 – Diagnostik och robust matchning av bookmakerodds
- Backend returnerar oddsdiagnostik per liga: antal evenemang från oddsleverantören, antal matchade matcher, bookmakerposter och eventuella API-fel.
- Matchkopplingen hanterar vanliga klubbprefix och suffix samt tidszonsskillnader vid matchning av lag och avsparkstid.
- Om inga odds matchas visas den faktiska felorsaken på matcherna i stället för ett generiskt tomt oddsmeddelande.

## 25.3 – Alla kupongknappar går att trycka på
- Kupongbyggarnas knappar är aktiva även innan matchdata hunnit laddas; vid otillräckligt underlag visas en förklaring i stället för en låst knapp.
- Knappar för sparade kuponger är alltid tryckbara och förklarar när ingen sparad kupong finns.
- Enhetliga tryckytor, touch-hantering och synlig tangentbordsfokus för knappar och interaktiva element.

## 25.4 – Inbyggd systemkontroll
- Ny systemkontroll i Inställningar testar appens huvudflikar och identifierar uppenbart okopplade ID-knappar.
- Testar backendens hälsokontroll, fotbollsdata, oddsdiagnostik och travdata.
- Visar tydligt antal godkända kontroller och konkreta felorsaker utan att ändra kuponger eller placera spel.
- Alla externa testanrop har 15 sekunders timeout.

## 25.5 – Speljournal och resultatuppföljning
- Ny lokal journal för faktiskt placerade spel med match/spel, odds, insats och utfall.
- Resultat, netto, ROI, träffprocent och väntande spel beräknas automatiskt.
- Väntande spel kan markeras som vinst, förlust eller ogiltigt; poster kan tas bort.
- Journalen sparas lokalt på enheten och skickar eller placerar inga spel.

## 25.6 – Export och säkerhetskopiering av speljournal
- Speljournalen kan exporteras som CSV för kalkylblad och uppföljning.
- JSON-säkerhetskopia kan laddas ned och återställas på en annan enhet.
- Återställning validerar poster, undviker dubbletter och begränsar datamängden.
- CSV-export skyddar kalkylblad från att tolka användartext som formler.
