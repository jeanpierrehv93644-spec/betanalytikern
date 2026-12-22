import fs from "node:fs";
import assert from "node:assert/strict";

const html = fs.readFileSync("index.html", "utf8");
const worker = fs.readFileSync("worker.js", "utf8");
const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
assert.ok(scripts.length >= 2, "Expected inline application scripts");
for (let i = 0; i < scripts.length; i++) {
  const attrs = scripts[i][1];
  if (/\btype\s*=\s*["']application\/(ld\+)?json["']/i.test(attrs)) continue;
  new Function(scripts[i][2]);
}
const marker = "export default ";
const exportAt = worker.indexOf(marker);
assert.ok(exportAt >= 0, "Cloudflare Worker default export is missing");
const workerObject = worker.slice(exportAt + marker.length).trim().replace(/;\s*$/, "");
new Function(worker.slice(0, exportAt) + "return (" + workerObject + ");");

const markup = html.replace(/<script\b[\s\S]*?<\/script>/gi, "");
const ids = [...markup.matchAll(/\bid=["']([^"']+)["']/g)].map(x => x[1]);
const duplicates = ids.filter((id, i) => ids.indexOf(id) !== i);
assert.deepEqual([...new Set(duplicates)], [], "Duplicate static HTML IDs found");
assert.ok(html.includes("BetAnalytikern AI 28.0"), "Expected the v28.0 release title");
assert.ok(html.includes("v28.0: one navigation path"), "Expected the consolidated touch navigation");
assert.ok(html.includes("id=\"dashboardRunAll\""), "Expected a visible dashboard refresh action");
assert.ok(!html.includes("/* 27.1: dashboard shortcuts"), "Legacy orphaned navigation code must be removed");
assert.ok(html.includes("api('/football/live?"), "Expected consolidated football live-feed request");
assert.match(html, /id="footballDays"/);
assert.match(worker, /function stockholmDateKey/);
console.log("Syntax and release checks passed:", scripts.length, "inline scripts;", ids.length, "static IDs.");
