import type { Reading, Asset } from "./scanData";
import { humanLine } from "./ScanBuilder";
import { Curve } from "./Curve";
export type RadarRow = Partial<Reading> & {
	asset: Asset;
	status: string;
	id: string;
};
export type Report = {
	hash: string;
	symbol: string;
	frame: string;
	market: string;
	name: string;
	rule: string;
	end: number;
	stats: NonNullable<Reading["stats"]>;
	equity: number[];
};
const pct = (x: number | null | undefined) =>
	x == null ? "—" : `${(100 * x).toFixed(2)}%`;
const n = (x: number | null | undefined) =>
	x == null
		? "—"
		: Number(x.toPrecision(6)).toLocaleString("en-US", {
				maximumSignificantDigits: 6,
			});
const sectors: Record<string, [string, string]> = {
	"TW:2330": ["晶圓代工", "www.tsmc.com"],
	"TW:2303": ["晶圓代工", "www.umc.com"],
	"TW:6488": ["半導體材料", "www.sas-globalwafers.com"],
	"US:NVDA": ["晶片設計", "www.nvidia.com"],
	"US:AMD": ["晶片設計", "www.amd.com"],
	"US:IBM": ["企業科技", "www.ibm.com"],
	"US:MSFT": ["企業科技", "www.microsoft.com"],
	"US:TSM": ["晶圓代工", "www.tsmc.com"],
	BTC: ["比特幣", "bitcoin.org"],
	ETH: ["智能合約平台", "ethereum.org"],
	SOL: ["智能合約平台", "solana.com"],
	ADA: ["智能合約平台", "cardano.org"],
	XRP: ["支付網路", "xrpl.org"],
	DOGE: ["狗狗幣", "dogecoin.com"],
};
export function groupOf(a: Asset): [string, string] {
	if (a.industry) return [a.industry, a.industrySource || "匯入"];
	if (a.market !== "CRYPTO")
		return a.asset === "ETF"
			? ["ETF", a.source]
			: (sectors[`${a.market}:${a.symbol}`] ?? [
					a.asset === "stock" ? "股票 · 未分類" : "未分類",
					a.source,
				]);
	const m = a.symbol.match(/^(.+?)(USDT|USDC|FDUSD|BTC|ETH|BNB|EUR|TRY)$/);
	return m
		? (sectors[m[1]] ?? [`${m[2]} 計價`, "Binance"])
		: ["其他現貨", "Binance"];
}
export const current = (r: RadarRow) =>
	!!r.confirmed && !["過期", "已排除", "錯誤", "不相容"].includes(r.status);
