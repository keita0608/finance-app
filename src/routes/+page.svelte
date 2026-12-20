<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { base } from '$app/paths';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Checkbox } from '$lib/components/ui/checkbox/index.js';
	import * as Dialog from '$lib/components/ui/dialog/index.js';
	import {
		StackedBarChart,
		ShareBar,
		HBarList,
		ChartLegend,
		CHART_COLORS,
		yen,
		man,
		type ChartRow
	} from '$lib/components/charts';
	import type { Account, JournalEntry } from '$lib/types';
	import { initializeDatabase, getAllAccounts, getAvailableYears } from '$lib/db';
	import { getJournalsByYear, getAllJournals } from '$lib/db/journal-repository';
	import { getSetting, setSetting } from '$lib/db/settings-repository';
	import { getSalaryYear, getAllSalaryYears } from '$lib/db/salary-repository';
	import { useFiscalYear, setAvailableYears } from '$lib/stores/fiscalYear.svelte.js';
	import {
		computeHomeStats,
		revenueByYear,
		formatMonthRanges,
		taxFilingDeadline,
		daysUntil
	} from '$lib/utils/home-stats';
	import {
		summarizeSalary,
		missingSalaryMonths,
		salaryIncomeDeduction,
		createEmptySalaryYear,
		type SalaryYear
	} from '$lib/utils/salary';

	const fiscalYear = useFiscalYear();

	let accounts = $state<Account[]>([]);
	let journals = $state<JournalEntry[]>([]);
	let allJournals = $state<JournalEntry[]>([]);
	let salary = $state<SalaryYear>(createEmptySalaryYear(new Date().getFullYear()));
	let salaryYears = $state<SalaryYear[]>([]);
	let todoDone = $state<Record<string, string[]>>({});
	let blueDeduction = $state<number>(65);
	let loadedYear = $state<number | null>(null);
	let isLoading = $state(true);
	let quickText = $state('');
	let allTodoOpen = $state(false);

	const year = $derived(fiscalYear.selectedYear);
	const stats = $derived(computeHomeStats(journals, accounts, year));
	const sal = $derived(summarizeSalary(salary));
	const annual = $derived(sal.totals.income + stats.revenue);
	const blue = $derived(stats.profit > 0 ? Math.min(stats.profit, blueDeduction * 10_000) : 0);
	const kyuyoKojo = $derived(salaryIncomeDeduction(sal.totals.income));
	const deadline = $derived(taxFilingDeadline(year));
	const daysLeft = $derived(daysUntil(deadline));

	async function load(y: number) {
		isLoading = true;
		try {
			const [accts, yearJournals, all, s, sy, done, bd] = await Promise.all([
				getAllAccounts(),
				getJournalsByYear(y),
				getAllJournals(),
				getSalaryYear(y),
				getAllSalaryYears(),
				getSetting('homeTodoDone'),
				getSetting('blueReturnDeduction')
			]);
			accounts = accts;
			journals = yearJournals;
			allJournals = all;
			salary = s;
			salaryYears = sy;
			todoDone = done ?? {};
			blueDeduction = bd ?? 65;
			loadedYear = y;
		} finally {
			isLoading = false;
		}
	}

	onMount(async () => {
		await initializeDatabase();
		setAvailableYears(await getAvailableYears());
		await load(fiscalYear.selectedYear);
	});

	$effect(() => {
		const y = fiscalYear.selectedYear;
		if (loadedYear !== null && y !== loadedYear) load(y);
	});

	// ---------- やること ----------
	interface Todo {
		id: string;
		title: string;
		note?: string;
		href?: string;
		action?: string;
		auto: boolean;
		done: boolean;
	}

	const todos = $derived.by<Todo[]>(() => {
		const done = new Set(todoDone[String(year)] ?? []);
		const list: Todo[] = [];
		const missingSal = missingSalaryMonths(sal, stats.lastMonth);
		list.push({
			id: 'gap',
			title: stats.emptyMonths.length
				? `${formatMonthRanges(stats.emptyMonths)}の仕訳を入れる`
				: '毎月の仕訳を入れる',
			note: stats.emptyMonths.length ? '仕訳がまだ無い月があります' : '空いている月はありません',
			href: '/journal',
			action: '入力する',
			auto: true,
			done: stats.firstMonth > 0 && stats.emptyMonths.length === 0
		});
		list.push({
			id: 'noev',
			title: stats.missingEvidence.count
				? `証憑のない経費 ${stats.missingEvidence.count}件をそろえる`
				: '経費の証憑をそろえる',
			note: stats.missingEvidence.count
				? `${yen(stats.missingEvidence.amount)}円分`
				: 'すべてそろっています',
			href: '/journal?q=証憑なし',
			action: '一覧を開く',
			auto: true,
			done: stats.missingEvidence.count === 0
		});
		list.push({
			id: 'salary',
			title: missingSal.length
				? `本業の給与を入れる（${formatMonthRanges(missingSal)}）`
				: '本業の給与を入れる',
			note: '年収と所得の計算に使います',
			href: '/salary',
			action: '給与へ',
			auto: true,
			done: missingSal.length === 0 && sal.totals.pay > 0
		});
		const manual: Omit<Todo, 'auto' | 'done'>[] = [
			{
				id: 'anbun',
				title: '家事按分の割合を決めて仕訳する（家賃・車など）',
				href: '/journal',
				action: '仕訳帳へ'
			},
			{
				id: 'assets',
				title: '10万円以上の備品・車を固定資産台帳に登録する',
				href: '/fixed-assets',
				action: '台帳を開く'
			},
			{ id: 'backup', title: '年末のバックアップを作る', href: '/data', action: 'データ管理へ' },
			{ id: 'receipts', title: 'ふるさと納税などの受領証明書をそろえる' },
			{ id: 'blue', title: '青色申告決算書を作る', href: '/blue-return', action: '決算書へ' },
			{
				id: 'file',
				title: '確定申告を提出する',
				note: `${deadline.getMonth() + 1}/${deadline.getDate()}まで`
			}
		];
		for (const m of manual) list.push({ ...m, auto: false, done: done.has(m.id) });
		return list;
	});
	const openTodos = $derived(todos.filter((t) => !t.done));

	async function toggleTodo(id: string, checked: boolean) {
		const key = String(year);
		const current = new Set(todoDone[key] ?? []);
		if (checked) current.add(id);
		else current.delete(id);
		todoDone = { ...todoDone, [key]: [...current] };
		await setSetting('homeTodoDone', JSON.parse(JSON.stringify(todoDone)));
	}

	// ---------- グラフのデータ ----------
	const incomeSeries = [
		{ key: 'main', label: '本業（給与収入）', color: CHART_COLORS.main },
		{ key: 'side', label: '副業（売上）', color: CHART_COLORS.side }
	];
	const yearSeries = [
		{ key: 'main', label: '本業', color: CHART_COLORS.main },
		{ key: 'side', label: '副業', color: CHART_COLORS.side }
	];

	const monthRows = $derived<ChartRow[]>(
		sal.columns.map((c, i) => ({
			label: c.short,
			fullLabel: c.label,
			values: { main: c.income, side: i < 12 ? stats.months[i].revenue : 0 },
			empty: i < 12 && !c.filled && !stats.months[i].count && i + 1 <= stats.lastMonth
		}))
	);

	const yearRows = $derived.by<ChartRow[]>(() => {
		const rev = revenueByYear(allJournals, accounts);
		const salByYear = new Map(salaryYears.map((s) => [s.year, summarizeSalary(s).totals.income]));
		salByYear.set(year, sal.totals.income);
		rev.set(year, stats.revenue);
		const years = [...new Set([...salByYear.keys(), ...rev.keys()])]
			.filter((y) => (salByYear.get(y) ?? 0) > 0 || (rev.get(y) ?? 0) > 0 || y === year)
			.sort((a, b) => a - b)
			.slice(-8);
		return years.map((y) => ({
			label: String(y),
			fullLabel: `${y}年${y === year ? '（入力分）' : ''}`,
			values: { main: salByYear.get(y) ?? 0, side: rev.get(y) ?? 0 }
		}));
	});
	const yearHighlight = $derived(yearRows.findIndex((r) => r.label === String(year)));

	const monthsToShow = $derived(
		stats.months.filter(
			(m) =>
				m.month >= (stats.firstMonth || 1) && m.month <= Math.max(stats.lastMonth, stats.firstMonth)
		)
	);
	const maxMonthExpense = $derived(Math.max(1, ...stats.months.map((m) => m.expense)));

	function monthQuery(m: number) {
		return `${base}/journal?q=${year}-${String(m).padStart(2, '0')}`;
	}

	function submitQuick(e: SubmitEvent) {
		e.preventDefault();
		const text = quickText.trim();
		if (!text) return;
		goto(`${base}/journal?input=${encodeURIComponent(text)}`);
	}

	const signed = (v: number) => `${v < 0 ? '−' : ''}${yen(Math.abs(v))}`;
