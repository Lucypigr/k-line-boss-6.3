import type { Performance } from "./scanData";
const n = (x: number | null, rate = false) =>
	x == null
		? "N/A"
		: rate
			? x.toLocaleString("zh-TW", {
					style: "percent",
					minimumFractionDigits: 2,
					maximumFractionDigits: 5,
				})
			: x.toLocaleString("zh-TW", { maximumFractionDigits: 5 });
export function Curve({ stats: s }: { stats: Performance }) {
	const lo = Math.min(...s.equity),
		hi = Math.max(...s.equity);
	return (
		<div style={{ paddingBlock: 10 }}>
			<div
				style={{
					display: "grid",
					gridTemplateColumns: "1fr 1fr",
					gap: 6,
					fontSize: 14,
				}}
			>
				<span>完整交易 {s.trades} 筆</span>
				<span>淨損益 {n(s.net)}</span>
				<span>勝率 {n(s.winRate, true)}</span>
				<span>盈虧比 {n(s.payoff)}</span>
				<span>最大回撤 {n(s.drawdown, true)}</span>
			</div>
			{s.equity.length > 1 && (
				<svg
					role="img"
					aria-label="策略淨值走勢"
					viewBox="0 0 300 65"
					width="100%"
					style={{
						width: "100%",
						height: "auto",
						display: "block",
						minHeight: 60,
					}}
				>
					<title>
						淨值 {n(lo)} – {n(hi)}
					</title>
					<path
						d="M0 61H300 M0 32H300 M0 3H300"
						stroke="#758999"
						opacity=".3"
					/>
					<polyline
						points={s.equity
							.map((v, i) =>
								[
									(i * 300) / (s.equity.length - 1),
									hi === lo ? 32 : 61 - (58 * (v - lo)) / (hi - lo),
								].join(","),
							)
							.join(" ")}
						fill="none"
						stroke={s.net >= 0 ? "#40be9e" : "#fa837e"}
						strokeWidth="1.7"
					/>
				</svg>
			)}
			{!s.trades && <small>尚無完整交易，勝率與盈虧比無法判定。</small>}
		</div>
	);
}