export function aggregate(rows: RadarRow[]) {
	const used = new Set<string>();
	const active = rows
		.filter(current)
		.sort((a, b) => Number(b.confirmed) - Number(a.confirmed))
		.filter((r) => {
			if (used.has(r.asset.symbol)) return false;
			used.add(r.asset.symbol);
			return true;
		});
	const mean = (xs: number[]) =>
		xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
	function stats(xs: RadarRow[]) {
		const up = xs.filter((x) => Number(x.change) > 0).length,
			down = xs.filter((x) => Number(x.change) < 0).length;
		return {
			up,
			down,
			ratio: xs.length ? up / xs.length : null,
			change: mean(xs.map((x) => Number(x.change))),
			volume: mean(
				xs.flatMap((x) => (x.volumeChange == null ? [] : [x.volumeChange])),
			),
		};
	}
	const groups = new Map<string, RadarRow[]>();
	for (const r of active) {
		const name = groupOf(r.asset)[0];
		if (!groups.has(name)) groups.set(name, []);
		groups.get(name)?.push(r);
	}
	const all = stats(active);
	const ranked = Array.from(groups, ([name, xs]) => ({
		name,
		xs,
		...stats(xs),
	})).sort((a, b) => Number(b.change) - Number(a.change));
	return { all, active, ranked };
}
export function Board({
	rows,
	total,
	pick,
	group,
	filter,
	choose,
}: {
	rows: RadarRow[];
	total: number;
	group: string;
	pick: (x: string) => void;
	filter: string;
	choose: (x: string) => void;
}) {
	const { active, all, ranked } = aggregate(rows);
	const stamps = active.map((x) => Number(x.confirmed)),
		lo = Math.min(...stamps),
		hi = Math.max(...stamps);
	const stamp = (x: number) =>
		new Date(x * 1000).toISOString().slice(0, 16).replace("T", " ");
	return (
		<section className="rb">
			<div className="scanLine">
				<b>市場廣度</b>
				<small>
					有效 {active.length} / 母體 {total} ·{" "}
					{pct(total ? active.length / total : null)}
				</small>
			</div>
			{active.length ? (
				<>
					<div className="rbStrip">
						<i style={{ flex: all.up }} />
						<i style={{ flex: active.length - all.up - all.down }} />
						<i style={{ flex: all.down }} />
					</div>
					<div className="scanLine">
						<strong className="positive">↑ {all.up}</strong>
						<small>平 {active.length - all.up - all.down}</small>
						<strong className="negative">↓ {all.down}</strong>
					</div>
					<small>
						上漲 {pct(all.ratio)}　均漲跌 {pct(all.change)}　均量變化{" "}
						{pct(all.volume)}
						<br />
						確認 {stamp(lo)}
						{lo !== hi ? ` 至 ${stamp(hi)}` : ""} UTC
					</small>
					<div className="rbMetrics">
						{["多頭", "空頭", "接近觸發", "已觸發"].map((k) => (
							<button
								key={k}
								type="button"
								aria-pressed={k === filter}
								onClick={() => choose(filter === k ? "" : k)}
							>
								{k}
								<b>
									{
										active.filter((x) =>
											k === "已觸發"
												? x.matched
												: k === "接近觸發"
													? x.status === k
													: x.pulse === k,
										).length
									}
								</b>
							</button>
						))}
					</div>
					<details>
						<summary>族群強弱 · {ranked.length} 組</summary>
						<small>
							按漲跌由強到弱，點選查看成分與條件。相對強度為族群等權漲跌減本輪均值。
						</small>
						{ranked.map((g, i) => (
							<button
								type="button"
								className="rbGroup"
								key={g.name}
								aria-pressed={group === g.name}
								onClick={() => pick(group === g.name ? "" : g.name)}
							>
								<span>
									{i + 1}　{g.name} · {g.xs.length} 檔
								</span>
								<b className={Number(g.change) >= 0 ? "positive" : "negative"}>
									{pct(g.change)}
								</b>
								<small>
									相對 {pct(Number(g.change) - Number(all.change))} · 上漲{" "}
									{pct(g.ratio)} · 量 {pct(g.volume)}
								</small>
							</button>
						))}
						<small>
							採發行人與專案主題簡表或自備分類。未分類現貨依計價幣分組。來源見各檔。
						</small>
					</details>
					<small>
						多空依收盤與 20
						均線方向同向判定，非做空指令。只統計本輪有效行情，每檔取最新一份。量變化與漲跌比較前一根。
					</small>
				</>
			) : (
				<p>尚無有效收盤行情。過期資料僅供歷史查詢。</p>
			)}
		</section>
	);
}
export function Distance({ row: r, limit }: { row: RadarRow; limit: number }) {
	if (!r.checks) return null;
	const d = r.proximity;
	const inverse: Record<string, string> = {
		gt: "≤",
		ge: "<",
		lt: "≥",
		le: ">",
		eq: "≠",
	};
	return (
		<>
			<small>
				{groupOf(r.asset).join(" · ")}　量 {pct(r.volumeChange)} ·{" "}
				{r.pulse ?? "趨勢不足"}
			</small>
			{current(r) && d != null && limit > 0 && (
				<div className="rbGap">
					<span>
						接近度 {Math.max(0, 100 - (100 * d) / limit).toFixed(0)}% · 非機率
					</span>
					<progress value={Math.max(0, limit - d)} max={limit} />
				</div>
			)}
			<details>
				<summary>目前值、目標與失效條件</summary>
				{r.checks.map((c, i) => (
					<div className="rbCheck" key={JSON.stringify([c.rule, i])}>
						<b>
							{i + 1} · {c.frame} ·{" "}
							{c.met == null ? "資料不足" : c.met ? "成立" : "未成立"}
						</b>
						<p>{humanLine(c.rule)}</p>
						目前 {n(c.left)} ／ 目標 {n(c.target)}
						{c.op === "between" ? `（${n(c.right)} 至 ${n(c.high)}）` : ""}
						<br />
						<small>
							{!c.met &&
								(c.gap == null
									? "未提供連續距離"
									: `距離 ${n(c.gap)}${c.unit}`)}{" "}
							·{" "}
							{c.timing === "recent"
								? `近 ${c.duration} 根內無命中即失效`
								: c.op === "up" || c.op === "down"
									? "下一根未再交叉即失效"
									: c.op === "between"
										? "離開區間即失效"
										: "未達條件即失效（目前界線 " +
											inverse[c.op] +
											" " +
											n(c.right) +
											"）"}
						</small>
					</div>
				))}
			</details>
		</>
	);
}
export function Reports({ items }: { items: Report[] }) {
	return (
		<section className="scanCard">
			<h2>個別策略 · 歷史回測</h2>
			<p>
				僅保留這台裝置最近 30
				份結果。樣本外須看私人工作站的統計驗證。模擬與實盤分帳，未連線時無法判定。
			</p>
			{!items.length && <p>點掃描結果的「一鍵回測」開始累積紀錄。</p>}
			{items.map((r, i) => (
				<details key={r.hash} open={i === 0}>
					<summary>
						{r.symbol} · {r.frame} · {r.name}
					</summary>
					<small>
						{r.market} · {new Date(r.end * 1000).toISOString().slice(0, 16)} UTC
						· {r.hash.slice(0, 10)}
						<br />
						{r.rule}
					</small>
					<Curve stats={{ ...r.stats, equity: r.equity }} />
					<p>
						手續費 {n(r.stats.fees)} · 淨報酬 {pct(r.stats.total)}
					</p>
				</details>
			))}
		</section>
	);
}
