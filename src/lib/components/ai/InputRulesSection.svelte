<script lang="ts">
	import { Button } from '$lib/components/ui/button/index.js';
	import { Input } from '$lib/components/ui/input/index.js';
	import { Plus, Trash2 } from '@lucide/svelte';
	import type { Account } from '$lib/types';
	import type { InputRule } from '$lib/utils/rule-input';

	interface Props {
		accounts: Account[];
		builtInRules: InputRule[];
		userRules: InputRule[];
		onsave: (rules: InputRule[]) => Promise<void>;
	}

	let { accounts, builtInRules, userRules, onsave }: Props = $props();

	let adding = $state(false);
	let form = $state(emptyForm());
	let error = $state('');

	function emptyForm() {
		return {
			name: '',
			keywords: '',
			debit: '',
			credit: '事業主借',
			description: '',
			vendor: '',
			evidence: false,
			previousMonth: false
		};
	}

	const accountNames = $derived(accounts.map((a) => a.name));

	async function addRule(e: SubmitEvent) {
		e.preventDefault();
		error = '';
		const keywords = form.keywords
			.split(/[,、\s]+/)
			.map((k) => k.trim())
			.filter(Boolean);
		if (!form.name.trim() || keywords.length === 0 || !form.description.trim()) {
			error = 'ルール名・キーワード・摘要を入れてください';
			return;
		}
		if (!accountNames.includes(form.debit) || !accountNames.includes(form.credit)) {
			error = '借方・貸方は一覧の勘定科目から選んでください';
			return;
		}
		const rule: InputRule = {
			id: `user-${crypto.randomUUID()}`,
			name: form.name.trim(),
			keywords,
			debit: form.debit,
			credit: form.credit,
			description: form.description.trim(),
			...(form.vendor.trim() ? { vendor: form.vendor.trim() } : {}),
			...(form.evidence ? { evidence: true } : {}),
			...(form.previousMonth ? { previousMonth: true } : {})
		};
		await onsave([...userRules, rule]);
		form = emptyForm();
		adding = false;
	}

	async function removeRule(id: string) {
		await onsave(userRules.filter((r) => r.id !== id));
	}
</script>

{#snippet ruleRow(rule: InputRule)}
	<li class="flex items-start gap-2 py-1.5">
		<div class="min-w-0 flex-1">
			<p class="font-medium">{rule.name}</p>
			<p class="text-muted-foreground">
				{rule.keywords.join('・')} → {rule.debit} / {rule.credit}
				{#if rule.vendor}（{rule.vendor}）{/if}
			</p>
		</div>
		{#if !rule.builtIn}
			<Button
				variant="ghost"
				size="icon"
				class="size-7 shrink-0"
				onclick={() => removeRule(rule.id)}
				title="このルールを削除"
			>
				<Trash2 class="size-3.5" />
				<span class="sr-only">{rule.name}を削除</span>
			</Button>
		{/if}
	</li>
{/snippet}

<div class="max-h-[45vh] space-y-3 overflow-y-auto border-b bg-muted/30 px-4 py-3 text-xs">
	<p class="text-muted-foreground">
		入力した言葉にキーワードが含まれると、そのルールで仕訳を作ります。「a+b」は a と b
		の両方があるとき。自分のルールは既定のルールより優先します。
	</p>

	<section aria-labelledby="my-rules">
		<div class="mb-1 flex items-center justify-between">
			<h3 id="my-rules" class="font-semibold">自分のルール（{userRules.length}）</h3>
			{#if !adding}
				<Button
					variant="outline"
					size="sm"
					class="h-7 gap-1 text-xs"
					onclick={() => (adding = true)}
				>
					<Plus class="size-3" />
					ルールを追加
				</Button>
			{/if}
		</div>

		{#if adding}
			<form class="mb-2 space-y-2 rounded-md border bg-background p-3" onsubmit={addRule}>
				<datalist id="rule-accounts">
					{#each accountNames as name (name)}<option value={name}></option>{/each}
				</datalist>
				<label class="block space-y-1">
					<span>ルール名</span>
					<Input bind:value={form.name} placeholder="例：取引先Aの入金" class="h-8 text-xs" />
				</label>
				<label class="block space-y-1">
					<span>キーワード（読点・空白で区切る。両方必要なら a+b）</span>
					<Input bind:value={form.keywords} placeholder="例：取引先A+入金" class="h-8 text-xs" />
				</label>
				<div class="grid grid-cols-2 gap-2">
					<label class="block space-y-1">
						<span>借方</span>
						<Input
							bind:value={form.debit}
							list="rule-accounts"
							placeholder="普通預金"
							class="h-8 text-xs"
						/>
					</label>
					<label class="block space-y-1">
						<span>貸方</span>
						<Input bind:value={form.credit} list="rule-accounts" class="h-8 text-xs" />
					</label>
				</div>
				<label class="block space-y-1">
					<span>摘要（{'{月}'} は何月分に置き換わる）</span>
					<Input
						bind:value={form.description}
						placeholder="例：取引先A {'{月}'}分報酬入金"
						class="h-8 text-xs"
					/>
				</label>
				<label class="block space-y-1">
					<span>取引先（任意）</span>
					<Input bind:value={form.vendor} class="h-8 text-xs" />
				</label>
				<label class="flex items-center gap-2">
					<input type="checkbox" bind:checked={form.evidence} class="size-4" />
					証憑（領収書など）が要る
				</label>
				<label class="flex items-center gap-2">
					<input type="checkbox" bind:checked={form.previousMonth} class="size-4" />
					{'{月}'} を前の月にする（前月分の入金など）
				</label>
				{#if error}<p class="text-destructive" role="alert">{error}</p>{/if}
				<div class="flex justify-end gap-2">
					<Button
						type="button"
						variant="ghost"
						size="sm"
						class="h-7 text-xs"
						onclick={() => {
							adding = false;
							error = '';
						}}>やめる</Button
					>
					<Button type="submit" size="sm" class="h-7 text-xs">追加</Button>
				</div>
			</form>
		{/if}

		{#if userRules.length > 0}
			<ul class="divide-y">
				{#each userRules as rule (rule.id)}{@render ruleRow(rule)}{/each}
			</ul>
		{:else if !adding}
			<p class="text-muted-foreground">
				まだありません。よく入れる取引をルールにすると、AIを使わずに入力できます。
			</p>
		{/if}
	</section>

	<section aria-labelledby="builtin-rules">
		<h3 id="builtin-rules" class="mb-1 font-semibold">
			最初から入っているルール（{builtInRules.length}）
		</h3>
		<ul class="divide-y">
			{#each builtInRules as rule (rule.id)}{@render ruleRow(rule)}{/each}
		</ul>
	</section>
</div>
