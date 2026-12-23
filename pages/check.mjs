import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { history } from "./market.js";
const read = (name) => readFileSync("pages/dist/" + name, "utf8");
const release = JSON.parse(read("release.json"));
assert.equal(release.version, JSON.parse(readFileSync("package.json")).version);
if (process.env.GITHUB_SHA)
	assert.equal(release.commit, process.env.GITHUB_SHA);
assert.equal(release.strategies.length, 27);
assert.equal(release.meta.length, 37);
const { files } = JSON.parse(read("runtime.json"));
assert(files["packages/scanner.py"]);
assert(files["packages/scan_rules.py"]);
for (const path of Object.keys(files)) {
	assert(path.startsWith("packages/") && !path.includes("trading"));
}
for (const file of [
	"index.html",
	"m03/index.html",
	"m09-1/index.html",
	"compute.js",
	"runtime.json",
])
	assert(read(file).length);
for (const file of readdirSync("pages/dist", { recursive: true }))
	assert(!/\.sqlite|\.parquet|\.csv|\.env|\.git|report\.json/.test(file));
assert(read("index.html").includes("./assets/"));
const spec = {
	symbol: "BTCUSDT",
	frame: "1d",
	start: "2024-01-01",
	end: "2024-01-02",
};
const csv = (t) =>
	new Blob([
		"timestamp,open,high,low,close,volume\n1704067200,1,2,1,1,10\n" +
			t +
			",1,2,1,2,20",
	]);
assert.equal((await history(spec, csv(1704153600))).length, 2);
await assert.rejects(history(spec, csv(1704067200)));
await assert.rejects(
	history({ ...spec, frame: "1m", end: "2024-02-01" }, csv(1704153600)),
);
console.log(
	"Verified",
	release.commit,
	release.version,
	release.strategies.length,
);

// A read-only, public delta for publishing from GitHub when the local build host
// is offline. Only public entry points are eligible. Never include user data.
if (process.env.GITHUB_REPOSITORY === "Lucypigr/k-line-boss-6.3" &&
    process.env.GITHUB_REF === "refs/heads/scan/market") {
  await import("./public-delta.mjs");
}
