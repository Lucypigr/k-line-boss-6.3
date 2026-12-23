"use strict";
const get = (s) => document.querySelector(s);
const file = get("#file");
const fields = {
	total: "淨報酬率",
	dd: "最大回撤",
	trades: "完整交易",
	cost: "交易成本",
	oos: "正式樣本外",
	final: "最終保留",
	stable: "窗口穩定度",
	robust: "參數穩健率",
	pbo: "PBO",
	dsr: "DSR",
};
function clearReport() {
	get("#result").hidden = true;
	for (const key of [
		"#title",
		"#state",
		"#dates",
		"#hash",
		"#metrics",
		"ul",
		"[role=alert]",
	])
		get(key).replaceChildren();
}
let revision = 0;
get("button").onclick = () => {
	revision++;
	clearReport();
	file.value = "";
};
file.onchange = async () => {
	const current = ++revision;
	clearReport();
	try {
		const blob = file.files[0];
		if (!blob || blob.size > 65536) throw Error();
		const d = JSON.parse(await blob.text());
		if (current !== revision) return;
		if (
			d.format !== "quantlab-summary-1" ||
			![
				"symbol",
				"frame",
				"name",
				"basis",
				"start",
				"end",
				"state",
				"hash",
			].every(
				(k) => typeof d[k] === "string" && d[k].length > 0 && d[k].length < 300,
			) ||
			!Array.isArray(d.notes) ||
			!d.notes.every((x) => typeof x === "string") ||
			!Number.isInteger(d.trades) ||
			d.trades < 0 ||
			![d.total, d.dd, d.cost].every(Number.isFinite)
		)
			throw Error();
		get("#title").textContent = [d.symbol, d.frame, d.name].join(" · ");
		get("#state").textContent = d.state;
		get("#dates").textContent = d.basis + "　" + d.start + " 至 " + d.end;
		get("#hash").textContent = d.hash;
		for (const [key, label] of Object.entries(fields)) {
			const v = d[key],
				isPct = !["trades", "cost"].includes(key);
			if (v != null && !Number.isFinite(v)) throw Error();
			const card = document.createElement("div"),
				value = document.createElement("strong");
			card.textContent = label;
			value.textContent =
				v == null
					? "未提供"
					: v.toLocaleString("zh-TW", {
							style: isPct ? "percent" : "decimal",
							maximumFractionDigits: 2,
						});
			card.append(value);
			get("#metrics").append(card);
		}
		for (const note of d.notes) {
			const li = document.createElement("li");
			li.textContent = note;
			get("ul").append(li);
		}
		get("#result").hidden = false;
		get("#result").scrollIntoView();
	} catch {
		clearReport();
		get("[role=alert]").textContent =
			"無法讀取，請選擇工作站匯出的手機報告 JSON（上限 64 KiB）。";
	}
};
