import { Curve } from "./Curve";
import type { Performance } from "./scanData";
import { useEffect, useRef, useState } from "react";
import { ShieldCheck, Radio, OctagonPause } from "lucide-react";
import "./trading.css";
type Order = {
	id: string;
	side: string;
	qty: string;
	limit: string;
	symbol: string;
	status: string;
	filled: string;
	at: number;
	tif: string;
};
type Data = {
	mode: string;
	profile: string;
	active: boolean;
	session: string;
	warning: string;
	signed: boolean;
	account: string;
	checked: number;
	assets: Record<string, { free: string; locked: string }>;
	choices: { id: string; name: string; symbol: string; frame: string }[];
	performance: Performance | null;
	config: {
		daily: number;
		exposure: number;
		principal: number;
		symbol: string;
		frame: string;
		strategy: string;
		cap: number;
		loss: number;
		position: number;
	};
	ticket: Order | null;
	quote: Record<string, string>;
	marks: Record<string, string>;
	book: null | {
		cost: string;
		fees: Record<string, string>;
		daily: { limit: number; pnl: string; locked: boolean };
		cash: string;
		position: string;
		realized: string;
		signal: string;
		rounds: number;
		orders: Order[];
		alerts: { at: number; message: string }[];
		fills: {
			key: string;
			price: string;
			side: string;
			qty: string;
			fee: string;
			asset: string;
			at: number;
		}[];
	};
};
async function api(body?: object): Promise<Data> {
	const r = await fetch("/api/trading", {
		method: body ? "POST" : "GET",
		headers: { "Content-Type": "application/json", "X-QuantLab": "research" },
		body: JSON.stringify(body),
		keepalive: true,
		signal: AbortSignal.timeout(25000),
	});
	const x = await r.json();
	if (!r.ok)
		throw Error(
			typeof x.detail === "string" ? x.detail : "請檢查商品、金額及精度",
		);
	return x;
}
const fmt = (x: string) =>
	Number(x).toLocaleString("zh-TW", { maximumFractionDigits: 8 });
const when = (x: number) =>
	new Date(x).toLocaleString("zh-TW", { hour12: false });