</script>

<svelte:head>
	<title>ホーム - 電子仕訳サイト</title>
</svelte:head>

<h1 class="sr-only">ホーム（{year}年）</h1>

<div class="home" class:opacity-70={isLoading}>
	<form
		class="flex items-center gap-3 rounded-[22px] border bg-card px-4 py-3"
		onsubmit={submitQuick}
	>
		<label for="quick" class="shrink-0 text-sm font-bold">仕訳を入力</label>
		<input
			id="quick"
			bind:value={quickText}
			autocomplete="off"
			placeholder="例：12/3 新幹線 14,920円（日付・内容・金額を1行で。ルールで仕訳を作り、当てはまらないときはAIに聞きます）"
			class="h-11 min-w-0 flex-1 rounded-xl border bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
		/>
		<Button type="submit" class="h-11 px-5" disabled={!quickText.trim()}>送る</Button>
	</form>

	<div class="kpis">
		<div class="kpi main">
			<span>年収（本業＋副業）</span>
			<b>{yen(annual)}<small>円</small></b>
			<em>本業 {man(sal.totals.income)}・副業 {man(stats.revenue)}</em>
		</div>
		<div class="kpi">
			<span>本業の手取り</span>
			<b>{yen(sal.totals.takeHome)}<small>円</small></b>
			<em
				>給与 {sal.filledMonths}/12か月・<a href="{base}/salary" class="text-primary underline"
					>明細</a
				></em
			>
		</div>
		<div class="kpi">
			<span>副業の売上</span>
			<b>{yen(stats.revenue)}<small>円</small></b>
			<em>経費 {yen(stats.expense)}円</em>
		</div>
		<div class="kpi" class:neg={stats.profit < 0}>
			<span>副業の差引</span>
			<b>{signed(stats.profit)}<small>円</small></b>
			<em>{stats.profit < 0 ? '赤字・給与所得と相殺できます' : '売上 − 経費'}</em>
		</div>
		<div class="kpi" class:neg={stats.missingEvidence.count > 0}>
			<span>証憑のない経費</span>
			<b>{stats.missingEvidence.count}<small>件</small></b>
			<em>{yen(stats.missingEvidence.amount)}円分</em>
		</div>
		<div class="kpi">
			<span>確定申告の締切まで</span>
			<b>{daysLeft >= 0 ? daysLeft : 0}<small>日</small></b>
			<em>{deadline.getMonth() + 1}/{deadline.getDate()}まで・やること {openTodos.length}件</em>
		</div>
	</div>

	<div class="hgrid">
		<section class="box g-chart">
			<div class="box-h">
				<h2>月ごとの収入</h2>
				<ChartLegend series={incomeSeries} />
			</div>
			<StackedBarChart
				class="chart"
				series={incomeSeries}
				rows={monthRows}
				label="{year}年の月ごとの収入（本業と副業の積み上げ）"
			/>
		</section>

		<section class="box g-comp">
			<div class="box-h">
				<h2>年収の構成</h2>
				<span class="mut">{yen(annual)}円</span>
			</div>
			<ShareBar
				label="年収の構成"
				parts={[
					{ label: '本業（給与収入）', value: sal.totals.income, color: CHART_COLORS.main },
					{ label: '副業（売上）', value: stats.revenue, color: CHART_COLORS.side }
				]}
			/>
			<h3 class="sub">副業の売上（取引先別）</h3>
			<HBarList
				items={stats.revenueByVendor.map((v) => ({ name: v.name, amount: v.amount }))}
				color={CHART_COLORS.side}
				limit={4}
				totalLabel="副業の売上"
				emptyText="売上の仕訳はまだありません"
			/>
			<h3 class="sub">本業の給与の内訳</h3>
			<dl class="dl">
				<div>
					<dt>手取り</dt>
					<dd>{yen(sal.totals.takeHome)}</dd>
				</div>
				<div>
					<dt>税金（所得税・住民税）</dt>
					<dd>{yen(sal.totals.tax)}</dd>
				</div>
				<div>
					<dt>社会保険</dt>
					<dd>{yen(sal.totals.social)}</dd>
				</div>
				<div>
					<dt>その他の控除・非課税の支給</dt>
					<dd>{yen(sal.totals.other + sal.totals.nonTaxable)}</dd>
				</div>
			</dl>
			<details class="text-sm">
				<summary class="inline-flex min-h-11 cursor-pointer items-center text-primary"
					>所得にすると（概算）</summary
				>
				<dl class="dl">
					<div>
						<dt>給与所得（給与収入 − 給与所得控除 {yen(kyuyoKojo)}円）</dt>
						<dd>{yen(Math.max(0, sal.totals.income - kyuyoKojo))}</dd>
					</div>
					<div>
						<dt>事業所得（差引{blue ? ` − 青色申告特別控除 ${yen(blue)}円` : ''}）</dt>
						<dd class:text-destructive={stats.profit < 0}>{signed(stats.profit - blue)}</dd>
					</div>
					<div class="font-bold">
						<dt>合計所得（赤字は給与所得と相殺）</dt>
						<dd>{signed(Math.max(0, sal.totals.income - kyuyoKojo) + stats.profit - blue)}</dd>
					</div>
				</dl>
			</details>
		</section>

		<section class="box g-todo">
			<div class="box-h">
				<h2>やること</h2>
				<span class="mut">残り {openTodos.length}件</span>
			</div>
			<ul class="scrollin grid content-start">
				{#each openTodos.slice(0, 6) as t (t.id)}
					{@render todoRow(t)}
				{:else}
					<li class="py-3 text-sm text-muted-foreground">やることはすべて済みました</li>
				{/each}
			</ul>
			<Button variant="outline" class="h-11 w-full" onclick={() => (allTodoOpen = true)}
				>すべて見る（{todos.length}件）</Button
			>
		</section>

		<section class="box g-table">
			<div class="box-h">
				<h2>月ごとの帳簿</h2>
				<span class="mut"
					>{stats.emptyMonths.length ? `未記帳 ${stats.emptyMonths.length}か月・` : ''}証憑なし {stats
						.missingEvidence.count}件</span
				>
			</div>
			<div class="scrollin">
				<table class="mt w-full text-sm tabular-nums">
					<thead>
						<tr>
							<th scope="col" class="text-left">月</th>
							<th scope="col" class="text-left">状態</th>
							<th scope="col" class="text-right">仕訳</th>
							<th scope="col" class="text-right">売上</th>
							<th scope="col" class="text-left">経費</th>
							<th scope="col" class="text-right">証憑なし</th>
							<th scope="col"><span class="sr-only">操作</span></th>
						</tr>
					</thead>
					<tbody>
						{#each monthsToShow as m (m.month)}
							<tr class:empty={!m.count}>
								<th scope="row" class="text-left">{m.month}月</th>
								<td>
									{#if !m.count}
										<span class="tag love">未記帳</span>
									{:else if m.missingEvidence}
										<span class="tag gold">証憑待ち</span>
									{:else}
										<span class="tag pine">そろっています</span>
									{/if}
								</td>
								<td class="text-right">{m.count ? `${m.count}件` : '—'}</td>
								<td class="text-right">{m.revenue ? yen(m.revenue) : '—'}</td>
								<td>
									<span class="flex items-center gap-2">
										<span class="h-2 w-20 overflow-hidden rounded-full bg-muted">
											<span
												class="block h-full rounded-full"
												style:width="{(m.expense / maxMonthExpense) * 100}%"
												style:background={CHART_COLORS.side}
											></span>
										</span>
										{m.expense ? yen(m.expense) : '—'}
									</span>
								</td>
								<td class="text-right">{m.count ? `${m.missingEvidence}件` : '—'}</td>
								<td class="text-right">
									{#if m.count}
										<Button variant="outline" size="sm" href={monthQuery(m.month)}>開く</Button>
									{:else}
										<Button variant="outline" size="sm" href="{base}/journal">入力する</Button>
									{/if}
								</td>
							</tr>
						{:else}
							<tr
								><td colspan="7" class="py-4 text-muted-foreground"
									>{year}年の仕訳はまだありません</td
								></tr
							>
						{/each}
					</tbody>
					<tfoot>
						<tr>
							<th scope="row" class="text-left">合計</th>
							<td></td>
							<td class="text-right">{journals.length}件</td>
							<td class="text-right">{yen(stats.revenue)}</td>
							<td>{yen(stats.expense)}</td>
							<td class="text-right">{stats.missingEvidence.count}件</td>
							<td></td>
						</tr>
					</tfoot>
				</table>
			</div>
		</section>

		<section class="box g-exp">
			<div class="box-h">
				<h2>副業の経費（科目別）</h2>
				<span class="mut">{yen(stats.expense)}円</span>
			</div>
			<div class="scrollin grid content-start gap-2">
				<HBarList
					items={stats.expenseByAccount}
					color={CHART_COLORS.other}
					limit={7}
					totalLabel="経費の合計"
					emptyText="経費の仕訳はまだありません"
				/>
				{#if stats.missingEvidenceByAccount.length}
					<h3 class="sub mt-2">うち証憑なし（科目別）</h3>
					<HBarList
						items={stats.missingEvidenceByAccount}
						color={CHART_COLORS.warn}
						limit={5}
						totalLabel="証憑のない経費"
					/>
					<Button variant="outline" class="h-11 justify-self-start" href="{base}/journal?q=証憑なし"
						>証憑のない経費を開く</Button
					>
				{/if}
			</div>
		</section>

		<section class="box g-years">
			<div class="box-h">
				<h2>年ごとの年収</h2>
				<ChartLegend series={yearSeries} />
			</div>
			<StackedBarChart
				class="chart"
				series={yearSeries}
				rows={yearRows}
				highlight={yearHighlight}
				label="年ごとの年収（本業と副業の積み上げ）"
			/>
			{#if yearRows.length <= 1}
				<p class="text-xs text-muted-foreground">
					前の年の給与を「本業の給与」で入れると、推移が見られます。
				</p>
			{/if}
		</section>
	</div>
</div>

{#snippet todoRow(t: Todo)}
	<li class="flex min-h-12 items-center gap-3 border-b py-1.5 last:border-b-0">
		{#if t.auto}
			<span
				class="grid size-5 shrink-0 place-items-center rounded border text-xs"
				class:bg-primary={t.done}
				class:text-primary-foreground={t.done}
				aria-label={t.done ? '済み（自動）' : '未完了（自動で判定）'}>{t.done ? '✓' : ''}</span
			>
		{:else}
			<Checkbox
				checked={t.done}
				onCheckedChange={(v) => toggleTodo(t.id, v === true)}
				aria-label="{t.title}を済みにする"
				class="size-5"
			/>
		{/if}
		<span class="min-w-0 flex-1">
			<span
				class="line-clamp-2 text-sm font-medium"
				class:line-through={t.done}
				class:text-muted-foreground={t.done}>{t.title}</span
			>
			{#if t.note}<span class="block text-xs text-muted-foreground">{t.note}</span>{/if}
		</span>
		{#if t.href && t.action}
			<Button variant="outline" size="sm" class="h-9 shrink-0" href="{base}{t.href}"
				>{t.action}</Button
			>
		{/if}
	</li>
{/snippet}

<Dialog.Root bind:open={allTodoOpen}>
	<Dialog.Content class="sm:max-w-xl">
		<Dialog.Header>
			<Dialog.Title>やること（{year}年分）</Dialog.Title>
			<Dialog.Description
				>自動の項目は帳簿の状態から判定します。ほかの項目は済んだらチェックしてください。</Dialog.Description
			>
		</Dialog.Header>
		<ul class="max-h-[60vh] overflow-auto">
			{#each todos as t (t.id)}
				{@render todoRow(t)}
			{/each}
		</ul>
	</Dialog.Content>
</Dialog.Root>

<style>
	.home {
		display: grid;
		gap: 14px;
		transition: opacity 0.15s;
	}
	.kpis {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
		gap: 12px;
	}
	.kpi {
		display: grid;
		gap: 2px;
		min-width: 0;
		padding: 12px 16px;
		border: 1px solid var(--border);
		border-radius: 18px;
		background: var(--card);
	}
	.kpi span {
		font-size: 13px;
		color: var(--muted-foreground);
	}
	.kpi b {
		font-size: 26px;
		font-weight: 600;
		line-height: 1.2;
		white-space: nowrap;
		font-variant-numeric: tabular-nums;
	}
	.kpi b small {
		margin-left: 2px;
		font-size: 14px;
		font-weight: 400;
		color: var(--muted-foreground);
	}
	.kpi em {
		overflow: hidden;
		font-size: 13px;
		font-style: normal;
		color: var(--muted-foreground);
		white-space: nowrap;
		text-overflow: ellipsis;
	}
	.kpi.main {
		border: 0;
		background: linear-gradient(135deg, #286983, #3a7f8f);
	}
	.kpi.main span,
	.kpi.main em,
	.kpi.main b small {
		color: rgb(255 255 255 / 0.9);
	}
	.kpi.main b {
		color: #fff;
	}
	.kpi.neg b {
		color: var(--destructive);
	}
	.hgrid {
		display: grid;
		gap: 14px;
		grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr);
		grid-template-areas: 'chart comp' 'table todo' 'exp years';
	}
	.g-chart {
		grid-area: chart;
	}
	.g-comp {
		grid-area: comp;
	}
	.g-todo {
		grid-area: todo;
	}
	.g-table {
		grid-area: table;
	}
	.g-exp {
		grid-area: exp;
	}
	.g-years {
		grid-area: years;
	}
	.box {
		display: flex;
		flex-direction: column;
		gap: 10px;
		min-width: 0;
		padding: 16px 20px;
		border: 1px solid var(--border);
		border-radius: 22px;
		background: var(--card);
	}
	.box-h {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 6px 12px;
	}
	.box-h h2 {
		font-size: 15px;
		font-weight: 700;
	}
	.mut {
		font-size: 13px;
		color: var(--muted-foreground);
	}
	.sub {
		margin-top: 4px;
		font-size: 13px;
		font-weight: 700;
		color: var(--muted-foreground);
	}
	.box :global(.chart) {
		height: 260px;
	}
	.dl {
		display: grid;
		gap: 2px;
		font-size: 14px;
	}
	.dl div {
		display: flex;
		justify-content: space-between;
		gap: 12px;
		padding: 3px 0;
	}
	.dl dt {
		color: var(--muted-foreground);
	}
	.dl dd {
		font-variant-numeric: tabular-nums;
	}
	.scrollin {
		min-height: 0;
		overflow: auto;
	}
	.mt th,
	.mt td {
		height: 40px;
		padding: 0 8px;
		border-bottom: 1px solid var(--muted);
		white-space: nowrap;
	}
	.mt thead th {
		position: sticky;
		top: 0;
		z-index: 1;
		height: 36px;
		background: var(--muted);
		font-weight: 500;
		color: var(--muted-foreground);
	}
	.mt tbody tr.empty {
		background: color-mix(in srgb, var(--destructive) 5%, transparent);
	}
	.mt tfoot th,
	.mt tfoot td {
		font-weight: 700;
		border-bottom: 0;
	}
	.tag {
		display: inline-block;
		padding: 2px 8px;
		border-radius: 999px;
		font-size: 12px;
		font-weight: 600;
	}
	.tag.love {
		background: #f6dfe4;
		color: #8a3f56;
	}
	.tag.gold {
		background: #f8ead2;
		color: #7a4f0f;
	}
	.tag.pine {
		background: #dceaee;
		color: #1f5468;
	}
	@media (min-width: 1600px) and (min-height: 950px) {
		.home {
			height: calc(100svh - 3.5rem - 2rem);
			grid-template-rows: auto auto minmax(0, 1fr);
		}
		.hgrid {
			min-height: 0;
			grid-template-columns: minmax(0, 1.7fr) minmax(0, 1fr) minmax(0, 1fr);
			grid-template-rows: minmax(0, 1fr) minmax(0, 1fr);
			grid-template-areas: 'chart comp todo' 'table exp years';
		}
		.hgrid > .box {
			min-height: 0;
			overflow: hidden;
		}
		.box :global(.chart) {
			flex: 1;
			height: auto;
		}
		.scrollin {
			flex: 1;
		}
	}
	@media (max-width: 1100px) {
		.hgrid {
			grid-template-columns: minmax(0, 1fr);
			grid-template-areas: 'chart' 'comp' 'todo' 'table' 'exp' 'years';
		}
	}
</style>
