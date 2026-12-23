import { useCallback, useEffect, useRef, useState } from "react";
import {
	Database,
	Download,
	Search,
	Star,
	RefreshCw,
	Upload,
	ClipboardCheck,
} from "lucide-react";
import {
	type Dataset,
	type Symbols,
	type Overview,
	type Manifest,
	type ImportResult,
	market,
	fields,
	encoded,
	message,
	describeQuality,
} from "./market";
import "./market.css";

const utc = (ago: number) =>
	new Date(Date.now() - ago * 86400000).toISOString().slice(0, 10);
const states: Record<string, string> = {
	running: "下載中",
	done: "已完成",
	cancelled: "已取消",
	cancelling: "取消中",
	failed: "失敗",
	interrupted: "中斷",
};
function Report({ item }: { item: Dataset }) {
	const [records, set] = useState<Manifest[]>([]),
		[offset, page] = useState(0);
	const [rows, show] = useState<string[][]>([]),
		[error, fail] = useState("");
	const [start, from] = useState(item.start.slice(0, 10)),
		[end, to] = useState(
			new Date(Date.parse(item.end) - 1000).toISOString().slice(0, 10),
		);
	const [target, change] = useState("");
	const query = new URLSearchParams({
		symbol: item.symbol,
		frame: item.frame,
		source: item.source,
	}).toString();
	const bars = `bars?${query}&start=${start}&end=${end}${target ? `&target=${target}` : ""}`;
	useEffect(() => {
		let active = true;
		market<Manifest[]>(`manifest?${query}&offset=${offset}`)
			.then((m) => {
				if (active) set(m);
			})
			.catch(() => fail("版本讀取失敗"));
		return () => {
			active = false;
		};
	}, [query, offset]);
	useEffect(() => {
		let active = true;
		show([]);
		fail("");
		market<{ rows: string[][] }>(`${bars}&limit=10`)
			.then((r) => {
				if (active) show(r.rows);
			})
			.catch((e) => {
				if (active) fail(e.message);
			});
		return () => {
			active = false;
		};
	}, [bars]);
	return (
		<section className="box pad">
			<h2>
				<ClipboardCheck />
				品質報告 · {item.symbol} {item.frame}
			</h2>
			<p>
				{item.source}　{item.count.toLocaleString()} 筆 · 缺漏 {item.gaps} ·{" "}
				{(item.bytes / 1024).toFixed(1)} KiB
			</p>
			<div className="controls">
				<label>
					查詢起日
					<input
						type="date"
						value={start}
						onChange={(e) => from(e.target.value)}
					/>
				</label>
				<label>
					查詢迄日
					<input type="date" value={end} onChange={(e) => to(e.target.value)} />
				</label>
				<label>
					完整聚合
					<select value={target} onChange={(e) => change(e.target.value)}>
						<option value="">原週期</option>
						{["1m", "5m", "15m", "1h", "4h", "1d"]
							.slice(
								["1m", "5m", "15m", "1h", "4h", "1d"].indexOf(item.frame) + 1,
							)
							.map((f) => (
								<option key={f}>{f}</option>
							))}
					</select>
				</label>
				<button
					type="button"
					onClick={async () => {
						const result = await fetch(
							`/api/market/${bars}&export=true&limit=100000`,
						);
						if (!result.ok) {
							fail("匯出失敗，請縮小至 10 萬筆內");
							return;
						}
						const link = document.createElement("a");
						link.download = `${item.symbol}-${target || item.frame}.csv`;
						link.href = URL.createObjectURL(await result.blob());
						link.click();
						setTimeout(() => URL.revokeObjectURL(link.href), 10000);
					}}
				>
					匯出 CSV
				</button>
			</div>
			{error && (
				<p role="alert" className="bad">
					{error}
				</p>
			)}
			<small>
				UTC ·{" "}
				{rows.length ? "前 10 筆預覽，左右滑動查看欄位" : "此期間無完整資料"}
			</small>
			{rows.length > 0 && (
				<div className="scroll">
					<table>
						<thead>
							<tr>
								{[
									"開盤時間",
									"開",
									"高",
									"低",
									"收",
									"成交量",
									"最早可用時間",
								].map((name) => (
									<th key={name}>{name}</th>
								))}
							</tr>
						</thead>
						<tbody>
							{rows.map((r) => (
								<tr key={r[0]}>
									{r.map((v, i) => (
										<td key={fields[i] || "available"}>
											{v.replace(/(\.\d*?[1-9])0+$|\.0+$/, "$1")}
										</td>
									))}
								</tr>
							))}
						</tbody>
					</table>
				</div>
			)}
			<h3>資料版本 · UTC</h3>
			{records.map((m) => (
				<details key={m.id}>
					<summary>
						#{m.id}　{m.start.slice(0, 10)}　{m.rows} 筆
					</summary>
					<p>{describeQuality(m.qa.file || m.qa)}</p>
					{m.qa.file && <p>檔案整體統計，分區變更 {describeQuality(m.qa)}</p>}
					{Object.entries(m.qa.cross).map(([f, c]) => (
						<p key={f}>
							與 {f} 比對 {c.compared} 筆 · 不符 {c.mismatch}
						</p>
					))}
					<p>寫入 {m.created} UTC</p>
					<p>{m.origin}</p>
					<p>{m.rights}</p>
					<code>Raw SHA-256　{m.raw}</code>
					<code>標準化 SHA-256　{m.digest}</code>
				</details>
			))}
			<div className="controls">
				{offset > 0 && (
					<button type="button" onClick={() => page(offset - 50)}>
						較新版本
					</button>
				)}
				{records.length === 50 && (
					<button type="button" onClick={() => page(offset + 50)}>
						較舊版本
					</button>
				)}
			</div>
		</section>
	);
}

