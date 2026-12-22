// Decorative projected wire mesh. No market series.
function point(i: number, j: number) {
	const x = i / 100,
		z = j / 50;
	const hill = (a: number, b: number, w: number) =>
		Math.exp(-(((x - a) / w) ** 2 + ((z - b) / 0.32) ** 2));
	const h =
		115 * hill(0.65, 0.34, 0.17) +
		63 * hill(0.88, 0.76, 0.15) +
		54 * hill(0.32, 0.55, 0.16) +
		18 * Math.sin(14 * x + 7 * z);
	return [760 * x - 80 * z, 130 + 135 * z - h + 8 * Math.sin(20 * x - 5 * z)]
		.map((n) => n.toFixed(1))
		.join(",");
}
const paths = Array.from({ length: 51 }, (_, j) =>
	Array.from({ length: 101 }, (_, i) => point(i, j)),
);
export function Terrain() {
	return (
		<svg
			className="terrain"
			aria-hidden="true"
			viewBox="0 0 680 244"
			preserveAspectRatio="none"
		>
			{paths.map((p, j) => (
				<polyline
					key={p[0]}
					points={p.join(" ")}
					fill="none"
					stroke={j % 7 === 0 ? "#67fed0" : "#25ccaa"}
					opacity={0.78 - j * 0.011}
					strokeWidth=".85"
				/>
			))}
			{paths[0].map((p, i) => (
				<polyline
					key={p}
					points={paths.map((row) => row[i]).join(" ")}
					fill="none"
					stroke="#42deb2"
					opacity=".34"
					strokeWidth=".7"
				/>
			))}
		</svg>
	);
}
