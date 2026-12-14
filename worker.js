/**
 * BetAnalytikern AI 2.0 — Cloudflare Worker
 * Configure FOOTBALL_DATA_TOKEN as a Worker Secret.
 * No third-party key is exposed to the browser.
 */
const JSON_HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, OPTIONS",
  "access-control-allow-headers": "Content-Type"
};
const reply = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: JSON_HEADERS });

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") return new Response(null, { headers: JSON_HEADERS });
    if (request.method !== "GET") return reply({ error: "Method not allowed" }, 405);

    if (url.pathname === "/health") {
      return reply({
        ok: true,
        version: "2.0.0",
        footballConfigured: Boolean(env.FOOTBALL_DATA_TOKEN),
        trottingConfigured: false,
        note: "Travdata är inte ansluten. Ingen travdata eller ranking fabriceras."
      });
    }

    if (url.pathname === "/football/fixtures") {
      if (!env.FOOTBALL_DATA_TOKEN) {
        return reply({
          error: "FOOTBALL_DATA_TOKEN saknas.",
          setup: "Skapa ett kostnadsfritt konto hos football-data.org och lägg API-token som Worker Secret med namnet FOOTBALL_DATA_TOKEN."
        }, 503);
      }
      const dateFrom = url.searchParams.get("dateFrom") || url.searchParams.get("date") || new Date().toISOString().slice(0, 10);
      const dateTo = url.searchParams.get("dateTo") || dateFrom;
      const competition = url.searchParams.get("competition") || "";
      const validDate = /^\d{4}-\d{2}-\d{2}$/;
      if (!validDate.test(dateFrom) || !validDate.test(dateTo)) {
        return reply({ error: "Datum måste anges som YYYY-MM-DD." }, 400);
      }
      const params = new URLSearchParams({ dateFrom, dateTo });
      if (competition && competition !== "ALL") params.set("competitions", competition);
      const endpoint = "https://api.football-data.org/v4/matches?" + params.toString();
      try {
        const upstream = await fetch(endpoint, {
          headers: { "X-Auth-Token": env.FOOTBALL_DATA_TOKEN, "Accept": "application/json" },
          cf: { cacheTtl: 120, cacheEverything: true }
        });
        const body = await upstream.json().catch(() => ({}));
        if (!upstream.ok) {
          return reply({
            error: body.message || body.error || ("Football-data svarade HTTP " + upstream.status),
            upstreamStatus: upstream.status,
            hint: upstream.status === 403 ? "Den valda tävlingen kan saknas i gratisplanen." :
              upstream.status === 429 ? "Gränsen för API-anrop är nådd. Vänta innan nästa hämtning." : "Kontrollera token och API-status."
          }, upstream.status);
        }
        return reply({
          source: "football-data.org",
          fetchedAt: new Date().toISOString(),
          count: body.count || (body.matches || []).length,
          matches: (body.matches || []).map(m => ({
            id: m.id,
            utcDate: m.utcDate,
            status: m.status,
            matchday: m.matchday,
            competition: m.competition && m.competition.name,
            competitionCode: m.competition && m.competition.code,
            homeTeam: m.homeTeam && m.homeTeam.name,
            awayTeam: m.awayTeam && m.awayTeam.name,
            score: m.score && m.score.fullTime
          }))
        });
      } catch (error) {
        return reply({ error: "Kunde inte nå fotbollskällan.", detail: String(error) }, 502);
      }
    }

    if (url.pathname === "/trotting/games") {
      return reply({
        error: "Ingen verifierad kostnadsfri travdatakälla är ansluten ännu.",
        sourceConfigured: false,
        note: "Vi visar därför inga automatiska startlistor, hästbedömningar eller spelråd. Travmodulen kan användas manuellt tills en laglig och tillförlitlig datakälla har verifierats."
      }, 501);
    }

    return reply({ error: "Endpoint hittades inte." }, 404);
  }
};