export function MarketCenter({
	refreshKey,
	chart,
}: {
	refreshKey: object;
	chart: (d: Dataset) => void;
}) {
	const [info, set] = useState<Overview>(),
		[symbols, list] = useState<Symbols>(),
		[symbol, choose] = useState("BTCUSDT"),
		[q, search] = useState(""),
		[offset, page] = useState(0);
	const [frame, change] = useState("1m"),
		[start, from] = useState(utc(3)),
		[end, to] = useState(utc(2)),
		[force, recheck] = useState(false);
	const [notice, say] = useState(""),
		[err, fail] = useState(""),
		[busy, wait] = useState(false),
		[selected, pick] = useState(""),
		[revision, bump] = useState(0);
	const generation = useRef(0);
	const update = useCallback(async () => {
		const token = ++generation.current;
		const result = await market<Overview>("overview");
		if (token === generation.current) set(result);
	}, []);
	const active = info?.jobs.some((j) =>
		["running", "cancelling"].includes(j.status),
	);
	useEffect(() => {
		if (refreshKey) update().catch(() => fail("無法讀取市場資料"));
	}, [update, refreshKey]);
	useEffect(() => {
		if (!active) return;
		const id = setInterval(
			() => update().catch(() => fail("進度更新失敗")),
			1000,
		);
		return () => clearInterval(id);
	}, [active, update]);
	const query = `symbols?q=${encodeURIComponent(q)}&offset=${offset}&rev=${revision}`;
	useEffect(() => {
		let valid = true;
		const id = setTimeout(
			() =>
				market<Symbols>(query)
					.then((r) => {
						if (valid) list(r);
					})
					.catch(() => fail("搜尋失敗")),
			180,
		);
		return () => {
			valid = false;
			clearTimeout(id);
		};
	}, [query]);
	async function act(fn: () => Promise<string>) {
		wait(true);
		fail("");
		say("");
		try {
			say(await fn());
			await update();
			bump((n) => n + 1);
		} catch (e) {
			fail(e instanceof Error ? e.message : "操作失敗");
		} finally {
			wait(false);
		}
	}
	function download(spec: object) {
		return act(async () => {
			await market("download", spec);
			pick("");
			return "完成的日期會自動保留，可從中斷處續傳。";
		});
	}
	const watched = info?.watch.includes(symbol);
	const item =
		info?.datasets.find((d) => String(d.version) === selected) ||
		info?.datasets[0];
	return (
		<div className="market">
			<div className="desk">
				<section className="box pad">
					<h2>
						<Search />
						現貨商品
					</h2>
					<div className="controls">
						<input
							aria-label="搜尋商品"
							type="search"
							placeholder="搜尋代號或基礎資產"
							value={q}
							onChange={(e) => {
								search(e.target.value.toUpperCase());
								page(0);
							}}
						/>
						<button
							disabled={busy}
							type="button"
							onClick={() =>
								act(async () => {
									await market("sync", {});
									return "Binance 商品清單已同步";
								})
							}
						>
							<RefreshCw />
							同步商品
						</button>
					</div>
					<small>{symbols?.total || 0} 筆符合 · 含非交易中商品</small>
					<div className="symbolList">
						{symbols?.items.map((i) => (
							<button
								type="button"
								key={i.symbol}
								aria-pressed={symbol === i.symbol}
								onClick={() => choose(i.symbol)}
							>
								<b>{i.symbol}</b>
								<small>{i.status}</small>
							</button>
						))}
					</div>
					{!symbols?.items.length && <p>同步官方清單，或直接輸入交易對。</p>}
					<div className="controls">
						{offset > 0 && (
							<button type="button" onClick={() => page(offset - 24)}>
								上一頁
							</button>
						)}
						{(symbols?.total || 0) > offset + 24 && (
							<button type="button" onClick={() => page(offset + 24)}>
								下一頁
							</button>
						)}
					</div>
					<h3>自選清單</h3>
					<div className="controls">
						{info?.watch.length ? (
							info.watch.map((s) => (
								<button type="button" key={s} onClick={() => choose(s)}>
									{s}
								</button>
							))
						) : (
							<p>尚未加入商品</p>
						)}
					</div>
				</section>
				<section className="box pad">
					<h2>
						<Download />
						歷史資料
					</h2>
					<small>BINANCE SPOT　/　UTC 24×7</small>
					<div className="controls">
						<label>
							交易對
							<input
								value={symbol}
								maxLength={40}
								onChange={(e) => choose(e.target.value.toUpperCase().trim())}
							/>
						</label>
						<button
							type="button"
							// Wait for the initial list above this control to settle before touch input.
							disabled={busy || !symbol || !info || (!symbols && !err)}
							onClick={() =>
								act(async () => {
									await market("watch", { symbol, enabled: !watched });
									return watched ? "已移除" : "已加入自選";
								})
							}
						>
							<Star />
							{watched ? "移除自選" : "加入自選"}
						</button>
					</div>
					<div className="controls">
						{info?.frames.map((f) => (
							<button
								type="button"
								key={f}
								aria-pressed={frame === f}
								onClick={() => change(f)}
							>
								{f}
							</button>
						))}
					</div>
					<div className="controls">
						<label>
							開始日期
							<input
								type="date"
								value={start}
								max={end}
								onChange={(e) => from(e.target.value)}
							/>
						</label>
						<label>
							結束日期（含）
							<input
								type="date"
								value={end}
								min={start}
								max={utc(1)}
								onChange={(e) => to(e.target.value)}
							/>
						</label>
					</div>
					<label className="check">
						<input
							type="checkbox"
							checked={force}
							onChange={(e) => recheck(e.target.checked)}
						/>
						重新下載已完成日期，核對來源修訂
					</label>
					<button
						type="button"
						className="primary"
						disabled={
							busy ||
							active ||
							!symbol ||
							!start ||
							!end ||
							start > end ||
							end > utc(1)
						}
						onClick={() =>
							download({ symbol, frame, start, end, refresh: force })
						}
					>
						<Download />
						下載 / 增量更新
					</button>
					<p>僅供個人研究。依 Binance 使用條款，封存檔可能延後發布。</p>
				</section>
			</div>
			{(busy || notice || err) && (
				<p className={err ? "bad" : "feedback"} role="status">
					{busy ? "處理中…" : err || notice}
				</p>
			)}
			{info?.jobs.slice(0, 5).map((j, index) => (
				<div key={j.id} className="transfer">
					<div>
						<b>
							{j.spec.symbol} · {j.spec.frame}
						</b>
						　{states[j.status]}　{j.progress}/{j.total} 日 · 跳過 {j.skipped}{" "}
						日
						<p>
							{j.spec.start} — {j.spec.end} {j.error && message(j.error)}
						</p>
					</div>
					<progress value={j.progress} max={j.total} />
					{j.status === "running" ? (
						<button
							type="button"
							onClick={() =>
								act(async () => {
									await market(`cancel/${j.id}`, {});
									return "已送出取消要求";
								})
							}
						>
							取消下載
						</button>
					) : (
						["failed", "cancelled", "interrupted"].includes(j.status) &&
						!info.jobs
							.slice(0, index)
							.some(
								(other) =>
									other.spec.symbol === j.spec.symbol &&
									other.spec.frame === j.spec.frame &&
									other.spec.start === j.spec.start &&
									other.spec.end === j.spec.end,
							) && (
							<button
								type="button"
								disabled={active || busy}
								onClick={() =>
									download({
										...j.spec,
										start: new Date(
											Date.parse(j.spec.start) +
												Math.min(j.progress, j.total - 1) * 86400000,
										)
											.toISOString()
											.slice(0, 10),
									})
								}
							>
								續傳 {j.spec.symbol} · {j.spec.frame}
							</button>
						)
					)}
				</div>
			))}
			<details className="box pad">
				<summary>
					<Upload /> 匯入 CSV / Parquet
				</summary>
				<form
					onSubmit={(e) => {
						e.preventDefault();
						const data = new FormData(e.currentTarget);
						const file = data.get("file") as File;
						void act(async () => {
							const result = await market<ImportResult>("import", {
								symbol,
								frame,
								source: data.get("source"),
								license_note: data.get("license"),
								authorized: data.has("authorized"),
								fmt: file.name.toLowerCase().endsWith(".parquet")
									? "parquet"
									: "csv",
								mapping: Object.fromEntries(
									fields.map((k) => [k, data.get(k)]),
								),
								content: await encoded(file),
							});
							pick("");
							return `${describeQuality(result.qa)} · 未變更 ${result.versions.filter((v) => v.unchanged).length} 日`;
						});
					}}
				>
					<p>
						匯入至 {symbol} · {frame}。限 8 MiB、10 萬列。時間須為 UTC
						秒、毫秒、微秒或含時區的 ISO 時間。
					</p>
					<input
						aria-label="選擇資料檔"
						type="file"
						name="file"
						required
						accept=".csv,.parquet"
					/>
					<div className="controls">
						<label>
							來源代號
							<input
								required
								name="source"
								pattern="[a-zA-Z0-9_\-]{2,48}"
								placeholder="英數、底線或連字號"
							/>
						</label>
						<label>
							授權依據
							<input
								required
								name="license"
								minLength={4}
								placeholder="請勿輸入金鑰"
							/>
						</label>
					</div>
					<h3>對應原始欄名</h3>
					<div className="mapping">
						{fields.map((f) => (
							<label key={f}>
								{f}
								<input name={f} required defaultValue={f} />
							</label>
						))}
					</div>
					<label className="check">
						<input type="checkbox" name="authorized" required />
						我有權使用這份現貨資料，已核實來源及授權。
					</label>
					<button disabled={busy} type="submit">
						確認匯入
					</button>
				</form>
			</details>
			<section className="box pad">
				<h2>
					<Database />
					資料目錄
				</h2>
				{!info?.datasets.length && (
					<p>尚無歷史資料。下載或匯入後可查詢與檢視品質。</p>
				)}
				{info?.datasets.map((d) => (
					<button
						type="button"
						className="dataset"
						key={d.version}
						aria-pressed={item === d}
						onClick={() => pick(String(d.version))}
					>
						<b>
							{d.symbol} · {d.frame}
						</b>
						<small>{d.source}</small>
						{d.count.toLocaleString()} 筆{" "}
						<small>
							{d.start.slice(0, 16).replace("T", " ")} —{" "}
							{d.end.slice(0, 16).replace("T", " ")} UTC（不含）
						</small>
					</button>
				))}
			</section>
			{item && (
				<button className="primary" type="button" onClick={() => chart(item)}>
					開啟技術圖表 · {item.symbol} {item.frame}
				</button>
			)}
			{item && <Report key={item.version} item={item} />}
		</div>
	);
}
