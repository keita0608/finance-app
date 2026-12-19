<script lang="ts">
	import ChartTooltip from './ChartTooltip.svelte';
	import { man, niceMax, yen, type ChartRow, type ChartSeries } from './chart-utils';

	interface Props {
		series: ChartSeries[];
		rows: ChartRow[];
		/** 強調する列（軸ラベルを太字に） */
		highlight?: number;
		/** グラフの説明（読み上げ用） */
		label: string;
		/** 表で見る（折りたたみ）を出す */
		showTable?: boolean;
		class?: string;
	}

	let {
		series,
		rows,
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

	const total = (r: ChartRow) => series.reduce((a, s) => a + (r.values[s.key] ?? 0), 0);
	const max = $derived(niceMax(Math.max(0, ...rows.map(total))));
	const x0 = PAD_LEFT;
	const x1 = $derived(width - PAD_RIGHT);
	const y0 = PAD_TOP;
	const y1 = $derived(height - PAD_BOTTOM);
	const band = $derived(rows.length ? (x1 - x0) / rows.length : 0);
	const barW = $derived(Math.max(8, Math.min(34, band * 0.56)));
	const yOf = (v: number) => y1 - ((y1 - y0) * v) / max;
	const ticks = $derived([0, 1, 2, 3, 4].map((i) => (max / 4) * i));

	/** 列ごとの積み上げ（下から） */
	const stacks = $derived(
		rows.map((r, i) => {
			const cx = x0 + band * (i + 0.5);
			let acc = 0;
			const segs = series
				.filter((s) => (r.values[s.key] ?? 0) > 0)
				.map((s, j, arr) => {
					const v = r.values[s.key];
					const bottom = yOf(acc) - (j ? GAP : 0);
					const top = yOf(acc + v);
					acc += v;
					return { key: s.key, color: s.color, top, bottom, last: j === arr.length - 1 };
				});
			return { cx, segs };
		})
	);

	function topRounded(cx: number, top: number, bottom: number) {
		const h = Math.max(bottom - top, 1);
		const r = Math.min(4, h / 2, barW / 2);
		const l = cx - barW / 2;
		const rr = cx + barW / 2;
		return `M${l},${bottom} V${top + r} a${r},${r} 0 0 1 ${r},${-r} H${rr - r} a${r},${r} 0 0 1 ${r},${r} V${bottom} Z`;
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
					id="chart-hatch"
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
					stroke={i ? 'var(--chart-grid)' : 'var(--border)'}
				/>
				<text x={x0 - 8} y={yOf(t) + 4} text-anchor="end" class="fill-muted-foreground text-xs"
					>{man(t)}</text
				>
			{/each}
			{#each stacks as col, i (i)}
				<g class:opacity-60={hovered !== null && hovered !== i}>
					{#each col.segs as seg (seg.key)}
						{#if seg.last}
							<path d={topRounded(col.cx, seg.top, seg.bottom)} fill={seg.color} />
						{:else}
							<rect
								x={col.cx - barW / 2}
								y={seg.top}
								width={barW}
								height={Math.max(seg.bottom - seg.top, 1)}
								fill={seg.color}
							/>
						{/if}
					{/each}
					{#if !col.segs.length && rows[i].empty}
						<rect
							x={col.cx - barW / 2}
							y={y1 - 40}
							width={barW}
							height={40}
							rx="4"
							fill="url(#chart-hatch)"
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
				<rect
					x={col.cx - band / 2}
					y={y0}
					width={band}
					height={y1 - y0 + 20}
					fill="transparent"
					tabindex="0"
					role="button"
					aria-label="{rows[i].fullLabel ?? rows[i].label} 合計 {yen(total(rows[i]))}円"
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

<ChartTooltip x={tipX} y={tipY} visible={hovered !== null}>
	{#if hovered !== null}
		{@const r = rows[hovered]}
		<p class="font-bold">{r.fullLabel ?? r.label}</p>
		{#each series as s (s.key)}
			<p class="flex items-center gap-2">
				<span class="inline-block size-2.5 rounded-[3px]" style:background={s.color}></span>
				{s.label}
				<span class="ml-auto pl-4 tabular-nums">{yen(r.values[s.key] ?? 0)}円</span>
			</p>
		{/each}
		<p class="flex border-t pt-1 font-bold">
			合計<span class="ml-auto pl-4 tabular-nums">{yen(total(r))}円</span>
		</p>
		{#if r.empty && !total(r)}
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
				{#each series as s (s.key)}
					<th scope="col" class="py-1 text-right font-medium">{s.label}</th>
				{/each}
				<th scope="col" class="py-1 text-right font-medium">合計</th>
			</tr>
		</thead>
		<tbody>
			{#each rows as r, i (i)}
				<tr class="border-t">
					<th scope="row" class="py-1 text-left font-medium">{r.fullLabel ?? r.label}</th>
					{#each series as s (s.key)}
						<td class="py-1 text-right">{yen(r.values[s.key] ?? 0)}</td>
					{/each}
					<td class="py-1 text-right">{yen(total(r))}</td>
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