function PaperHistory() {
	const [rows, update] =
			useState<
				{
					symbol: string;
					strategy: string;
					identity: string;
					fees: Record<string, string>;
					position: string;
					performance: Performance | null;
				}[]
			>(),
		[error, fail] = useState(false);
	return (
		<details
			className="spotBox"
			onToggle={async (e) => {
				if (!e.currentTarget.open) return;
				try {
					fail(false);
					const r = await fetch("/api/trading/paper-reports");
					if (!r.ok) throw Error();
					update(await r.json());
				} catch {
					fail(true);
				}
			}}
		>
			<summary>各策略模擬紀錄 · 獨立帳本</summary>
			{error ? (
				<p>暫時無法讀取帳本</p>
			) : !rows ? (
				<p>載入中</p>
			) : !rows.length ? (
				<p>尚無本機模擬成交。</p>
			) : (
				rows.map((row) => (
					<details key={row.identity}>
						<summary>
							{row.symbol} · {row.strategy || "人工"} ·{" "}
							{row.identity.slice(0, 8)}
						</summary>
						{row.performance ? (
							<Curve stats={row.performance} />
						) : (
							<p>舊帳本欠缺平倉累計資料</p>
						)}
						<small>
							持倉 {row.position} · 累計費用{" "}
							{Object.entries(row.fees)
								.map(([k, v]) => [fmt(v), k].join(" "))
								.join(" / ") || "—"}
						</small>
					</details>
				))
			)}
			<p>
				按完整平倉後的已實現淨值計算，不含未平倉損益。費用包含未平倉交易。實盤須從私人專用帳戶核對。
			</p>
		</details>
	);
}
export default function Trading() {
	const [d, set] = useState<Data>(),
		[error, warn] = useState(""),
		[busy, wait] = useState(false);
	const [mode, select] = useState("PAPER"),
		[symbol, pick] = useState("BTCUSDT"),
		[frame, period] = useState("1m"),
		[strategy, choose] = useState("");
	const [risk, limit] = useState({
		cap: 100,
		position: 500,
		loss: 50,
		daily: 50,
		exposure: 100,
		principal: 100500,
	});
	const [side, direction] = useState("BUY"),
		[qty, size] = useState(""),
		[price, at] = useState(""),
		[approval, approve] = useState(""),
		[tif, duration] = useState("IOC");
	const ref = useRef(""),
		seq = useRef(0);
	useEffect(() => {
		let disposed = false;
		api()
			.then((x) => {
				if (!disposed) {
					set(x);
					ref.current = x.session;
				}
			})
			.catch(() => warn("無法連接本機交易後端"));
		function halt() {
			if (ref.current)
				void api({ session: ref.current, action: "stop" }).catch(() => {});
		}
		window.addEventListener("pagehide", halt);
		return () => {
			disposed = true;
			window.removeEventListener("pagehide", halt);
			halt();
		};
	}, []);
	useEffect(() => {
		if (!d?.active) return;
		const session = d.session;
		const t = setInterval(() => {
			if (document.hidden || busy) return;
			const id = seq.current;
			api({ action: "beat", session })
				.then((x) => {
					if (seq.current === id) set(x);
				})
				.catch(() => {
					if (seq.current === id) {
						warn("連線中斷，請核對帳戶。");
						api()
							.then((x) => {
								if (seq.current === id) {
									set(x);
									ref.current = x.session;
								}
							})
							.catch(() => {});
					}
				});
		}, 4000);
		return () => clearInterval(t);
	}, [d?.active, d?.session, busy]);
	async function send(action: string, extra: object = {}) {
		const id = ++seq.current;
		wait(true);
		warn("");
		approve("");
		try {
			const x = await api({ session: d?.session, action, ...extra });
			if (id === seq.current) {
				set(x);
				ref.current = x.session;
				if (action === "select") {
					at("");
					size("");
					duration("IOC");
				}
			}
		} catch (e) {
			if (id === seq.current) {
				warn(e instanceof Error ? e.message : "連線中斷，請核對帳戶");
				try {
					const x = await api();
					set(x);
					ref.current = x.session;
				} catch {
					warn("無法確認狀態，請直接核對交易所，勿重送");
				}
			}
		} finally {
			if (id === seq.current) wait(false);
		}
	}
	const b = d?.book,
		q = d?.quote,
		m = d?.marks,
		o = d?.ticket;
	const live = d?.mode.startsWith("LIVE");
	const phrase = o && [o.side, o.symbol, o.qty, "@", o.limit].join(" ");
	const strategies = d?.choices.filter(
		(x) => mode !== "LIVE_AUTO" || /^e\d+$/.test(x.id),
	);
	return (
		<section className="spot">
			<div className="spotTop">
				<strong>
					<Radio size={18} />{" "}
					{d
						? b
							? `${d.mode} · ${d.profile === "TESTNET" ? "測試網" : live ? "真實資金" : "本機模擬"} · ${d.active ? "運作中" : "已停止"}`
							: "RESEARCH · 未連接"
						: "連接中…"}
				</strong>
				{b && (
					<button type="button" className="panic" onClick={() => send("stop")}>
						<OctagonPause size={18} />
						緊急停止
					</button>
				)}
			</div>
			{error && <p role="alert">{error}</p>}
			{d?.warning && <p role="alert">{d.warning}</p>}
			{d && !b && <PaperHistory />}
			{d && !b && (
				<div className="spotBox">
					<h3>
						<ShieldCheck size={19} /> 帳戶與風控
					</h3>
					<div className="spotGrid">
						<label>
							交易帳戶
							<select
								value={mode}
								onChange={(e) => {
									select(e.target.value);
									choose("");
								}}
							>
								<option value="PAPER">
									{d.profile === "TESTNET"
										? "Binance 測試網"
										: "PAPER · 本機模擬"}
								</option>
								<option
									value="LIVE_MANUAL"
									disabled={d.profile !== "LIVE_MANUAL"}
								>
									LIVE · 人工實盤
								</option>
								<option value="LIVE_AUTO" disabled={d.profile !== "LIVE_AUTO"}>
									LIVE · 自動實盤
								</option>
							</select>
						</label>
						<label>
							Binance 現貨
							<input
								value={symbol}
								onChange={(e) => pick(e.target.value.toUpperCase())}
							/>
						</label>
						<label>
							策略
							<select
								value={strategy}
								disabled={mode === "LIVE_MANUAL"}
								onChange={(e) => {
									const x = strategies?.find((x) => x.id === e.target.value);
									choose(e.target.value);
									if (x?.symbol) {
										pick(x.symbol);
										period(x.frame);
									}
								}}
							>
								<option value="">
									{mode === "LIVE_AUTO" ? "請選擇提名策略" : "人工限價委託"}
								</option>
								{strategies?.map((x) => (
									<option key={x.id} value={x.id}>
										{x.name} · {x.id}
									</option>
								))}
							</select>
						</label>
						<label>
							收盤週期
							<select
								disabled={!strategy}
								value={frame}
								onChange={(e) => period(e.target.value)}
							>
								{["1m", "5m", "15m", "1h", "4h", "1d"].map((x) => (
									<option key={x}>{x}</option>
								))}
							</select>
						</label>
						{(
							[
								"cap",
								"position",
								"loss",
								"daily",
								"exposure",
								"principal",
							] as const
						).map((k, i) => (
							<label key={k}>
								{
									[
										"單筆上限",
										"持倉上限",
										"最大損失",
										"每日虧損上限",
										"總曝險上限 %",
										"單筆風險預算",
									][i]
								}
								<input
									type="number"
									min="1"
									inputMode="numeric"
									value={risk[k]}
									onChange={(e) =>
										limit({ ...risk, [k]: Number(e.target.value) })
									}
								/>
							</label>
						))}
					</div>
					<p>
						現貨無槓桿，保證金不適用。總曝險以獨立帳本淨值百分比計。單筆風險按買入本金加
						0.5% 緩衝。其餘限額以報價幣計。模擬帳戶每組獨立起始 10,000，成交費率
						0.1%。自動實盤須通過統計驗證、提名、同設定模擬平倉及本機授權。
					</p>
					<button
						className="action"
						type="button"
						disabled={busy}
						onClick={() =>
							send("select", { mode, strategy, frame, symbol, ...risk })
						}
					>
						{busy ? "處理中…" : "連接並核對"}
					</button>
				</div>
			)}
			{d && b && q && m && (
				<>
					<div className="spotBox">
						<h3>
							{q.symbol}　{d.account ? `••${d.account}` : "模擬帳本"}　
							{d.config.strategy || "人工"}
						</h3>
						<p>
							帳本 · 單筆 {d.config.cap} ／ 持倉 {d.config.position} ／ 損失{" "}
							{d.config.loss} {q.quote}
						</p>
						<div className="spotGrid">
							{[
								["買一", q.bid],
								["賣一", q.ask],
								[`淨值 · ${q.quote}`, m.equity],
								["現金", b.cash],
								[q.base, b.position],
								["部位 %", m.weight],
								["持倉成本", b.cost],
								[
									"平均成本",
									Number(b.position)
										? String(Number(b.cost) / Number(b.position))
										: "—",
								],
								["當日損益", b.daily.pnl],
								["總損益", m.pnl],
								["已實現", b.realized],
								["浮動損益", m.unrealized],
							].map(([k, v]) => (
								<div key={k}>
									<small>{k}</small>
									<strong>{v === "—" ? v : fmt(v)}</strong>
								</div>
							))}
						</div>
						<p>
							UTC 日損限額 {b.daily.limit} ·{" "}
							{b.daily.locked ? "已鎖定" : "依觀測損益"} · 曝險上限{" "}
							{d.config.exposure}% · 單筆風險預算 {d.config.principal}
							。現貨帳戶無保證金。
							<br />
							費用{" "}
							{Object.entries(b.fees)
								.map(([asset, v]) => `${fmt(v)} ${asset}`)
								.join(" / ") || "尚無成交"}
							<br />
							深度快照 {when(Number(q.at))} ·
							只計本交易對。離開即停止，停機不平倉。更改設定請先中斷連接。
						</p>
						<details>
							<summary>
								{live
									? "實盤"
									: d.profile === "TESTNET"
										? "測試網"
										: "本機模擬"}{" "}
								· {d.config.strategy || "人工"} 績效
							</summary>
							{d.performance ? (
								<Curve stats={d.performance} />
							) : (
								<p>舊帳本缺少完整平倉紀錄</p>
							)}
							<small>
								按完整平倉的已實現淨值計算。未平倉損益另列，無法推算盤中回撤。
							</small>
						</details>
						{d.signed && (
							<details>
								<summary>帳戶各幣餘額 · {when(d.checked)}</summary>
								{Object.entries(d.assets).map(([k, v]) => (
									<p key={k}>
										{k} 可用 {v.free} ／ 凍結 {v.locked}
									</p>
								))}
							</details>
						)}
						{d.config.strategy && (
							<p>
								{d.config.frame} · {b.signal} ／ 完整模擬或交易 {b.rounds} 回
							</p>
						)}
						{!d.active && (
							<>
								{d.signed && (
									<label>
										輸入本機終端機本次確認碼
										<input
											autoComplete="off"
											value={approval}
											onChange={(e) => approve(e.target.value)}
										/>
									</label>
								)}
								<button
									type="button"
									className={live ? "panic" : "action"}
									disabled={busy}
									onClick={() => send("arm", { approval })}
								>
									{live
										? "確認風控並啟用實盤"
										: d.signed
											? "啟用測試網"
											: "開始模擬"}
								</button>
								<button
									type="button"
									disabled={busy}
									onClick={() => send("select", { mode: "RESEARCH" })}
								>
									中斷連接
								</button>
							</>
						)}
					</div>
					{d.active && !d.config.strategy && (
						<div className="spotBox">
							<h3>限價委託</h3>
							<div className="spotGrid">
								<label>
									方向
									<select
										value={side}
										onChange={(e) => direction(e.target.value)}
									>
										<option value="BUY">買入</option>
										<option value="SELL">賣出</option>
									</select>
								</label>
								<label>
									有效期間
									<select
										value={tif}
										onChange={(e) => duration(e.target.value)}
									>
										<option value="IOC">立即成交或取消</option>
										{!d.signed && <option value="GTC">持續掛單</option>}
									</select>
								</label>
								<label>
									限價
									<input
										inputMode="decimal"
										placeholder={side === "BUY" ? q.ask : q.bid}
										value={price}
										onChange={(e) => at(e.target.value)}
									/>
								</label>
								<label>
									數量
									<input
										inputMode="decimal"
										placeholder={q.step}
										value={qty}
										onChange={(e) => size(e.target.value)}
									/>
								</label>
							</div>
							<button
								type="button"
								onClick={() => at(side === "BUY" ? q.ask : q.bid)}
							>
								帶入對手價
							</button>
							<button
								type="button"
								disabled={busy}
								onClick={() => send("preview", { price, qty, tif, side })}
							>
								預覽委託
							</button>
							{o && (
								<div className="ticket">
									<strong>
										{phrase} · {o.tif}
									</strong>
									<p>
										只確認這張預覽單，15 秒有效。
										{d.signed ? "請輸入上方完整委託（不含 IOC）。" : ""}
									</p>
									{d.signed && (
										<input
											aria-label="逐筆確認"
											value={approval}
											onChange={(e) => approve(e.target.value)}
										/>
									)}
									<button
										type="button"
										className={live ? "panic" : "action"}
										disabled={busy}
										onClick={() => send("confirm", { token: o.id, approval })}
									>
										{live
											? "確認實盤送出"
											: d.signed
												? "確認測試網送出"
												: "確認模擬委託"}
									</button>
								</div>
							)}
						</div>
					)}
					<div className="spotBox">
						<h3>委託與成交</h3>
						{[...b.orders].reverse().map((x) => (
							<div className="spotRow" key={x.id}>
								{when(x.at)} · {x.side} {x.filled} / {x.qty} @ {x.limit} ·{" "}
								{x.status}
								{["NEW", "PARTIALLY_FILLED"].includes(x.status) && (
									<button
										type="button"
										disabled={busy}
										onClick={() => send("cancel", { token: x.id })}
									>
										撤單
									</button>
								)}
								<small>{x.id}</small>
							</div>
						))}
						{!b.orders.length && <p>尚無委託</p>}
						<details>
							<summary>逐筆成交與費用（{b.fills.length}）</summary>
							{[...b.fills].reverse().map((x) => (
								<p key={x.key}>
									{when(x.at)} · {x.side} {x.qty} @ {x.price} · 費用{" "}
									{fmt(x.fee)} {x.asset}
								</p>
							))}
						</details>
						<details>
							<summary>風控通知（{b.alerts.length}）</summary>
							{b.alerts.map((x) => (
								<p key={x.at}>
									{when(x.at)} · {x.message}
								</p>
							))}
						</details>
					</div>
				</>
			)}
		</section>
	);
}
