<script lang="ts">
	import type { ChartSeries } from './chart-utils';

	/** line は折れ線の凡例（線で表示） */
	let { series, line }: { series: ChartSeries[]; line?: ChartSeries } = $props();
</script>

<ul class="flex flex-wrap gap-x-3.5 gap-y-1 text-[13px] text-muted-foreground" aria-label="凡例">
	{#each series as s (s.key)}
		<li class="flex items-center gap-1.5">
			<span class="inline-block size-2.5 rounded-[3px]" style:background={s.color}></span>{s.label}
		</li>
	{/each}
	{#if line}
		<li class="flex items-center gap-1.5">
			<span class="inline-block h-0.5 w-3.5 rounded" style:background={line.color}
			></span>{line.label}
		</li>
	{/if}
</ul>
