<script lang="ts">
	import ChartTooltip from './ChartTooltip.svelte';
	import { man, niceMax, yen, type ChartRow, type ChartSeries } from './chart-utils';

	/**
	 * 正負の積み上げ棒グラフ＋折れ線
	 *
	 * positive の系列を0から上へ、negative の系列を0から下へ積み上げ、line の系列を折れ線で重ねる。
	 * 値はすべて0以上で渡す（negative の系列は下向きに描く）。
	 * 例：給与 — 支給を上、税金・社会保険などの控除を下、手取りを折れ線。
	 */
	interface Props {
		positive: ChartSeries[];
		negative: ChartSeries[];
		line?: ChartSeries;
		rows: ChartRow[];
		/** ツールチップと表での見出し（例：支給 / 控除） */
		positiveLabel?: string;
		negativeLabel?: string;
		/** 強調する列（軸ラベルを太字に） */
		highlight?: number;
		/** グラフの説明（読み上げ用） */
		label: string;
		/** 表で見る（折りたたみ）を出す */
		showTable?: boolean;
		class?: string;
	}

	let {
		positive,
		negative,
		line,
		rows,
		positiveLabel = '合計',
		negativeLabel = '合計',
		highlight,
		label,
		showTable = false,
		class: className = ''
	}: Props = $props();

	let width = $state(0);
	let height = $state(0);
	let hovered = $state<number | null>(null);
	let tipX = $state(0);
	let tipY = $state(0);

	const PAD_LEFT = 52;
	const PAD_RIGHT = 8;
	const PAD_TOP = 12;
	const PAD_BOTTOM = 26;
	const GAP = 2;

	const sumOf = (r: ChartRow, list: ChartSeries[]) =>
		list.reduce((a, s) => a + Math.max(0, r.values[s.key] ?? 0), 0);
	const lineValue = (r: ChartRow) => (line ? (r.values[line.key] ?? 0) : 0);

	// 上（支給）と下（控除）で同じ目盛りの間隔を使う
	const maxPos = $derived(
		Math.max(0, ...rows.map((r) => Math.max(sumOf(r, positive), lineValue(r))))
	);
	const maxNeg = $derived(
		Math.max(0, ...rows.map((r) => Math.max(sumOf(r, negative), -lineValue(r))))
	);
	const top = $derived(niceMax(Math.max(maxPos, 1)));
	const step = $derived(top / 4);
	const negSteps = $derived(maxNeg > 0 ? Math.ceil(maxNeg / step) : 0);
	const bottom = $derived(-negSteps * step);
	const ticks = $derived(Array.from({ length: 5 + negSteps }, (_, i) => bottom + step * i));

	const x0 = PAD_LEFT;
	const x1 = $derived(width - PAD_RIGHT);
	const y0 = PAD_TOP;
	const y1 = $derived(height - PAD_BOTTOM);
	const band = $derived(rows.length ? (x1 - x0) / rows.length : 0);
	const barW = $derived(Math.max(8, Math.min(34, band * 0.56)));
	const yOf = (v: number) => y0 + ((y1 - y0) * (top - v)) / (top - bottom || 1);
	const zeroY = $derived(yOf(0));

	interface Seg {
		key: string;
		color: string;
		y: number;
		h: number;
		end: boolean;
	}

	/** 列ごとの積み上げ（上向き・下向き） */
	const stacks = $derived(
		rows.map((r, i) => {
			const cx = x0 + band * (i + 0.5);
			const build = (list: ChartSeries[], dir: 1 | -1): Seg[] => {
				let acc = 0;
				const items = list.filter((s) => (r.values[s.key] ?? 0) > 0);
				return items.map((s, j) => {
					const v = r.values[s.key];
					const a = yOf(dir * acc);
					const b = yOf(dir * (acc + v));
					acc += v;
					const gap = j ? GAP : 0;
					const y = dir === 1 ? b : a + gap;
					const h = Math.max(Math.abs(b - a) - gap, 1);
					return { key: s.key, color: s.color, y, h, end: j === items.length - 1 };
				});
			};
			return { cx, up: build(positive, 1), down: build(negative, -1) };
		})
	);

	const linePoints = $derived(
		line
			? rows
					.map((r, i) => ({ i, v: r.values[line.key] }))
					// 支給も控除も無い列（未入力の月・賞与の無い列）は点を打たない
					.filter(
						(p) => p.v !== undefined && sumOf(rows[p.i], positive) + sumOf(rows[p.i], negative) > 0
					)
					.map((p) => ({ x: x0 + band * (p.i + 0.5), y: yOf(p.v ?? 0), i: p.i }))
			: []
	);

	/** 端だけ角を丸めた棒（上向きは上端、下向きは下端） */
	function roundedBar(cx: number, y: number, h: number, dir: 1 | -1) {
		const r = Math.min(4, h / 2, barW / 2);
		const l = cx - barW / 2;
		const rr = cx + barW / 2;
		if (dir === 1)
			return `M${l},${y + h} V${y + r} a${r},${r} 0 0 1 ${r},${-r} H${rr - r} a${r},${r} 0 0 1 ${r},${r} V${y + h} Z`;
		return `M${l},${y} V${y + h - r} a${r},${r} 0 0 0 ${r},${r} H${rr - r} a${r},${r} 0 0 0 ${r},${-r} V${y} Z`;
	}

	function show(i: number, e: MouseEvent) {
		hovered = i;
		tipX = e.clientX;
		tipY = e.clientY;
	}

	function showFocus(i: number, e: FocusEvent) {
		const rect = (e.currentTarget as SVGElement).getBoundingClientRect();
		hovered = i;
		tipX = rect.left + rect.width / 2;
		tipY = rect.top + rect.height / 3;
	}
