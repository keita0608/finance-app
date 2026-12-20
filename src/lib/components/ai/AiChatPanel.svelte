<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { base } from '$app/paths';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Textarea } from '$lib/components/ui/textarea/index.js';
	import {
		Bot,
		ListChecks,
		Loader2,
		Pencil,
		Plus,
		Send,
		Sparkles,
		Trash2,
		X
	} from '@lucide/svelte';
	import { getSetting, setSetting } from '$lib/db';
	import InputRulesSection from './InputRulesSection.svelte';
	import {
		runRuleInput,
		sanitizeUserRules,
		type InputRule,
		type RuleInputResult
	} from '$lib/utils/rule-input';
	import { DEFAULT_INPUT_RULES } from '$lib/utils/rule-input-defaults';
	import {
		buildSystemPrompt,
		buildJournalContext,
		sendChat,
		extractSuggestedJournals,
		stripJournalBlocks,
		type ChatMessage,
		type SuggestedJournal
	} from '$lib/ai/assistant';
	import type { Account, AiSettings, JournalEntry } from '$lib/types';
	import { TaxCategoryLabels, type TaxCategory } from '$lib/types';
	import { toast } from 'svelte-sonner';
	import { localDateString } from '$lib/utils/date';

	interface Props {
		accounts: Account[];
		journals?: JournalEntry[];
		oncreatejournal: (suggestion: SuggestedJournal) => Promise<void>;
		open?: boolean;
		/** 入力欄に最初から入れておく文（ホームの仕訳入力から渡される） */
		draft?: string;
		/** draft を入れたらすぐ送る */
		autosend?: boolean;
		/** 登録済みの取引先の名前（「@取引先」の部分一致に使う） */
		vendors?: string[];
	}

	/** ルールで答えたメッセージには source: 'rule' を付け、AIには送らない */
	type PanelMessage = ChatMessage & { source?: 'rule'; input?: string };

	let {
		accounts,
		journals = [],
		oncreatejournal,
		open = $bindable(false),
		draft = '',
		autosend = false,
		vendors = []
	}: Props = $props();

	// チャット履歴の保存キーと上限
	const HISTORY_KEY = 'aiChatHistory';
	const HISTORY_LIMIT = 100; // 端末に保存する最大メッセージ数
	const CONTEXT_LIMIT = 20; // APIに送信する直近メッセージ数（コスト抑制）

	let aiSettings = $state<AiSettings | null>(null);
	let namingRules = $state<string | undefined>(undefined);
	let settingsLoaded = $state(false);
	let input = $state('');
	let isComposing = $state(false);
	let isLoading = $state(false);
	let streamingText = $state('');
	let messages = $state<PanelMessage[]>([]);
	let userRules = $state<InputRule[]>([]);
	let showRules = $state(false);
	/** 日付を省いた入力の基準（直前に作った仕訳の日付） */
	let baseDate = $state(localDateString());
	let inputRef = $state<HTMLTextAreaElement | null>(null);
	let scrollRef = $state<HTMLDivElement | null>(null);
	let abortController: AbortController | null = null;

	// ホームから渡された文を入力欄に入れる（autosend のときはそのまま送る）
	let handledDraft = '';
	$effect(() => {
		if (!draft || draft === handledDraft) return;
		handledDraft = draft;
		input = draft;
		if (autosend) handleSend();
	});

	function persistMessages() {
		try {
			localStorage.setItem(
				HISTORY_KEY,
				JSON.stringify($state.snapshot(messages).slice(-HISTORY_LIMIT))
			);
		} catch {
			// 容量超過等は無視（履歴保存は補助機能のため）
		}
	}

	function clearHistory() {
		messages = [];
		localStorage.removeItem(HISTORY_KEY);
	}

	const activeApiKey = $derived.by(() => {
		if (!aiSettings) return '';
		return aiSettings.provider === 'claude'
			? (aiSettings.claudeApiKey ?? '')
			: (aiSettings.geminiApiKey ?? '');
	});

	const providerLabel = $derived(aiSettings?.provider === 'gemini' ? 'Gemini' : 'Claude');

	async function loadSettings() {
		if (settingsLoaded) return;
		const [ai, naming, rules] = await Promise.all([
			getSetting('aiSettings'),
			getSetting('journalNamingRules'),
			getSetting('inputRules')
		]);
		aiSettings = ai ?? null;
		namingRules = naming;
		userRules = sanitizeUserRules(rules);
		settingsLoaded = true;
	}

	async function togglePanel() {
		open = !open;
		localStorage.setItem('aiPanelOpen', String(open));
		if (open) await loadSettings();
	}

	function closePanel() {
		open = false;
		localStorage.setItem('aiPanelOpen', 'false');
	}

	onMount(() => {
		// PC画面ではデフォルトで表示（ユーザーが閉じた場合はその状態を記憶）
		const saved = localStorage.getItem('aiPanelOpen');
		const isDesktop = window.matchMedia('(min-width: 1024px)').matches;
		open = saved !== null ? saved === 'true' : isDesktop;
		if (open) loadSettings();

		// チャット履歴を復元
		try {
			const savedHistory = localStorage.getItem(HISTORY_KEY);
			if (savedHistory) {
				const parsed = JSON.parse(savedHistory);
				if (Array.isArray(parsed)) {
					messages = parsed;
					scrollToBottom();
				}
			}
		} catch {
			// 壊れた履歴は無視
		}
	});

	async function scrollToBottom() {
		await tick();
		scrollRef?.scrollTo({ top: scrollRef.scrollHeight });
	}

	async function saveUserRules(rules: InputRule[]) {
		await setSetting('inputRules', JSON.parse(JSON.stringify(rules)));
		userRules = rules;
		toast.success('ルールを保存しました');
	}

	function ruleReply(r: RuleInputResult, text: string): string {
		if (r.kind === 'matched') {
			const notes = [
				r.evidence ? '証憑（領収書など）を、作成したあとに添付してください。' : '',
				r.note
			].filter(Boolean);
			return [
				`ルール「${r.rule.name}」で作りました。`,
				...notes,
				'```json:journal\n' + JSON.stringify(r.journal) + '\n```'
			].join('\n');
		}
		if (r.kind === 'need-amount') {
			return `ルール「${r.rule.name}」に当てはまりました。金額も書いてください（例：${text} 1000）。`;
		}
		const hints = r.partial.map(
			(p) => `「${p.rule.name}」は「${p.missing.join('・')}」も書くと当てはまります。`
		);
		return [
			'ルールに当てはまりませんでした。',
			...hints,
			'上の「ルール」から追加するか、設定ページでAIのAPIキーを登録すると、AIに聞けます。'
		].join('\n');
	}

	/**
	 * 送信：まずルールで仕訳を作り、当てはまらないときだけAIに聞く
	 * @param forceAi ルールを使わずにAIに聞く
	 */
	async function handleSend(opts: { forceAi?: boolean; text?: string } = {}) {
		const text = (opts.text ?? input).trim();
		if (!text || isLoading) return;
		await loadSettings();

		if (!opts.forceAi) {
			const result = runRuleInput(text, [...userRules, ...DEFAULT_INPUT_RULES], {
				baseDate,
				today: localDateString(),
				vendors
			});
			if (result.kind !== 'no-match' || !activeApiKey) {
				if (opts.text === undefined) input = '';
				if (result.kind === 'matched') baseDate = result.journal.date;
				messages = [
					...messages,
					{ role: 'user', content: text, source: 'rule' },
					{ role: 'assistant', content: ruleReply(result, text), source: 'rule', input: text }
				];
				persistMessages();
				await scrollToBottom();
				return;
			}
		}
		if (!aiSettings || !activeApiKey) {
			toast.error('AIのAPIキーが設定されていません（設定ページで登録できます）');
			return;
		}

		if (opts.text === undefined) input = '';
		messages = [...messages, { role: 'user', content: text }];
		persistMessages();
		isLoading = true;
		streamingText = '';
		await scrollToBottom();

		abortController = new AbortController();
		try {
			const today = localDateString();
			const systemPrompt = buildSystemPrompt(accounts, today, namingRules);
			const journalContext = buildJournalContext(journals, accounts);
			const full = await sendChat({
				provider: aiSettings.provider,
				apiKey: activeApiKey,
				systemPrompt,
				journalContext,
				// コスト抑制のため直近のみ送信（履歴表示は全件保持）。ルールで答えたやり取りは送らない
				messages: messages.filter((m) => !m.source).slice(-CONTEXT_LIMIT),
				onDelta: (delta) => {
					streamingText += delta;
					scrollRef?.scrollTo({ top: scrollRef.scrollHeight });
				},
				signal: abortController.signal
			});
			messages = [...messages, { role: 'assistant', content: full }];
		} catch (e) {
			console.error('AIアシスタントエラー:', e);
			const msg = e instanceof Error ? e.message : 'エラーが発生しました';
			messages = [
				...messages,
				{ role: 'assistant', content: `⚠️ ${msg}\n\nAPIキーが正しいか設定ページでご確認ください。` }
			];
		} finally {
			persistMessages();
			isLoading = false;
			streamingText = '';
			abortController = null;
			await scrollToBottom();
		}
	}

	function handleKeydown(e: KeyboardEvent) {
		// IME変換中のEnterは無視
		if (e.key === 'Enter' && !e.shiftKey && !isComposing && !(e as KeyboardEvent).isComposing) {
			e.preventDefault();
			handleSend();
		}
	}

	/** ルールで作った案を直す：元の入力を入力欄に戻す */
	async function editInput(text: string) {
		input = text;
		await tick();
		inputRef?.focus();
	}

	async function handleCreateJournal(suggestion: SuggestedJournal) {
		try {
			await oncreatejournal(suggestion);
			baseDate = suggestion.date;
			toast.success('仕訳を作成しました');
		} catch (e) {
			const msg = e instanceof Error ? e.message : '仕訳の作成に失敗しました';
			toast.error(msg);
		}
	}

	function debitLines(s: SuggestedJournal) {
		return s.lines.filter((l) => l.type === 'debit');
	}
	function creditLines(s: SuggestedJournal) {
		return s.lines.filter((l) => l.type === 'credit');
	}
	function taxLabel(tax?: string): string {
		if (!tax) return '';
		return TaxCategoryLabels[tax as TaxCategory] ?? '';
	}
