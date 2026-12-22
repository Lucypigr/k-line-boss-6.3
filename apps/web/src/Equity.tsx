import { useEffect, useState } from "react";
import {
	Star,
	Search,
	ChartCandlestick,
	RefreshCw,
	Download,
} from "lucide-react";
import { encoded, type Dataset } from "./market";
import "./equity.css";
type Security = {
	symbol: string;
	venue: string;
	name: string;
	asset: string;
	listed: string;
	star: number;
	active: number;
};
type Data = Dataset &
	Security & {
		history: { id: number; hash: string; created: string }[];
		feed: string;
		events: unknown[];
		strategies: Record<string, string>;
	};
type Info = {
	items: Security[];
	datasets: Data[];
	count: number;
	currency: string;
	opened: boolean;
	iex: boolean;
	hours: number[] | null;
};
const key = (s: Security) => ({ symbol: s.symbol, venue: s.venue });
export default function Equity({
	region,
	chart,
}: {
	region: string;
	chart: (d: Dataset) => void;
}) {
	const tw = region === "TW",
		url = `/api/equity/${region}`;
	const [info, set] = useState<Info>(),
		[query, search] = useState(""),
		[star, watch] = useState(false),
		[version, refresh] = useState(0),
		[stock, pick] = useState<Security>(),
		[msg, note] = useState(""),
		[busy, wait] = useState(false);
	const [start, from] = useState("2025-01-01"),
		[end, to] = useState("2025-12-31");
	const selected = stock || info?.items[0];
	useEffect(() => {
		const c = new AbortController();
		const timer = setTimeout(
			() =>
				fetch(
					`${url}?q=${encodeURIComponent(query)}&star=${star}&v=${version}`,
					{
						signal: c.signal,
					},
				)
					.then((r) => {
						if (!r.ok) throw Error();
						return r.json();
					})
					.then(set)
					.catch(() => {
						if (!c.signal.aborted) note("讀取失敗");
					}),
			120,
		);
		return () => {
			clearTimeout(timer);
			c.abort();
		};
	}, [query, star, url, version]);
	async function send(op: string, body: object) {
		wait(true);
		note("處理中，請稍候…");
		try {
			const r = await fetch(`${url}/${op}`, {
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					"X-QuantLab": "research",
				},
				body: JSON.stringify(body),
			});
			const data = await r.json();
			if (!r.ok)
				throw Error(
					typeof data.detail === "string"
						? data.detail
						: "請核對資料格式與必填欄位",
				);
			refresh((x) => x + 1);
			note(
				op === "sync"
					? `同步完成 · ${data} 檔`
					: op === "save"
						? `已核對版本 · ${data.slice(0, 12)}`
						: "已更新",
			);
			if (op === "register") {
				pick(undefined);
				search(String(Reflect.get(body, "symbol")));
			}
		} catch (e) {
			note((e as Error).message);
		} finally {
			wait(false);
		}
	}
	return (
		<section className="market eq">
			<div className="eqHead">
				<div>
					<small>
						{tw ? "TWSE + TPEx" : "US EQUITIES"}　/　{info?.currency}　·　
						{info?.opened ? "正常時段" : "非交易時段"}
					</small>
					<h2>{tw ? "台股" : "美股"}日線資料庫</h2>
					<p>
						{tw
							? "台北 09:00 – 13:30 · 整股 1,000 · T+2"
							: "紐約 09:30 – 16:00 · 整股 · 依日期 T+1 / T+2"}
						　
						{info?.hours
							?.map((x) => new Date(x * 1000).toISOString().slice(11, 16))
							.join(" – ")}{" "}
						{info?.hours ? " UTC" : "今日休市"}
					</p>
				</div>
				<button type="button" disabled={busy} onClick={() => send("sync", {})}>
					<RefreshCw />
					同步主檔
				</button>
			</div>
			{msg && (
				<p role="status" className="eqMsg">
					{msg}
				</p>
			)}
			<div className="desk">
				<div className="box pad">
					<h2>
						商品搜尋 <small>{info?.count.toLocaleString()} 檔</small>
					</h2>
					<div className="eqSearch">
						<Search />
						<input
							aria-label="搜尋股票"
							placeholder={tw ? "代號或中文名稱" : "Ticker or name"}
							value={query}
							onChange={(e) => {
								search(e.target.value);
								pick(undefined);
							}}
						/>
						<button
							type="button"
							aria-pressed={star}
							onClick={() => {
								watch(!star);
								pick(undefined);
							}}
						>
							<Star />
							自選
						</button>
					</div>
					<div className="eqList">
						{info?.items.map((x) => (
							<div key={x.venue + x.symbol}>
								<button
									type="button"
									aria-pressed={
										selected?.symbol === x.symbol && selected.venue === x.venue
									}
									onClick={() => pick(x)}
								>
									<b>{x.symbol}</b>
									<div>
										{x.name}
										<small>
											{x.venue} · {x.asset}
											{!x.active ? " · 歷史或手動" : ""}
										</small>
									</div>
								</button>
								<button
									type="button"
									aria-label={`收藏 ${x.symbol}`}
									disabled={busy}
									aria-pressed={!!x.star}
									onClick={() => send("watch", key(x))}
								>
									<Star fill={x.star ? "currentColor" : "none"} />
								</button>
							</div>
						))}
					</div>
					{!info?.items.length && <p>無符合商品。可同步主檔或手動登錄。</p>}
					<details>
						<summary>登錄歷史或自有商品</summary>
						<form
							onSubmit={(e) => {
								e.preventDefault();
								const v = Object.fromEntries(new FormData(e.currentTarget));
								void send("register", { ...v, listed: v.listed || null });
							}}
						>
							<select name="venue" aria-label="交易所">
								{(tw
									? ["TWSE", "TPEX"]
									: ["NYSE", "NASDAQ", "ARCA", "AMEX", "BATS"]
								).map((v) => (
									<option key={v}>{v}</option>
								))}
							</select>
							<select name="asset" aria-label="類別">
								<option>stock</option>
								<option>ETF</option>
							</select>
							<input name="symbol" placeholder="代號（大寫）" required />
							<input name="name" placeholder="商品名稱" required />
							<label>
								上市日（可空白）
								<input type="date" name="listed" />
							</label>
							<button disabled={busy} type="submit">
								新增商品
							</button>
						</form>
					</details>
					<p>主檔為目前快照，歷史下市樣本可能不完整。請留意生存者偏差。</p>
				</div>
				<div>
					<div className="box pad">
						<h2>
							{selected?.symbol || "日線行情"}　<small>{selected?.name}</small>
						</h2>
						{selected && (
							<p>
								{selected.venue} · {selected.asset}　上市日{" "}
								{selected.listed || "待確認"}
							</p>
						)}
						<div className="controls">
							<label>
								起日
								<input
									type="date"
									value={start}
									onChange={(e) => from(e.target.value)}
								/>
							</label>
							<label>
								迄日
								<input
									type="date"
									value={end}
									onChange={(e) => to(e.target.value)}
								/>
							</label>
							<button
								className="eqGo"
								type="button"
								disabled={
									!selected ||
									busy ||
									(!tw && !info?.iex && selected.symbol !== "IBM")
								}
								onClick={() =>
									selected && send("save", { ...key(selected), start, end })
								}
							>
								<Download />
								下載或補齊
							</button>
						</div>
						<p>
							{tw
								? "TWSE 採股數，TPEx 月報以張換算，非精確股數。"
								: "Alpaca Basic · IEX 單一市場 " +
									(info?.iex
										? "後端已設定"
										: "未設定 · IBM 可使用 Alpha Vantage demo") +
									"。不代表 SIP 全市場。"}
						</p>
						{!tw && (
							<details>
								<summary>後端金鑰設定</summary>
								<p>
									可在本機終端執行 python station.py start --iex
									隱藏輸入。或在啟動服務的環境設定 APCA_API_KEY_ID 與
									APCA_API_SECRET_KEY，再重新啟動。請勿貼入網頁或儲存庫。僅請求
									IEX 歷史行情。
								</p>
							</details>
						)}
						{selected && (
							<details key={selected.symbol}>
								<summary>匯入授權 CSV 或 Parquet</summary>
								<p>
									date,open,high,low,close,volume ·
									當地日期、原始未調整價格、股數
								</p>
								<form
									onSubmit={async (e) => {
										e.preventDefault();
										const v = new FormData(e.currentTarget),
											f = v.get("file") as File;
										try {
											await send("save", {
												...key(selected),
												fmt: f.name.endsWith(".parquet") ? "parquet" : "csv",
												content: await encoded(f),
												license: v.get("license"),
												authorized: v.has("rights"),
											});
										} catch (err) {
											note(String(err));
										}
									}}
								>
									<input
										type="file"
										name="file"
										accept=".parquet,.csv"
										required
									/>
									<input
										name="license"
										placeholder="來源及授權依據"
										required
										minLength={4}
									/>
									<label>
										<input type="checkbox" required name="rights" />{" "}
										確認有權使用未調整日線
									</label>
									<button type="submit" disabled={busy}>
										匯入日線
									</button>
								</form>
							</details>
						)}
					</div>
					<div className="box pad">
						<h2>
							歷史版本 <small>{info?.datasets.length} 組</small>
						</h2>
						{info?.datasets.map((d) => (
							<div className="eqItem" key={d.source + d.symbol + d.version}>
								<div className="eqHead">
									<div>
										<b>
											{d.symbol} · {d.name}
										</b>
										<p>
											{d.venue} / {d.feed}　{d.count} 根 · 缺 {d.gaps}　v
											{d.version}
										</p>
										<p>
											{d.start.slice(0, 10)} —{" "}
											{new Date(Date.parse(d.end) - 1)
												.toISOString()
												.slice(0, 10)}
										</p>
									</div>
									<button
										type="button"
										disabled={!!d.gaps}
										onClick={() => chart(d)}
									>
										<ChartCandlestick />
										圖表
									</button>
								</div>
								<details>
									<summary>
										公司行為 {d.events.length} 筆 · 版本與可用性
									</summary>
									{d.history.map((v) => (
										<p key={v.id}>
											v{v.id}　{v.created} UTC　{v.hash.slice(0, 16)}
										</p>
									))}
									<p>僅日線，停用分鐘、當沖、零股、盤外及融券。</p>
									{[...new Set(Object.values(d.strategies))].map((label) => (
										<p key={label}>
											{label}　
											{Object.keys(d.strategies)
												.filter((k) => d.strategies[k] === label)
												.join(" · ")}
										</p>
									))}
									<form
										onSubmit={(e) => {
											e.preventDefault();
											try {
												const events = JSON.parse(
													String(new FormData(e.currentTarget).get("events")),
												);
												if (!Array.isArray(events)) throw Error();
												void send("save", { ...key(d), feed: d.feed, events });
											} catch {
												note("請填入事件 JSON 陣列");
											}
										}}
									>
										<label>
											完整事件清單 · JSON
											<textarea
												name="events"
												rows={6}
												defaultValue={JSON.stringify(d.events, null, 2)}
											/>
										</label>
										<p>
											{
												'[{"kind":"cash","ex":"2025-03-18","pay":"2025-04-10","amount":1,"source":"來源說明"}]'
											}
											　格式範例，請查核實際公告。
										</p>
										<button disabled={busy} type="submit">
											另存事件版本
										</button>
									</form>
								</details>
							</div>
						))}
						<p>公司行為完整度未認證，僅供研究。各市場分幣別獨立計算。</p>
					</div>
				</div>
			</div>
		</section>
	);
}
