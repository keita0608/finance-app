<script lang="ts">
	import { onMount } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { Button } from '$lib/components/ui/button/index.js';
	import { ChevronLeft, ChevronRight } from '@lucide/svelte';
	import * as Dialog from '$lib/components/ui/dialog/index.js';
	import {
		SignedBarChart,
		ShareBar,
		HBarList,
		ChartLegend,
		CHART_COLORS,
		yen,
		man,
		type ChartRow
	} from '$lib/components/charts';
	import { getSalaryYear, getAllSalaryYears, saveSalaryYear } from '$lib/db/salary-repository';
	import { useFiscalYear } from '$lib/stores/fiscalYear.svelte.js';
	import {
		SALARY_COLUMNS,
		DeductionCategoryLabels,
		summarizeSalary,
		createEmptySalaryYear,
		renameSalaryItem,
		removeSalaryItem,
		type DeductionCategory,
		type SalaryColumn,
		type SalaryYear
	} from '$lib/utils/salary';

	const fiscalYear = useFiscalYear();
	/**
	 * 表示している年。サイドバーの「年度」に合わせるが、この画面の ◀ ▶ でも切り替えられる
	 * （サイドバーの年度は仕訳がある年しか出ないため、前の年の給与はここで切り替えて入れる）
	 */
	let year = $state(fiscalYear.selectedYear);
	const thisYear = new Date().getFullYear();

	let data = $state<SalaryYear>(createEmptySalaryYear(new Date().getFullYear()));
	let others = $state<SalaryYear[]>([]);
	let dirty = $state(false);
	let saving = $state(false);

	const sum = $derived(summarizeSalary(data));
	const t = $derived(sum.totals);
	const rate = $derived(t.pay ? Math.round((t.takeHome / t.pay) * 1000) / 10 : 0);

	async function load(y: number) {
		const [d, all] = await Promise.all([getSalaryYear(y), getAllSalaryYears()]);
		if (y !== year) return; // 読み込み中に別の年へ切り替えた
		data = d;
		others = all;
		dirty = false;
	}

	onMount(() => {
		load(year);
	});

	// サイドバーの年度を変えたら、それに合わせる
	let lastSidebarYear = fiscalYear.selectedYear;
	$effect(() => {
		const y = fiscalYear.selectedYear;
		if (y === lastSidebarYear) return;
		lastSidebarYear = y;
		changeYear(y);
	});

	function changeYear(y: number) {
		if (y === year) return;
		if (dirty) {
			toast.error('保存していない変更があります', {
				description: '先に「保存」してから年を切り替えてください'
			});
			return;
		}
		year = y;
		load(y);
	}

	async function save() {
		saving = true;
		try {
			await saveSalaryYear(JSON.parse(JSON.stringify($state.snapshot(data))));
			others = await getAllSalaryYears();
			dirty = false;
			toast.success(`${year}年の給与明細を保存しました`);
		} catch (e) {
			toast.error('保存できませんでした', {
				description: e instanceof Error ? e.message : String(e)
			});
		} finally {
			saving = false;
		}
	}

	// ---------- 表の入力 ----------
	const parseAmount = (s: string) => Number(s.replace(/[^0-9-]/g, '')) || 0;

	function cellValue(col: SalaryColumn, item: string) {
		const v = data.months[col]?.[item];
		return v ? yen(v) : '';
	}

	function setCell(col: SalaryColumn, item: string, raw: string) {
		const v = parseAmount(raw);
		const months = { ...data.months };
		const m = { ...(months[col] ?? {}) };
		if (v) m[item] = v;
		else delete m[item];
		months[col] = m;
		data = { ...data, months };
		dirty = true;
	}

	/** Enter で下の行の同じ列へ移る */
	function onCellKey(e: KeyboardEvent) {
		if (e.key !== 'Enter' || e.isComposing) return;
		e.preventDefault();
		const input = e.currentTarget as HTMLInputElement;
		const td = input.closest('td');
		const tr = td?.parentElement;
		if (!td || !tr) return;
		const idx = [...tr.children].indexOf(td);
		let next = tr.nextElementSibling;
		while (next && !next.children[idx]?.querySelector('input')) next = next.nextElementSibling;
		next?.children[idx]?.querySelector('input')?.focus();
	}

	// ---------- 項目の追加・変更 ----------
	let itemDialog = $state<{
		mode: 'add' | 'edit';
		kind: 'pay' | 'deduction';
		original?: string;
		name: string;
		category: DeductionCategory;
		nonTaxable: boolean;
	} | null>(null);

	function openAdd(kind: 'pay' | 'deduction') {
		itemDialog = { mode: 'add', kind, name: '', category: 'other', nonTaxable: false };
	}

	function openEdit(kind: 'pay' | 'deduction', name: string) {
		const pay = data.payItems.find((i) => i.name === name);
		const ded = data.deductionItems.find((i) => i.name === name);
		itemDialog = {
			mode: 'edit',
			kind,
			original: name,
			name,
			category: ded?.category ?? 'other',
			nonTaxable: !!pay?.nonTaxable
		};
	}

	const itemNames = $derived(
		new Set([...data.payItems, ...data.deductionItems].map((i) => i.name))
	);
	const dialogError = $derived.by(() => {
		if (!itemDialog) return '';
		const n = itemDialog.name.trim();
		if (!n) return '項目名を入れてください';
		if (n !== itemDialog.original && itemNames.has(n)) return '同じ名前の項目があります';
		return '';
	});

	function submitItem(e: SubmitEvent) {
		e.preventDefault();
		if (!itemDialog || dialogError) return;
		const d = itemDialog;
		const name = d.name.trim();
		let next = data;
		if (d.mode === 'edit' && d.original && d.original !== name)
			next = renameSalaryItem(next, d.original, name);
		if (d.kind === 'pay') {
			const item = { name, nonTaxable: d.nonTaxable || undefined };
			next = {
				...next,
				payItems:
					d.mode === 'add'
						? [...next.payItems, item]
						: next.payItems.map((i) => (i.name === name ? item : i))
			};
		} else {
			const item = { name, category: d.category };
			next = {
				...next,
				deductionItems:
					d.mode === 'add'
						? [...next.deductionItems, item]
						: next.deductionItems.map((i) => (i.name === name ? item : i))
			};
		}
		data = next;
		dirty = true;
		itemDialog = null;
	}

	function removeItem() {
		if (!itemDialog?.original) return;
		data = removeSalaryItem(data, itemDialog.original);
		dirty = true;
		itemDialog = null;
	}

	function moveItem(dir: -1 | 1) {
		if (!itemDialog?.original) return;
		const key = itemDialog.kind === 'pay' ? 'payItems' : 'deductionItems';
		const list = [...data[key]] as typeof data.payItems;
		const i = list.findIndex((x) => x.name === itemDialog!.original);
		const j = i + dir;
		if (i < 0 || j < 0 || j >= list.length) return;
		[list[i], list[j]] = [list[j], list[i]];
		data = { ...data, [key]: list };
		dirty = true;
	}

	// ---------- 年の合計だけ入れる ----------
	let totalOpen = $state(false);
	let totalForm = $state({ pay: '', nonTaxable: '', tax: '', social: '', other: '' });

	function openTotal() {
		const y = data.yearTotal;
		const f = (v?: number) => (v ? yen(v) : '');
		totalForm = {
			pay: f(y?.pay),
			nonTaxable: f(y?.nonTaxable),
			tax: f(y?.tax),
			social: f(y?.social),
			other: f(y?.other)
		};
		totalOpen = true;
	}

	function submitTotal(e: SubmitEvent) {
		e.preventDefault();
		const v = {
			pay: parseAmount(totalForm.pay),
			nonTaxable: parseAmount(totalForm.nonTaxable),
			tax: parseAmount(totalForm.tax),
			social: parseAmount(totalForm.social),
			other: parseAmount(totalForm.other)
		};
		data = { ...data, yearTotal: v.pay ? v : undefined };
		dirty = true;
		totalOpen = false;
	}

	// ---------- グラフ ----------
	const takeSeries = [
		{ key: 'takeHome', label: '手取り', color: CHART_COLORS.main },
		{ key: 'tax', label: '税金', color: CHART_COLORS.side },
		{ key: 'social', label: '社会保険', color: CHART_COLORS.social },
		{ key: 'other', label: 'その他の控除', color: CHART_COLORS.other }
	];

	// 正負のグラフ：支給を上、控除を下に積み上げ、手取りを折れ線
	const paySeries = [
		{ key: 'taxable', label: '支給（課税）', color: CHART_COLORS.main },
		{ key: 'nonTaxable', label: '非課税の支給', color: CHART_COLORS.mainLight }
	];
	const deductionSeries = takeSeries.slice(1);
	const takeHomeLine = { key: 'takeHome', label: '手取り', color: CHART_COLORS.line };
	const signedValues = (x: {
		pay: number;
		nonTaxable: number;
		tax: number;
		social: number;
		other: number;
		takeHome: number;
	}) => ({
		taxable: Math.max(0, x.pay - x.nonTaxable),
		nonTaxable: x.nonTaxable,
		tax: x.tax,
		social: x.social,
		other: x.other,
		takeHome: x.takeHome
	});

	const monthRows = $derived<ChartRow[]>(
		sum.columns.map((c, i) => ({
			label: c.short,
			fullLabel: c.label,
			values: signedValues(c),
			empty: i < 12 && !c.filled,
			note: c.nonTaxable
				? `支給総額 ${yen(c.pay)}円（うち非課税 ${yen(c.nonTaxable)}円）`
				: c.pay
					? `支給総額 ${yen(c.pay)}円`
					: undefined
		}))
	);

	const yearRows = $derived.by<ChartRow[]>(() => {
		const list = others
			.filter((o) => o.year !== year)
			.map((o) => ({ year: o.year, totals: summarizeSalary(o).totals }));
		list.push({ year, totals: t });
		return list
			.filter((x) => x.totals.pay > 0 || x.year === year)
			.sort((a, b) => a.year - b.year)
			.slice(-8)
			.map((x) => ({
				label: String(x.year),
				fullLabel: `${x.year}年`,
				values: signedValues(x.totals),
				note: `支給総額 ${yen(x.totals.pay)}円・給与収入 ${yen(x.totals.income)}円`
			}));
	});
	const yearHighlight = $derived(yearRows.findIndex((r) => r.label === String(year)));

	const deductionColor = (c: DeductionCategory) =>
		c === 'tax' ? CHART_COLORS.side : c === 'social' ? CHART_COLORS.social : CHART_COLORS.other;
