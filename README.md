# BetAnalytikern AI 2.0

Mobilanpassat analysverktyg för fotboll och trav.

## Funktioner i version 2.0
- Fotboll: matchschema och resultat från football-data.org via en Cloudflare Worker.
- Fotboll: 1X2-kalkylator för förväntat värde (EV), baserad på egna sannolikheter och odds.
- Trav: systemkalkylator för V85, V75, V86, V64 och V65 med rad- och kostnadsberäkning.
- Lokalt rapportarkiv och rapportexport.
- API-token hålls som Worker Secret, inte i webbsidan.

## Begränsningar
- Fotbollskällan ger inte automatiskt odds, skador eller xG. Matchlista är inte en spelprognos.
- football-data.org kräver en token och har begränsningar i gratisplanen.
- Ingen verifierad, kostnadsfri och tillåten trav-API-källa är ansluten ännu. Travdata hämtas därför inte automatiskt.
- Automatisk uppdatering i webbläsaren fungerar bara medan sidan är öppen.

## Testgren
Arbetet ligger på grenen `version-2-test`. `main` och den nuvarande live-appen är inte ändrade.

## Cloudflare Worker
1. Skapa en Cloudflare Worker.
2. Klistra in `worker.js` och deploya.
3. Under Worker → Settings → Variables and Secrets, skapa en Secret med namnet `FOOTBALL_DATA_TOKEN`.
4. Värdet är token från https://www.football-data.org/client/register.
5. Kopiera Worker-URL:en till appens Inställningar och tryck Testa backend.

## Säkerhet och kostnad
Lösningen är avsedd att kunna användas med kostnadsfria nivåer. Kontrollera aktuella villkor och kvoter hos leverantörerna. Lägg aldrig API-token i `index.html`, GitHub eller i ett meddelande.
