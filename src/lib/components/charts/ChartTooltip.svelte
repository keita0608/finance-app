<script lang="ts">
	import type { Snippet } from 'svelte';

	interface Props {
		/** 表示位置（画面座標） */
		x: number;
		y: number;
		visible: boolean;
		children: Snippet;
	}

	let { x, y, visible, children }: Props = $props();

	let width = $state(0);
	let height = $state(0);

	const left = $derived(
		typeof window !== 'undefined' && x + 16 + width > window.innerWidth - 8
			? x - width - 16
			: x + 16
	);
	const top = $derived(
		typeof window !== 'undefined' && y + 16 + height > window.innerHeight - 8
			? y - height - 16
			: y + 16
	);
</script>

{#if visible}
	<div
		bind:clientWidth={width}
		bind:clientHeight={height}
		role="tooltip"
		class="pointer-events-none fixed z-50 grid min-w-52 gap-1 rounded-xl border bg-popover px-3 py-2.5 text-sm text-popover-foreground shadow-lg"
		style:left="{left}px"
		style:top="{top}px"
	>
		{@render children()}
	</div>
{/if}
