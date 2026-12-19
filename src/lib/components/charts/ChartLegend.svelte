<script lang="ts">
	import type { ChartSeries } from './chart-utils';

	let { series }: { series: ChartSeries[] } = $props();
</script>

<ul class="flex flex-wrap gap-x-3.5 gap-y-1 text-[13px] text-muted-foreground" aria-label="凡例">
	{#each series as s (s.key)}
		<li class="flex items-center gap-1.5">
			<span class="inline-block size-2.5 rounded-[3px]" style:background={s.color}></span>{s.label}
		</li>
	{/each}
</ul>
