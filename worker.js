// BetAnalytikern AI – Cloudflare Worker
// Free data mode: OpenLigaDB (coverage is limited; currently Bundesliga only).
// Trav endpoint intentionally reports unavailable until a lawful, verified free feed is configured.

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...CORS, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

function dateKey(value) {
  if (!value) return "";
  return String(value).slice(0, 10);
}

export default {
  async fetch(request) {
    if (request.method === "OPTIONS") return new Response(null, { headers: CORS });
    const url = new URL(request.url);
    if (request.method !== "GET") return json({ error: "Endast GET stöds." }, 405);

    if (url.pathname === "/health") {
      return json({ ok: true, service: "BetAnalytikern API", version: "2.0-free", footballSource: "OpenLigaDB", trotting: "not-configured" });
    }

    if (url.pathname === "/football/fixtures") {
      const requestedDate = dateKey(url.searchParams.get("date")) || new Date().toISOString().slice(0, 10);
      const daysRaw = Number(url.searchParams.get("days") || 7);
      const days = Number.isInteger(daysRaw) ? Math.min(14, Math.max(1, daysRaw)) : 7;
      const endDate = new Date(requestedDate + "T00:00:00Z");
      endDate.setUTCDate(endDate.getUTCDate() + days - 1);
      const endKey = endDate.toISOString().slice(0, 10);
      const league = url.searchParams.get("league") || "78";
      // OpenLigaDB's free public feed does not cover every league in the app's selector.
      if (league !== "78") {
        return json({
          error: "Den kostnadsfria datakällan stöder just nu endast Bundesliga. Övriga ligor kräver en separat verifierad datakälla.",
          supportedLeague: "Bundesliga",
          source: "OpenLigaDB"
        }, 422);
      }
      const year = requestedDate ? Number(requestedDate.slice(0, 4)) : new Date().getUTCFullYear();
      if (!Number.isInteger(year) || year < 2000 || year > 2100) return json({ error: "Ogiltigt datum." }, 400);
      try {
        const upstream = await fetch(`https://www.openligadb.de/api/getmatchdata/bl1/${year}`, {
          headers: { "Accept": "application/json", "User-Agent": "BetAnalytikernAI/2.0" },
          cf: { cacheTtl: 300, cacheEverything: true },
        });
        if (!upstream.ok) return json({ error: `OpenLigaDB svarade med HTTP ${upstream.status}.` }, 502);
        const matches = await upstream.json();
        if (!Array.isArray(matches)) return json({ error: "Datakällan returnerade ett oväntat format." }, 502);
        const normalized = matches
          .filter(m => {
            const matchDate = dateKey(m.matchDateTimeUTC || m.matchDateTime);
            return matchDate >= requestedDate && matchDate <= endKey;
          })
          .map(m => ({
            id: m.matchID,
            home: m.team1?.teamName || "Okänt hemmalag",
            away: m.team2?.teamName || "Okänt bortalag",
            date: m.matchDateTimeUTC || m.matchDateTime || null,
            league: m.leagueName || "Bundesliga",
            status: m.matchIsFinished ? "FT" : "NS",
            source: "OpenLigaDB",
            result: m.matchResults?.length ? m.matchResults[m.matchResults.length - 1].pointsTeam1 + "-" + m.matchResults[m.matchResults.length - 1].pointsTeam2 : null,
            odds: null
          }));
        return json({ response: normalized, source: "OpenLigaDB", count: normalized.length, note: `Matcher från ${requestedDate} till ${endKey}. Inga odds, xG, skador eller vinstsannolikheter ingår.` });
      } catch (error) {
        return json({ error: "Kunde inte hämta fotbollsdata.", detail: String(error?.message || error) }, 502);
      }
    }

    if (url.pathname === "/trotting/games") {
      return json({
        error: "Ingen verifierad kostnadsfri travdatakälla är ansluten ännu. Därför visas inga omgångar eller spelrekommendationer.",
        configured: false,
        required: ["officiell startlista", "hästarnas historiska prestationer", "aktuella odds"]
      }, 501);
    }

    return json({ error: "Endpoint hittades inte." }, 404);
  },
};