</script>

<!-- フローティングボタン（パネルを開いている間は、パネルの × で閉じるので出さない） -->
{#if !open}
	<button
		type="button"
		class="fixed right-4 bottom-4 z-30 flex size-12 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg transition-transform hover:scale-105"
		onclick={togglePanel}
		title="仕訳の入力"
	>
		<Sparkles class="size-5" />
		<span class="sr-only">仕訳の入力を開く</span>
	</button>
{/if}

<!-- チャットパネル -->
{#if open}
	<div
		class="fixed top-14 right-0 bottom-0 z-20 flex w-full flex-col border-l bg-background shadow-xl sm:w-96 lg:w-[var(--input-panel-width)]"
	>
		<!-- ヘッダー -->
		<div class="flex items-center gap-2 border-b px-4 py-3">
			<Bot class="size-5 text-primary" />
			<div class="flex-1">
				<p class="text-sm font-semibold">仕訳の入力</p>
				<p class="text-xs text-muted-foreground">
					{#if !settingsLoaded || activeApiKey}
						ルールで作成・当てはまらないときはAI（{providerLabel}）
					{:else}
						ルールで作成（AIは未設定）
					{/if}
				</p>
			</div>
			<Button
				variant={showRules ? 'secondary' : 'ghost'}
				size="sm"
				class="h-8 gap-1 text-xs"
				onclick={async () => {
					await loadSettings();
					showRules = !showRules;
				}}
				aria-expanded={showRules}
			>
				<ListChecks class="size-4" />
				ルール
			</Button>
			{#if messages.length > 0}
				<Button
					variant="ghost"
					size="icon"
					class="size-8"
					onclick={clearHistory}
					title="履歴をクリア"
				>
					<Trash2 class="size-4" />
					<span class="sr-only">履歴をクリア</span>
				</Button>
			{/if}
			<Button variant="ghost" size="icon" class="size-8" onclick={closePanel}>
				<X class="size-4" />
				<span class="sr-only">閉じる</span>
			</Button>
		</div>

		{#if showRules}
			<InputRulesSection
				{accounts}
				builtInRules={DEFAULT_INPUT_RULES}
				{userRules}
				onsave={saveUserRules}
			/>
		{/if}

		<!-- メッセージ一覧 -->
		<div bind:this={scrollRef} class="flex-1 space-y-3 overflow-y-auto p-4">
			{#if messages.length === 0 && !isLoading}
				<div class="space-y-2 rounded-lg bg-muted/50 p-3 text-xs text-muted-foreground">
					<p class="font-medium">日付・内容・金額を1行で（順不同）</p>
					<ul class="list-disc space-y-0.5 pl-4">
						<li>12/3 新幹線 14920 #10512 @JR東海</li>
						<li>タクシー 2,000円 客先訪問</li>
						<li>出張 高速 3200 宿泊 9800</li>
					</ul>
					<p>
						ルールに当てはまれば、AIを使わずにその場で仕訳の案を作ります。当てはまらないときだけAIに聞きます{#if settingsLoaded && !activeApiKey}（AIを使うには<a
								href="{base}/settings"
								class="underline">設定ページ</a
							>でAPIキーを登録）{/if}。
					</p>
				</div>
			{/if}

			{#each messages as message, i (i)}
				{#if message.role === 'user'}
					<div
						class="ml-8 rounded-lg bg-primary px-3 py-2 text-sm whitespace-pre-wrap text-primary-foreground"
					>
						{message.content}
					</div>
				{:else}
					{@const journals = extractSuggestedJournals(message.content)}
					{@const displayText = stripJournalBlocks(message.content)}
					<div class="mr-4 space-y-2">
						{#if displayText}
							<div class="rounded-lg bg-muted px-3 py-2 text-sm whitespace-pre-wrap">
								{displayText}
							</div>
						{/if}
						{#each journals as journal, j (j)}
							<div class="rounded-lg border border-primary/30 bg-primary/5 p-3 text-xs">
								<p class="mb-1 font-medium">
									📝 {journal.date}
									{journal.description}
									{#if journal.vendor}<span class="text-muted-foreground">（{journal.vendor}）</span
										>{/if}
								</p>
								<div class="mb-2 grid grid-cols-2 gap-2">
									<div>
										<p class="text-muted-foreground">借方</p>
										{#each debitLines(journal) as line, k (k)}
											<p>
												{line.accountName} ¥{line.amount.toLocaleString()}
												{#if taxLabel(line.taxCategory)}<span class="text-muted-foreground"
														>({taxLabel(line.taxCategory)})</span
													>{/if}
											</p>
										{/each}
									</div>
									<div>
										<p class="text-muted-foreground">貸方</p>
										{#each creditLines(journal) as line, k (k)}
											<p>
												{line.accountName} ¥{line.amount.toLocaleString()}
												{#if taxLabel(line.taxCategory)}<span class="text-muted-foreground"
														>({taxLabel(line.taxCategory)})</span
													>{/if}
											</p>
										{/each}
									</div>
								</div>
								<div class="flex gap-2">
									<Button
										size="sm"
										class="h-7 flex-1 gap-1 text-xs"
										onclick={() => handleCreateJournal(journal)}
									>
										<Plus class="size-3" />
										この仕訳を作成
									</Button>
									{#if message.source === 'rule' && message.input}
										{@const original = message.input}
										<Button
											size="sm"
											variant="outline"
											class="h-7 gap-1 text-xs"
											onclick={() => editInput(original)}
										>
											<Pencil class="size-3" />
											修正
										</Button>
										{#if activeApiKey}
											<Button
												size="sm"
												variant="outline"
												class="h-7 gap-1 text-xs"
												onclick={() => handleSend({ forceAi: true, text: original })}
											>
												<Sparkles class="size-3" />
												AIに聞く
											</Button>
										{/if}
									{/if}
								</div>
							</div>
						{/each}
					</div>
				{/if}
			{/each}

			{#if isLoading}
				<div class="mr-4 rounded-lg bg-muted px-3 py-2 text-sm whitespace-pre-wrap">
					{#if streamingText}
						{stripJournalBlocks(streamingText) || streamingText}
					{:else}
						<Loader2 class="size-4 animate-spin text-muted-foreground" />
					{/if}
				</div>
			{/if}
		</div>

		<!-- 入力欄 -->
		<div class="border-t p-3">
			<div class="flex items-end gap-2">
				<Textarea
					bind:value={input}
					onkeydown={handleKeydown}
					oncompositionstart={() => (isComposing = true)}
					oncompositionend={() => (isComposing = false)}
					bind:ref={inputRef}
					placeholder="例：12/3 新幹線 14920 #10512"
					class="max-h-32 min-h-10 flex-1 resize-none text-sm"
					rows={1}
				/>
				<Button
					size="icon"
					class="size-10 shrink-0"
					disabled={!input.trim() || isLoading}
					onclick={() => handleSend()}
				>
					<Send class="size-4" />
					<span class="sr-only">送信</span>
				</Button>
			</div>
			<p class="mt-1 text-[10px] text-muted-foreground">
				Enterで送信 /
				Shift+Enterで改行。案を確かめてから作成してください（AIの回答は参考情報です）。
			</p>
		</div>
	</div>
{/if}
