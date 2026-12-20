/**
 * グラフ共通の色と数値の書式
 *
 * 色は Rosé Pine Dawn の上で見分けやすさ（色覚の違いを含む）を確認した組み合わせ。
 * 系列の色は意味で固定し、並び順で塗り替えない。
 */
export const CHART_COLORS = {
	/** 本業・手取り・売上など、主となる系列 */
	main: '#2b6f9e',
	/** 副業・税金・経費など、対になる系列 */
	side: '#c0705f',
	/** 社会保険 */
	social: '#8a6fb0',
	/** その他の控除・経費の科目別 */
	other: '#9a7a1e',
	/** 証憑のない経費 */
	warn: '#b4637a',
	/** 非課税の支給など、主となる系列の薄い色 */
	mainLight: '#8fb5cf',
	/** 折れ線（手取りなど） */
	line: '#2f6b45'
} as const;

export interface ChartSeries {
	key: string;
	label: string;
	color: string;
}

export interface ChartRow {
	/** 軸に出す短いラベル */
	label: string;
	/** ツールチップや表に出すラベル */
	fullLabel?: string;
	values: Record<string, number>;
	/** まだ入力がない（斜線で示す） */
	empty?: boolean;
	/** ツールチップに添える補足 */
	note?: string;
}

export const yen = (v: number) => Math.round(v).toLocaleString('ja-JP');

/** 軸用の短い書式（例: 98.2万、1,320万） */
export function man(v: number): string {
	if (v === 0) return '0';
	const m = v / 10_000;
	if (Math.abs(m) >= 100) return `${Math.round(m).toLocaleString('ja-JP')}万`;
	return `${Math.round(m * 10) / 10}万`;
}

/** 目盛り 4 本がきれいな数字になる最大値 */
export function niceMax(v: number): number {
	if (v <= 0) return 40_000;
	const q = v / 4;
	const e = Math.pow(10, Math.floor(Math.log10(q)));
	const step = [1, 2, 2.5, 3, 4, 5, 6, 8, 10].map((x) => x * e).find((x) => x >= q) ?? 10 * e;
	return step * 4;
}

export const percent = (v: number, total: number) =>
	total > 0 ? `${(Math.round((v / total) * 1000) / 10).toFixed(1)}%` : '0.0%';
