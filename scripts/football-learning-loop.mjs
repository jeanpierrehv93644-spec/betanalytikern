const API = "https://betanalytikern-api-v2.jeanpierrehv93644.workers.dev";
const file = "data/football-history.json";
const fs = await import("node:fs/promises");
const today = new Date();
const firstDay = new Date(today.getTime() - 3 * 86400000);
const payload = { ok: true, source: "ESPN", response: [], sourceErrors: [] };
for (let offset = 0; offset < 7; offset++) {
  const day = new Date(firstDay);
  day.setUTCDate(day.getUTCDate() + offset);
  const date = day.toISOString().slice(0, 10);
  const url = API + "/football/fixtures?league=all&date=" + date + "&days=1";
  const response = await fetch(url, { headers: { accept: "application/json" } });
  if (!response.ok) throw new Error("Worker HTTP " + response.status + " for " + date);
  const part = await response.json();
  if (!part.ok || !Array.isArray(part.response)) throw new Error("Worker returned invalid fixture data for " + date);
  payload.response.push(...part.response);
  payload.sourceErrors.push(...(part.sourceErrors || []));
}

let db = { version: 1, updatedAt: null, source: "ESPN via BetAnalytikern Worker", forecasts: [] };
try { db = { ...db, ...JSON.parse(await fs.readFile(file, "utf8")) }; } catch {}
const byId = new Map((db.forecasts || []).map(x => [x.id, x]));
const normalize = providers => {
  const rows = (providers || []).filter(b => b?.decimal?.home && b?.decimal?.draw && b?.decimal?.away).map(b => {
    const raw = [1 / b.decimal.home, 1 / b.decimal.draw, 1 / b.decimal.away];
    const sum = raw.reduce((a, x) => a + x, 0);
    return raw.map(x => x / sum);
  });
  return rows.length ? [0,1,2].map(i => rows.reduce((a, r) => a + r[i], 0) / rows.length) : null;
};
let added = 0, settled = 0;
for (const match of payload.response) {
  if (!match.id) continue;
  const id = String(match.leagueCode || match.league || "football") + ":" + String(match.id);
  let row = byId.get(id);
  const state = String(match.state || "").toLowerCase();
  if (!row && state !== "post" && match.model && match.date) {
    const probabilities = [match.model.home, match.model.draw, match.model.away].map(x => Number(x) / 100);
    const total = probabilities.reduce((a, x) => a + x, 0);
    if (probabilities.every(x => Number.isFinite(x) && x >= 0 && x <= 1) && Math.abs(total - 1) < 0.03) {
      row = {
        id, eventId: String(match.id), league: match.league || match.leagueCode,
        home: match.home, away: match.away, kickoff: match.date,
        modelProbabilities: probabilities, marketProbabilities: normalize(match.oddsProviders),
        model: match.model.method || "Poisson", savedAt: new Date().toISOString(),
        actual: null, finalScore: null
      };
      db.forecasts.push(row); byId.set(id, row); added++;
    }
  }
  if (row && row.actual === null && state === "post") {
    const score = String(match.score || "").match(/(\d+)\s*[-:]\s*(\d+)/);
    if (score) {
      const home = Number(score[1]), away = Number(score[2]);
      row.actual = home > away ? 0 : home === away ? 1 : 2;
      row.finalScore = home + "-" + away;
      row.settledAt = new Date().toISOString();
      row.modelBrier = row.modelProbabilities.reduce((sum, p, i) => sum + (p - (i === row.actual ? 1 : 0)) ** 2, 0);
      if (row.marketProbabilities) row.marketBrier = row.marketProbabilities.reduce((sum, p, i) => sum + (p - (i === row.actual ? 1 : 0)) ** 2, 0);
      settled++;
    }
  }
}
db.forecasts = db.forecasts.slice(-5000);
const completed = db.forecasts.filter(x => Number.isInteger(x.actual));
const summary = (key) => {
  const rows = completed.filter(x => Array.isArray(x[key]));
  if (!rows.length) return null;
  const brier = rows.reduce((sum, x) => sum + x[key].reduce((z,p,i) => z + (p - (i === x.actual ? 1 : 0)) ** 2, 0), 0) / rows.length;
  const top = rows.filter(x => x[key].indexOf(Math.max(...x[key])) === x.actual).length / rows.length;
  return { matches: rows.length, topPickAccuracyPct: +(top * 100).toFixed(1), brier: +brier.toFixed(4) };
};
db.updatedAt = new Date().toISOString();
db.summary = { settledMatches: completed.length, model: summary("modelProbabilities"), market: summary("marketProbabilities") };
await fs.mkdir("data", { recursive: true });
await fs.writeFile(file, JSON.stringify(db, null, 2) + "\n");
console.log(JSON.stringify({ fixtures: payload.response.length, forecastsAdded: added, matchesSettled: settled, summary: db.summary }));
