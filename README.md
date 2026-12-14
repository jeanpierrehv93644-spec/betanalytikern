# BetAnalytikern AI 2.0

Mobilanpassat analysverktyg för fotboll och trav.

## Vad som fungerar i version 2.0
- Fotboll: hämtar matchschema/resultat från football-data.org via en Cloudflare Worker.
- Fotboll: 1X2-kalkylator för förväntat värde (EV), baserad på användarens egna sannolikheter och odds.
- Trav: systemkalkylator för V85, V75, V86, V64 och V65 med rad- och kostnadsberäkning.
- Lokalt rapportarkiv och export av rapport.
- API-nyckeln hålls i Worker Secret, inte i webbsidan.

## Viktiga begränsningar
- Fotbollskällan ger inte automatiskt odds, skador eller xG. Matchlista är inte en spelprognos.
- Gratisplanen hos football-data.org har begränsade turneringar/anrop och kräver en token.
- Ingen verifierad, kostnadsfri och tillåten trav-API-källa är ansluten ännu. Travdata hämtas därför inte automatiskt och appen hittar inte på startlistor eller ranking.
- Automatisk uppdatering i webbläsaren fungerar bara medan sidan är öppen. Schemalagda körningar när mobilen är stängd kräver separat schemaläggning.

## Publicering och installation
Arbetet ligger på grenen `version-2-test`. Den publicerade `main)-grenen och nuvarande live-app är inte ändrade.
För att testa grenen via GitHub Pages kan den väljas under Settings → Pages → Build and deployment → Branch. Byt inte livegrenen förrän testet är godkänt.

## Cloudflare Worker
1. Skapa en Cloudflare Worker.
2. Klistra in innehållet från `worker.js` och deploya.
3. I Worker → Settings → Variables and Secrets, skapa en Secret med namnet `FOOTBALL_DATA_TOKEN`.
4. Värdet är din token från https://www.football-data.org/client/register.
5. Kopiera Worker-URL:en och klistra in den i appens Inställningar.
6. Tryck Testa backend. /health ska svara OK och visa om fotbollstoken finns.

## Kostnad och säkerhet
Lösningen är byggd för att kunna användas med kostnadsfria nivåer. Kontrollera alltid aktuella villkor och kvoter hos leverantörerna. Lägg aldrig API-token i `index.html`, GitHub eller i ett meddelande.