</script>

<div class="relative min-h-0 {className}" bind:clientWidth={width} bind:clientHeight={height}>
	{#if width > 60 && height > 60}
		<svg
			{width}
			{height}
			viewBox="0 0 {width} {height}"
			role="img"
			aria-label={label}
			class="absolute inset-0 block"
		>
			<defs>
				<pattern
					id="signed-hatch"
					width="6"
					height="6"
					patternUnits="userSpaceOnUse"
					patternTransform="rotate(45)"
				>
					<line x1="0" y1="0" x2="0" y2="6" stroke="var(--border)" stroke-width="2" />
				</pattern>
			</defs>
			{#each ticks as t, i (i)}
				<line
					x1={x0}
					x2={x1}
					y1={yOf(t)}
					y2={yOf(t)}
					stroke={t === 0 ? 'var(--muted-foreground)' : 'var(--chart-grid)'}
				/>
				<text x={x0 - 8} y={yOf(t) + 4} text-anchor="end" class="fill-muted-foreground text-xs"
					>{t < 0 ? '−' : ''}{man(Math.abs(t))}</text
				>
			{/each}
			{#each stacks as col, i (i)}
				<g class:opacity-50={hovered !== null && hovered !== i}>
					{#each col.up as seg (seg.key)}
						{#if seg.end}
							<path d={roundedBar(col.cx, seg.y, seg.h, 1)} fill={seg.color} />
						{:else}
							<rect x={col.cx - barW / 2} y={seg.y} width={barW} height={seg.h} fill={seg.color} />
						{/if}
					{/each}
					{#each col.down as seg (seg.key)}
						{#if seg.end}
							<path d={roundedBar(col.cx, seg.y, seg.h, -1)} fill={seg.color} />
						{:else}
							<rect x={col.cx - barW / 2} y={seg.y} width={barW} height={seg.h} fill={seg.color} />
						{/if}
					{/each}
					{#if !col.up.length && !col.down.length && rows[i].empty}
						<rect
							x={col.cx - barW / 2}
							y={zeroY - 40}
							width={barW}
							height={40}
							rx="4"
							fill="url(#signed-hatch)"
							stroke="var(--border)"
						/>
					{/if}
				</g>
				<text
					x={col.cx}
					y={y1 + 17}
					text-anchor="middle"
					class="text-xs {highlight === i || hovered === i
						? 'fill-foreground font-bold'
						: 'fill-muted-foreground'}"
				>
					{rows[i].label}
				</text>
			{/each}
			{#if line && linePoints.length > 0}
				<polyline
					points={linePoints.map((p) => `${p.x},${p.y}`).join(' ')}
					fill="none"
					stroke={line.color}
					stroke-width="2.5"
					stroke-linejoin="round"
					stroke-linecap="round"
				/>
				{#each linePoints as p (p.i)}
					<circle
						cx={p.x}
						cy={p.y}
						r={hovered === p.i ? 5 : 3.5}
						fill="var(--card)"
						stroke={line.color}
						stroke-width="2"
					/>
				{/each}
			{/if}
			{#each stacks as col, i (i)}
				<rect
					x={col.cx - band / 2}
					y={y0}
					width={band}
					height={y1 - y0 + 20}
					fill="transparent"
					tabindex="0"
					role="button"
					aria-label="{rows[i].fullLabel ?? rows[i].label} {positiveLabel} {yen(
						sumOf(rows[i], positive)
					)}円、{negativeLabel} {yen(sumOf(rows[i], negative))}円{line
						? `、${line.label} ${yen(lineValue(rows[i]))}円`
						: ''}"
					class="cursor-default outline-none focus-visible:stroke-ring"
					onmouseenter={(e) => show(i, e)}
					onmousemove={(e) => show(i, e)}
					onmouseleave={() => (hovered = null)}
					onfocus={(e) => showFocus(i, e)}
					onblur={() => (hovered = null)}
				/>
			{/each}
		</svg>
	{/if}
</div>

{#snippet seriesRow(s: ChartSeries, value: number, sign: string)}
	<p class="flex items-center gap-2">
		<span class="inline-block size-2.5 rounded-[3px]" style:background={s.color}></span>
		{s.label}
		<span class="ml-auto pl-4 tabular-nums">{value ? sign : ''}{yen(value)}円</span>
	</p>
{/snippet}

<ChartTooltip x={tipX} y={tipY} visible={hovered !== null}>
	{#if hovered !== null}
		{@const r = rows[hovered]}
		<p class="font-bold">{r.fullLabel ?? r.label}</p>
		{#each positive as s (s.key)}{@render seriesRow(s, r.values[s.key] ?? 0, '')}{/each}
		<p class="flex border-t pt-1 font-bold">
			{positiveLabel}<span class="ml-auto pl-4 tabular-nums">{yen(sumOf(r, positive))}円</span>
		</p>
		{#each negative as s (s.key)}{@render seriesRow(s, r.values[s.key] ?? 0, '−')}{/each}
		<p class="flex border-t pt-1 font-bold">
			{negativeLabel}<span class="ml-auto pl-4 tabular-nums"
				>{sumOf(r, negative) ? '−' : ''}{yen(sumOf(r, negative))}円</span
			>
		</p>
		{#if line}
			<p class="mt-1 flex items-center gap-2 border-t pt-1 font-bold">
				<span class="inline-block h-0.5 w-3 rounded" style:background={line.color}></span>
				{line.label}<span class="ml-auto pl-4 tabular-nums">{yen(lineValue(r))}円</span>
			</p>
		{/if}
		{#if r.empty && !sumOf(r, positive)}
			<p class="text-xs text-muted-foreground">まだ入力がありません</p>
		{/if}
		{#if r.note}
			<p class="text-xs text-muted-foreground">{r.note}</p>
		{/if}
	{/if}
</ChartTooltip>

{#snippet table()}
	<table class="w-full text-sm tabular-nums">
		<thead>
			<tr class="text-muted-foreground">
				<th scope="col" class="py-1 text-left font-medium"><span class="sr-only">項目</span></th>
				{#each positive as s (s.key)}
					<th scope="col" class="py-1 text-right font-medium">{s.label}</th>
				{/each}
				{#each negative as s (s.key)}
					<th scope="col" class="py-1 text-right font-medium">{s.label}</th>
				{/each}
				{#if line}<th scope="col" class="py-1 text-right font-medium">{line.label}</th>{/if}
			</tr>
		</thead>
		<tbody>
			{#each rows as r, i (i)}
				<tr class="border-t">
					<th scope="row" class="py-1 text-left font-medium">{r.fullLabel ?? r.label}</th>
					{#each positive as s (s.key)}
						<td class="py-1 text-right">{yen(r.values[s.key] ?? 0)}</td>
					{/each}
					{#each negative as s (s.key)}
						<td class="py-1 text-right">{r.values[s.key] ? '−' : ''}{yen(r.values[s.key] ?? 0)}</td>
					{/each}
					{#if line}<td class="py-1 text-right font-medium">{yen(lineValue(r))}</td>{/if}
				</tr>
			{/each}
		</tbody>
	</table>
{/snippet}

{#if showTable}
	<details class="mt-2 text-sm">
		<summary class="inline-flex min-h-11 cursor-pointer items-center text-primary">表で見る</summary
		>
		<div class="max-h-64 overflow-auto">{@render table()}</div>
	</details>
{:else}
	<div class="sr-only">{@render table()}</div>
{/if}
