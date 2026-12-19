<script lang="ts">
	import ChartTooltip from './ChartTooltip.svelte';
	import { percent, yen } from './chart-utils';

	interface Part {
		label: string;
		value: number;
		color: string;
	}

	let { parts, label }: { parts: Part[]; label: string } = $props();

	const total = $derived(parts.reduce((a, p) => a + Math.max(0, p.value), 0));
	let hovered = $state<number | null>(null);
	let tipX = $state(0);
	let tipY = $state(0);

	function show(i: number, e: MouseEvent) {
		hovered = i;
		tipX = e.clientX;
		tipY = e.clientY;
	}

	function showFocus(i: number, e: FocusEvent) {
		const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
		hovered = i;
		tipX = rect.left + Math.min(rect.width / 2, 40);
		tipY = rect.bottom;
	}
</script>

<div
	class="flex h-[22px] gap-0.5 overflow-hidden rounded-lg bg-muted"
	role="img"
	aria-label="{label}：{parts.map((p) => `${p.label} ${percent(p.value, total)}`).join('、')}"
>
	{#each parts as p, i (p.label)}
		{#if p.value > 0}
			<span
				class="min-w-[3px] transition-opacity"
				class:opacity-60={hovered !== null && hovered !== i}
				style:flex={p.value}
				style:background={p.color}
				role="presentation"
				onmouseenter={(e) => show(i, e)}
				onmousemove={(e) => show(i, e)}
				onmouseleave={() => (hovered = null)}
			></span>
		{/if}
	{/each}
</div>
<ul class="grid gap-0.5">
	{#each parts as p, i (p.label)}
		<li>
			<button
				type="button"
				class="grid min-h-8 w-full cursor-default grid-cols-[auto_1fr_auto_auto] items-center gap-2.5 rounded-md px-1 text-left text-sm hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
				onmouseenter={(e) => show(i, e)}
				onmousemove={(e) => show(i, e)}
				onmouseleave={() => (hovered = null)}
				onfocus={(e) => showFocus(i, e)}
				onblur={() => (hovered = null)}
			>
				<span class="inline-block size-2.5 rounded-[3px]" style:background={p.color}></span>
				<span class="truncate">{p.label}</span>
				<b class="tabular-nums">{percent(p.value, total)}</b>
				<span class="min-w-[7.5em] text-right text-[13px] text-muted-foreground tabular-nums"
					>{yen(p.value)}円</span
				>
			</button>
		</li>
	{/each}
</ul>

<ChartTooltip x={tipX} y={tipY} visible={hovered !== null}>
	{#if hovered !== null}
		{@const p = parts[hovered]}
		<p class="flex items-center gap-2 font-bold">
			<span class="inline-block size-2.5 rounded-[3px]" style:background={p.color}></span>{p.label}
		</p>
		<p class="flex">金額<span class="ml-auto pl-4 tabular-nums">{yen(p.value)}円</span></p>
		<p class="flex">割合<span class="ml-auto pl-4 tabular-nums">{percent(p.value, total)}</span></p>
		<p class="flex border-t pt-1 text-muted-foreground">
			全体<span class="ml-auto pl-4 tabular-nums">{yen(total)}円</span>
		</p>
	{/if}
</ChartTooltip>
