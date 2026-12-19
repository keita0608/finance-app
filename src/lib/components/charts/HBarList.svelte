<script lang="ts">
	import ChartTooltip from './ChartTooltip.svelte';
	import { percent, yen } from './chart-utils';

	interface Item {
		name: string;
		amount: number;
	}

	interface Props {
		items: Item[];
		color: string;
		/** 上位いくつまで出すか（残りは「その他」にまとめる） */
		limit?: number;
		/** 割合の分母の説明（例: 経費の合計） */
		totalLabel?: string;
		emptyText?: string;
	}

	let {
		items,
		color,
		limit = 8,
		totalLabel = '合計',
		emptyText = 'まだありません'
	}: Props = $props();

	const list = $derived.by(() => {
		const sorted = items.filter((x) => x.amount > 0).sort((a, b) => b.amount - a.amount);
		const top = sorted.slice(0, limit);
		const rest = sorted.slice(limit);
		if (rest.length)
			top.push({
				name: `その他（${rest.length}件）`,
				amount: rest.reduce((a, x) => a + x.amount, 0)
			});
		return top;
	});
	const total = $derived(list.reduce((a, x) => a + x.amount, 0));
	const max = $derived(Math.max(1, ...list.map((x) => x.amount)));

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
		tipX = rect.left + rect.width / 2;
		tipY = rect.bottom;
	}
</script>

{#if list.length}
	<ul class="grid gap-0.5">
		{#each list as item, i (item.name)}
			<li>
				<button
					type="button"
					class="grid min-h-8 w-full cursor-default grid-cols-[minmax(6em,9em)_1fr_auto] items-center gap-2.5 rounded-md px-1 text-left text-sm hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
					onmouseenter={(e) => show(i, e)}
					onmousemove={(e) => show(i, e)}
					onmouseleave={() => (hovered = null)}
					onfocus={(e) => showFocus(i, e)}
					onblur={() => (hovered = null)}
				>
					<span class="truncate">{item.name}</span>
					<span class="h-2.5 overflow-hidden rounded-full bg-muted">
						<span
							class="block h-full rounded-full"
							style:width="{Math.max(1, (item.amount / max) * 100)}%"
							style:background={color}
						></span>
					</span>
					<span class="min-w-[6.5em] text-right font-medium tabular-nums">{yen(item.amount)}</span>
				</button>
			</li>
		{/each}
	</ul>
{:else}
	<p class="text-sm text-muted-foreground">{emptyText}</p>
{/if}

<ChartTooltip x={tipX} y={tipY} visible={hovered !== null}>
	{#if hovered !== null && list[hovered]}
		{@const item = list[hovered]}
		<p class="flex items-center gap-2 font-bold">
			<span class="inline-block size-2.5 rounded-[3px]" style:background={color}></span>{item.name}
		</p>
		<p class="flex">金額<span class="ml-auto pl-4 tabular-nums">{yen(item.amount)}円</span></p>
		<p class="flex">
			{totalLabel}に占める割合<span class="ml-auto pl-4 tabular-nums"
				>{percent(item.amount, total)}</span
			>
		</p>
		<p class="flex text-muted-foreground">
			順位<span class="ml-auto pl-4 tabular-nums">{hovered + 1} / {list.length}</span>
		</p>
	{/if}
</ChartTooltip>
