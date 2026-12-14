// BetAnalytikern AI – Cloudflare Worker API
// Free football fixtures via OpenLigaDB. This feed does NOT provide bookmaker odds,
// xG, injuries or predictive probabilities. Trav remains unavailable until a verified
// and permitted data provider is configured.

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type"
};

function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...CORS,
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...extra
    }
  });
}

function seasonFor(date) {
  return date.getUTCMonth() >= 6 ? date.getUTCFullYear() : date.getUTCFullYear() - 1;
}

export default {
  async fetch(request) {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS });
    }
    if (request.method !== "GET") {
      return json({ ok: false, error: "Endast GET-anrop stöds." }, 405);
    }

    if (url.pathname === "/health") {
      return json({
        ok: true,
        service: "BetAnalytikern API",
        version: "2.1-free",
        footballSource: "OpenLigaDB",
        footballCoverage: "Se tillgängliga ligor via /football/leagues",
        trotting: "not-configured"
      });
    }

    if (url.pathname === "/football/leagues") {
      try {
        const response = await fetch("https://api.openligadb.de/getavailableleagues", {
          headers: { "Accept": "application/json" },
          cf: { cacheTtl: 3600, cacheEverything: true }
        });
        if (!response.ok) return json({ ok: false, error: "OpenLigaDB HTTP " + response.status }, 502);
        const leagues = await response.json();
        return json({ ok: true, source: "OpenLigaDB", leagues });
      } catch (error) {
        return json({ ok: false, error: "Kunde inte hämta ligor.", detail: String(error) }, 502);
      }
    }

    if (url.pathname === "/football/fixtures") {
      const requestedDate = url.searchParams.get("date") || new Date().toISOString().slice(0, 10);
      const daysValue = Number(url.searchParams.get("days") || 7);
      const days = Number.isInteger(daysValue) ? Math.min(14, Math.max(1, daysValue)) : 7;

      if (!/^\\d{4}-\\d{2}-\\d{2}$/.test(requestedDate)) {
        return json({ ok: false, error: "Datum måste anges som YYYY-MM-DD." }, 400);
      }

      // OpenLigaDB uses league shortcuts. 78 is kept as a compatibility alias
      // for the original app's Bundesliga selector.
      const requestedLeague = (url.searchParams.get("league") || "78").toLowerCase();
      const league = requestedLeague === "78" ? "bl1" : requestedLeague;
      if (!/^[a-z0-9_-]{2,12}$/.test(league)) {
        return json({ ok: false, error: "Ogiltig ligakod." }, 400);
      }

      const start = new Date(requestedDate + "T00:00:00Z");
      const end = new Date(start.getTime() + days * 86400000);
      const season = Number(url.searchParams.get("season") || seasonFor(start));

      try {
        const response = await fetch(
          "https://api.openligadb.de/getmatchdata/" + encodeURIComponent(league) + "/" + season,
          { headers: { "Accept": "application/json" }, cf: { cacheTtl: 300, cacheEverything: true } }
        );
        if (!response.ok) {
          return json({ ok: false, error: "OpenLigaDB kunde inte leverera vald liga och säsong.", sourceStatus: response.status, league, season }, 502);
        }

        const raw = await response.json();
        if (!Array.isArray(raw)) return json({ ok: false, error: "Datakällan returnerade oväntat format." }, 502);

        const matches = raw
          .filter(match => {
            if (!match.matchDateTime) return false;
            const time = new Date(match.matchDateTime).getTime();
            return Number.isFinite(time) && time >= start.getTime() && time < end.getTime();
          })
          .map(match => ({
            id: match.matchID,
            home: match.team1?.teamName || "Okänt hemmalag",
            away: match.team2?.teamName || "Okänt bortalag",
            date: match.matchDateTimeUTC || match.matchDateTime,
            league: match.leagueName || league.toUpperCase(),
            status: match.matchIsFinished ? "FT" : "NS",
            source: "OpenLigaDB",
            result: match.matchResults?.length
              ? match.matchResults[match.matchResults.length - 1].pointsTeam1 + "-" + match.matchResults[match.matchResults.length - 1].pointsTeam2
              : null,
            odds: null
          }));

        return json({
          ok: true,
          source: "OpenLigaDB",
          league,
          season,
          dateFrom: requestedDate,
          days,
          count: matches.length,
          response: matches,
          limitations: [
            "Matchschema och resultat kan hämtas.",
            "Bookmakerodds, xG, skador och avstängningar ingår inte.",
            "Ingen vinstsannolikhet eller spelrekommendation beräknas utan tillräckligt underlag."
          ]
        });
      } catch (error) {
        return json({ ok: false, error: "Kunde inte hämta fotbollsdata.", detail: String(error?.message || error) }, 502);
      }
    }

    if (url.pathname === "/trotting/games") {
      return json({
        ok: false,
        status: "not-configured",
        error: "Ingen verifierad kostnadsfri travdatakälla är ansluten. Inga omgångar eller hästchanser hittas på."
      }, 503);
    }

    return json({ ok: false, error: "Endpoint hittades inte.", available: ["/health", "/football/leagues", "/football/fixtures", "/trotting/games"] }, 404);
  }
};