</script>

<svelte:head>
	<title>本業の給与 - 電子仕訳サイト</title>
</svelte:head>

<div class="grid gap-3.5">
	<div class="flex flex-wrap items-center justify-between gap-2">
		<div>
			<div class="flex items-center gap-2">
				<h1 class="text-2xl font-bold">本業の給与</h1>
				<div class="flex items-center rounded-lg border" role="group" aria-label="表示する年">
					<Button
						variant="ghost"
						size="icon"
						class="size-9"
						onclick={() => changeYear(year - 1)}
						aria-label="前の年"
						title="前の年"
					>
						<ChevronLeft class="size-4" />
					</Button>
					<span class="min-w-16 text-center font-semibold tabular-nums">{year}年</span>
					<Button
						variant="ghost"
						size="icon"
						class="size-9"
						onclick={() => changeYear(year + 1)}
						disabled={year >= thisYear}
						aria-label="次の年"
						title="次の年"
					>
						<ChevronRight class="size-4" />
					</Button>
				</div>
			</div>
			<p class="text-sm text-muted-foreground">
				{year}年・給与明細の数字を入れると、年収と所得の計算、グラフに使われます
			</p>
		</div>
		<div class="flex items-center gap-2">
			{#if dirty}<span class="text-sm text-destructive">保存していない変更があります</span>{/if}
			<Button class="h-11 px-5" onclick={save} disabled={!dirty || saving}
				>{saving ? '保存中…' : '保存'}</Button
			>
		</div>
	</div>

	<div class="kpis">
		<div class="kpi">
			<span>支給総額</span><b>{yen(t.pay)}<small>円</small></b><em
				>{sum.fromYearTotal
					? '年の合計から'
					: `${sum.filledMonths}/12か月・賞与${sum.filledBonuses}回`}</em
			>
		</div>
		<div class="kpi">
			<span>給与収入（非課税の支給を除く）</span><b>{yen(t.income)}<small>円</small></b><em
				>確定申告・年収に使う額</em
			>
		</div>
		<div class="kpi">
			<span>控除の合計</span><b>{yen(t.deduction)}<small>円</small></b><em
				>税金 {man(t.tax)}・社会保険 {man(t.social)}</em
			>
		</div>
		<div class="kpi main">
			<span>手取り</span><b>{yen(t.takeHome)}<small>円</small></b><em>手取り率 {rate}%</em>
		</div>
	</div>

	<div class="sgrid">
		<section class="box a1">
			<div class="box-h">
				<h2>月ごとの支給と控除、手取り</h2>
				<ChartLegend series={[...paySeries, ...deductionSeries]} line={takeHomeLine} />
			</div>
			<SignedBarChart
				class="chart"
				positive={paySeries}
				negative={deductionSeries}
				line={takeHomeLine}
				positiveLabel="支給総額"
				negativeLabel="控除総額"
				rows={monthRows}
				label="{year}年の月ごとの支給（上）と控除（下）、手取り（折れ線）"
				showTable
			/>
		</section>
		<section class="box a2">
			<div class="box-h"><h2>支給総額の行き先（年間）</h2></div>
			<ShareBar
				label="支給総額の行き先"
				parts={takeSeries.map((s) => ({
					label: s.label,
					value: Math.max(0, t[s.key as 'takeHome' | 'tax' | 'social' | 'other']),
					color: s.color
				}))}
			/>
			<h3 class="sub">支給の内訳</h3>
			<HBarList
				items={sum.payItemTotals.map((i) => ({ name: i.name, amount: i.amount }))}
				color={CHART_COLORS.main}
				limit={6}
				totalLabel="支給総額"
				emptyText="まだ入っていません"
			/>
		</section>
		<section class="box a3">
			<div class="box-h">
				<h2>年ごとの推移</h2>
				<ChartLegend series={[...paySeries, ...deductionSeries]} line={takeHomeLine} />
			</div>
			<SignedBarChart
				class="chart"
				positive={paySeries}
				negative={deductionSeries}
				line={takeHomeLine}
				positiveLabel="支給総額"
				negativeLabel="控除総額"
				rows={yearRows}
				highlight={yearHighlight}
				label="年ごとの支給（上）と控除（下）、手取り（折れ線）"
				showTable
			/>
			{#if yearRows.length <= 1}
				<p class="text-xs text-muted-foreground">
					上の ◀
					で前の年に切り替えて、その年の給与（または年の合計だけ）を入れると推移が見られます。
				</p>
			{/if}
		</section>
		<section class="box a4">
			<div class="box-h"><h2>控除の内訳（年間）</h2></div>
			<HBarList
				items={sum.deductionItemTotals.map((i) => ({ name: i.name, amount: i.amount }))}
				color={CHART_COLORS.side}
				limit={8}
				totalLabel="控除の合計"
				emptyText="まだ入っていません"
			/>
			<ul class="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-muted-foreground">
				{#each Object.entries(DeductionCategoryLabels) as [k, label] (k)}
					<li class="flex items-center gap-1.5">
						<span
							class="inline-block size-2.5 rounded-[3px]"
							style:background={deductionColor(k as DeductionCategory)}
						></span>
						{label}
						{yen(t[k as 'tax' | 'social' | 'other'])}円
					</li>
				{/each}
			</ul>
		</section>
	</div>

	<section class="box">
		<div class="box-h">
			<h2>給与明細（{year}年）</h2>
			<span class="mut"
				>項目名を押すと、名前・分類の変更、並べ替え、削除ができます。Enter で下の行へ移ります。</span
			>
			<div class="flex flex-wrap gap-2">
				<Button variant="outline" class="h-11" onclick={() => openAdd('pay')}
					>支給の項目を追加</Button
				>
				<Button variant="outline" class="h-11" onclick={() => openAdd('deduction')}
					>控除の項目を追加</Button
				>
				<Button variant="outline" class="h-11" onclick={openTotal}>年の合計だけ入れる</Button>
			</div>
		</div>
		{#if sum.fromYearTotal}
			<p class="rounded-lg bg-muted px-3 py-2 text-sm">
				この年は明細ではなく「年の合計」で計算しています。月ごとの数字を入れると、そちらが優先されます。
			</p>
		{/if}
		<div class="sgw">
			<table class="sg">
				<thead>
					<tr>
						<th scope="col">項目</th>
						{#each SALARY_COLUMNS as c (c.key)}<th scope="col">{c.label}</th>{/each}
						<th scope="col">合計</th>
					</tr>
				</thead>
				<tbody>
					{#each [{ kind: 'pay' as const, title: '支給', items: data.payItems.map( (i) => ({ name: i.name, sub: i.nonTaxable ? '非課税' : '' }) ) }, { kind: 'deduction' as const, title: '控除', items: data.deductionItems.map( (i) => ({ name: i.name, sub: DeductionCategoryLabels[i.category] }) ) }] as group (group.kind)}
						<tr class="grp"
							><th scope="rowgroup" colspan={SALARY_COLUMNS.length + 2}>{group.title}</th></tr
						>
						{#each group.items as item (item.name)}
							<tr>
								<th scope="row">
									<button
										type="button"
										class="item"
										onclick={() => openEdit(group.kind, item.name)}
									>
										{item.name}
										{#if item.sub}<small>{item.sub}</small>{/if}
									</button>
								</th>
								{#each SALARY_COLUMNS as c (c.key)}
									<td>
										<input
											inputmode="numeric"
											value={cellValue(c.key, item.name)}
											aria-label="{item.name} {c.label}"
											onchange={(e) => setCell(c.key, item.name, e.currentTarget.value)}
											onkeydown={onCellKey}
										/>
									</td>
								{/each}
								<td class="n muted">
									{yen(
										(group.kind === 'pay' ? sum.payItemTotals : sum.deductionItemTotals).find(
											(x) => x.name === item.name
										)?.amount ?? 0
									)}
								</td>
							</tr>
						{/each}
						<tr class="tot">
							<th scope="row">{group.kind === 'pay' ? '支給総額' : '控除総額'}</th>
							{#each sum.columns as c (c.key)}
								<td class="n"
									>{(group.kind === 'pay' ? c.pay : c.deduction)
										? yen(group.kind === 'pay' ? c.pay : c.deduction)
										: ''}</td
								>
							{/each}
							<td class="n"
								>{yen(
									group.kind === 'pay'
										? sum.columns.reduce((a, c) => a + c.pay, 0)
										: sum.columns.reduce((a, c) => a + c.deduction, 0)
								)}</td
							>
						</tr>
					{/each}
					<tr class="tot main">
						<th scope="row">差引支給額（手取り）</th>
						{#each sum.columns as c (c.key)}<td class="n">{c.pay ? yen(c.takeHome) : ''}</td>{/each}
						<td class="n">{yen(sum.columns.reduce((a, c) => a + c.takeHome, 0))}</td>
					</tr>
				</tbody>
			</table>
		</div>
		<p class="text-xs text-muted-foreground">
			給与収入＝支給総額−非課税の支給（通勤費など）。源泉徴収票の「支払金額」と同じ考え方です。数字はこの端末ではなく、ログイン中のアカウントに保存されます。
		</p>
	</section>
</div>

<Dialog.Root open={itemDialog !== null} onOpenChange={(o) => !o && (itemDialog = null)}>
	<Dialog.Content class="sm:max-w-md">
		{#if itemDialog}
			<Dialog.Header>
				<Dialog.Title
					>{itemDialog.kind === 'pay' ? '支給' : '控除'}の項目を{itemDialog.mode === 'add'
						? '追加'
						: '変更'}</Dialog.Title
				>
			</Dialog.Header>
			<form class="grid gap-4" onsubmit={submitItem}>
				<label class="grid gap-1.5 text-sm">
					項目名
					<input
						bind:value={itemDialog.name}
						class="h-11 rounded-lg border bg-background px-3"
						placeholder={itemDialog.kind === 'pay' ? '例：住宅手当' : '例：財形貯蓄'}
					/>
				</label>
				{#if itemDialog.kind === 'deduction'}
					<label class="grid gap-1.5 text-sm">
						分類（グラフの色分けに使います）
						<select
							bind:value={itemDialog.category}
							class="h-11 rounded-lg border bg-background px-3"
						>
							<option value="tax">税金</option>
							<option value="social">社会保険</option>
							<option value="other">その他の控除</option>
						</select>
					</label>
				{:else}
					<label class="flex min-h-11 items-center gap-2 text-sm">
						<input type="checkbox" bind:checked={itemDialog.nonTaxable} class="size-5" />
						非課税（通勤費など。給与収入に含めない）
					</label>
				{/if}
				{#if dialogError && itemDialog.name}<p class="text-sm text-destructive">
						{dialogError}
					</p>{/if}
				<div class="flex flex-wrap items-center justify-between gap-2">
					{#if itemDialog.mode === 'edit'}
						<div class="flex gap-2">
							<Button
								type="button"
								variant="outline"
								class="h-11"
								onclick={() => moveItem(-1)}
								aria-label="上へ">上へ</Button
							>
							<Button
								type="button"
								variant="outline"
								class="h-11"
								onclick={() => moveItem(1)}
								aria-label="下へ">下へ</Button
							>
							<Button type="button" variant="destructive" class="h-11" onclick={removeItem}
								>削除</Button
							>
						</div>
					{:else}<span></span>{/if}
					<div class="flex gap-2">
						<Button type="button" variant="outline" class="h-11" onclick={() => (itemDialog = null)}
							>キャンセル</Button
						>
						<Button type="submit" class="h-11" disabled={!!dialogError}
							>{itemDialog.mode === 'add' ? '追加' : '変更'}</Button
						>
					</div>
				</div>
				{#if itemDialog.mode === 'edit'}
					<p class="text-xs text-muted-foreground">
						削除すると、この項目に入れた数字も消えます（保存するまでは元に戻せます）。
					</p>
				{/if}
			</form>
		{/if}
	</Dialog.Content>
</Dialog.Root>

<Dialog.Root bind:open={totalOpen}>
	<Dialog.Content class="sm:max-w-md">
		<Dialog.Header>
			<Dialog.Title>{year}年の合計だけ入れる</Dialog.Title>
			<Dialog.Description
				>前の年など、月ごとの明細が無い年に使います。源泉徴収票や年の合計の数字を入れてください。</Dialog.Description
			>
		</Dialog.Header>
		<form class="grid gap-3" onsubmit={submitTotal}>
			{#each [['pay', '支給総額'], ['nonTaxable', 'うち非課税の支給（通勤費など）'], ['tax', '税金（所得税・住民税）'], ['social', '社会保険'], ['other', 'その他の控除']] as [k, label] (k)}
				<label class="grid gap-1 text-sm">
					{label}
					<input
						inputmode="numeric"
						bind:value={totalForm[k as keyof typeof totalForm]}
						class="h-11 rounded-lg border bg-background px-3 text-right tabular-nums"
					/>
				</label>
			{/each}
			<div class="flex justify-end gap-2">
				<Button type="button" variant="outline" class="h-11" onclick={() => (totalOpen = false)}
					>キャンセル</Button
				>
				<Button type="submit" class="h-11">入れる</Button>
			</div>
		</form>
	</Dialog.Content>
</Dialog.Root>

<style>
	.kpis {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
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
	.kpi span,
	.kpi em {
		font-size: 13px;
		font-style: normal;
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
	.sgrid {
		display: grid;
		gap: 14px;
		grid-template-columns: minmax(0, 1.6fr) minmax(0, 1fr);
		grid-template-areas: 'a1 a2' 'a3 a4';
	}
	.a1 {
		grid-area: a1;
	}
	.a2 {
		grid-area: a2;
	}
	.a3 {
		grid-area: a3;
	}
	.a4 {
		grid-area: a4;
	}
	@media (max-width: 1100px) {
		.sgrid {
			grid-template-columns: minmax(0, 1fr);
			grid-template-areas: 'a1' 'a2' 'a3' 'a4';
		}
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
		height: 280px;
	}
	.sgw {
		max-height: 70vh;
		overflow: auto;
		border: 1px solid var(--border);
		border-radius: 12px;
	}
	.sg {
		min-width: 100%;
		border-collapse: separate;
		border-spacing: 0;
		font-size: 13px;
		font-variant-numeric: tabular-nums;
	}
	.sg th,
	.sg td {
		padding: 0;
		border-bottom: 1px solid var(--muted);
		white-space: nowrap;
	}
	.sg thead th {
		position: sticky;
		top: 0;
		z-index: 2;
		padding: 8px 6px;
		background: var(--muted);
		font-weight: 500;
		color: var(--muted-foreground);
		text-align: right;
	}
	.sg thead th:first-child {
		left: 0;
		z-index: 3;
		text-align: left;
	}
	.sg tbody th {
		position: sticky;
		left: 0;
		z-index: 1;
		min-width: 12em;
		background: var(--card);
		font-weight: 500;
		text-align: left;
	}
	.item {
		display: block;
		width: 100%;
		min-height: 40px;
		padding: 2px 10px;
		text-align: left;
		cursor: pointer;
	}
	.item:hover,
	.item:focus-visible {
		background: var(--muted);
		outline: none;
	}
	.item small {
		display: block;
		font-size: 11px;
		font-weight: 400;
		color: var(--muted-foreground);
	}
	.sg td input {
		/* セルの幅いっぱいに広げる（固定幅だと広い画面でセルの左に寄り、見出しの月とずれる） */
		display: block;
		box-sizing: border-box;
		width: 100%;
		min-width: 92px;
		min-height: 40px;
		padding: 0 8px;
		border: 0;
		background: transparent;
		font: inherit;
		color: inherit;
		text-align: right;
	}
	.sg td input:hover {
		background: var(--background);
	}
	.sg td input:focus {
		outline: 2px solid var(--ring);
		outline-offset: -2px;
		background: var(--background);
	}
	.sg td.n {
		height: 40px;
		padding: 0 8px;
		text-align: right;
	}
	.sg td.muted {
		color: var(--muted-foreground);
	}
	.sg tr.grp th {
		padding: 6px 10px;
		background: var(--background);
		font-weight: 700;
		color: #6e5a8c;
	}
	.sg tr.tot th,
	.sg tr.tot td {
		background: var(--muted);
		font-weight: 700;
	}
	.sg tr.tot th {
		padding: 0 10px;
	}
	.sg tr.tot.main th,
	.sg tr.tot.main td {
		background: #dceaee;
		color: #1f5468;
	}
</style>
