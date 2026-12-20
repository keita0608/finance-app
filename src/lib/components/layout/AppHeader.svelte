<script lang="ts">
	import * as Sidebar from '$lib/components/ui/sidebar/index.js';
	import { Separator } from '$lib/components/ui/separator/index.js';
	import { page } from '$app/state';
	import { base } from '$app/paths';
	import ThemeToggle from '$lib/components/ThemeToggle.svelte';
	import { navGroups } from './sidebar-nav';

	// ページタイトル：サイドバーの項目名を使う（サイドバーに無いページだけ個別に指定）
	const pageTitles: Record<string, string> = {
		...Object.fromEntries(navGroups.flatMap((g) => g.items.map((i) => [i.href, i.label]))),
		'/invoice': '請求書一覧'
	};

	function getTitle(pathname: string): string {
		if (pageTitles[pathname]) return pageTitles[pathname];
		if (pathname.startsWith('/help')) return 'ヘルプ';
		if (pathname.startsWith('/invoice/')) return '請求書';
		return '電子仕訳サイト';
	}

	const currentTitle = $derived(
		getTitle(page.url.pathname.replace(base, '').replace(/(.)\/$/, '$1') || '/')
	);
</script>

<header
	class="sticky top-0 z-20 flex h-14 shrink-0 items-center gap-2 border-b bg-background px-4 transition-[width,height] ease-linear group-has-data-[collapsible=icon]/sidebar-wrapper:h-12"
>
	<Sidebar.Trigger class="-ml-1" />
	<Separator orientation="vertical" class="mr-2 data-[orientation=vertical]:h-4" />
	<div class="flex flex-1 items-center gap-2">
		<span class="font-medium">{currentTitle}</span>
	</div>
	<ThemeToggle />
</header>
