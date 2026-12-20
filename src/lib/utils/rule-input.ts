/**
 * ルールで仕訳を作る（AI を使わない入力）
 *
 * 「12/3 新幹線 14,920 #10512 @JR東海」のような1行を読み、
 * キーワードに当てはまるルールから仕訳の案（SuggestedJournal）を作る。
 * 当てはまるルールが無いときだけ AI アシスタントに回す。
 *
 * 1行に書けるもの（順不同、空白区切り）:
 * - 日付: 12/3、12月3日、3日、2026-12-03、今日、昨日、おととい（年・月を省くと直前に使った日付の年・月）
 * - 金額: 14920、14,920、14,920円、¥14,920、1.5万
 * - 案件番号: #10512、案件10512、10512&10516（5桁の数字は金額の後なら案件番号として扱う）
 * - 取引先: @JR東海（登録済みの取引先の名前に部分一致すればその名前にする）
 * - 何月分: 11月分（「{月}」を使うルールの摘要に入る）
 * - それ以外の言葉: キーワード。ルールに使われなかった言葉は摘要の（）に残す
 */
import type { SuggestedJournal } from '$lib/ai/assistant';

/** 1つの仕訳を作るルール */
export interface InputRule {
	id: string;
	name: string;
	/** キーワード。どれか1つに当てはまれば使う。「a+b」は a と b の両方を含むとき */
	keywords: string[];
	/** 借方の勘定科目名 */
	debit: string;
	/** 貸方の勘定科目名 */
	credit: string;
	/** 摘要。「{月}」は何月分に置き換わる */
	description: string;
	vendor?: string;
	/** 金額を書かなかったときの金額 */
	amount?: number;
	/** 証憑（領収書など）が要る取引 */
	evidence?: boolean;
	/** 登録前に見せる注意 */
	note?: string;
	/** 「{月}」を前の月にする（入金など、前月分をまとめて受け取るもの） */
	previousMonth?: boolean;
	/**
	 * 内訳ごとに借方の行を分けるルール（出張費用など）。
	 * 「高速 3200 宿泊 9800」のように、内訳の言葉の直後に金額を書く。言葉 → [借方の勘定科目名, 摘要での呼び方]
	 */
	parts?: Record<string, [string, string]>;
	/** アプリに最初から入っているルール（画面で削除できない） */
	builtIn?: boolean;
}

/** 1行を読んだ結果 */
export interface ParsedLine {
	date: string | null;
	amounts: number[];
	cases: string[];
	vendor: string;
	words: string[];
	month: number | null;
	/** 「言葉 金額」の組（内訳ごとのルールで使う） */
	pairs: [string, number][];
}

export interface RuleMatch {
	rule: InputRule;
	/** 当てはまったキーワードの部分（小文字） */
	parts: string[];
}

export interface PartialMatch {
	rule: InputRule;
	/** 「a+b」のキーワードで足りなかった言葉 */
	missing: string[];
}

export type RuleInputResult =
	| {
			kind: 'matched';
			journal: SuggestedJournal;
			rule: InputRule;
			evidence: boolean;
			note: string;
	  }
	| { kind: 'need-amount'; rule: InputRule; parsed: ParsedLine }
	| { kind: 'no-match'; partial: PartialMatch[]; parsed: ParsedLine };

export interface RuleInputContext {
	/** 年・月を省いた日付の基準（直前に使った日付）。YYYY-MM-DD */
	baseDate: string;
	/** 今日。YYYY-MM-DD */
	today: string;
	/** 登録済みの取引先の名前（@の部分一致に使う） */
	vendors?: string[];
}

// ==================== 1行を読む ====================

const pad = (n: number) => String(n).padStart(2, '0');

/** 全角の英数字・記号を半角に、全角空白を半角空白にする */
export function toHalfWidth(s: string): string {
	return s
		.replace(/[０-９Ａ-Ｚａ-ｚ＠＃，．／：￥＆]/g, (c) =>
			String.fromCharCode(c.charCodeAt(0) - 0xfee0)
		)
		.replace(/\u3000/g, ' ');
}

function validDate(y: number, m: number, d: number): string | null {
	const dt = new Date(y, m - 1, d);
	return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d
		? `${y}-${pad(m)}-${pad(d)}`
		: null;
}

function shiftDays(ymd: string, days: number): string {
	const [y, m, d] = ymd.split('-').map(Number);
	const dt = new Date(y, m - 1, d + days);
	return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
}

export function parseDateToken(t: string, ctx: RuleInputContext): string | null {
	const [by, bm] = ctx.baseDate.split('-').map(Number);
	let m: RegExpMatchArray | null;
	if (t === '今日') return ctx.today;
	if (t === '昨日') return shiftDays(ctx.today, -1);
	if (t === 'おととい' || t === '一昨日') return shiftDays(ctx.today, -2);
	if ((m = t.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/))) return validDate(+m[1], +m[2], +m[3]);
	if ((m = t.match(/^(\d{1,2})\/(\d{1,2})$/) ?? t.match(/^(\d{1,2})月(\d{1,2})日$/)))
		return validDate(by, +m[1], +m[2]);
	if ((m = t.match(/^(\d{1,2})日$/))) return validDate(by, bm, +m[1]);
	return null;
}

export function parseAmountToken(t: string): number | null {
	let m: RegExpMatchArray | null;
	if ((m = t.match(/^(\d+(?:\.\d+)?)万円?$/))) return Math.round(parseFloat(m[1]) * 10000);
	if ((m = t.match(/^[¥]?(\d{1,3}(?:,\d{3})+|\d+)円?$/)))
		return parseInt(m[1].replace(/,/g, ''), 10);
	return null;
}

export function parseLine(line: string, ctx: RuleInputContext): ParsedLine {
	const tokens = toHalfWidth(line).trim().split(/\s+/).filter(Boolean);
	const r: ParsedLine = {
		date: null,
		amounts: [],
		cases: [],
		vendor: '',
		words: [],
		month: null,
		pairs: []
	};
	let pendingWord: string | null = null;
	for (const t of tokens) {
		let m: RegExpMatchArray | null;
		if (t[0] === '@' && t.length > 1) {
			r.vendor = t.slice(1);
			continue;
		}
		if ((m = t.match(/^(?:#|案件(?:番号)?[:：]?)(\d{3,6}(?:[&/、]\d{3,6})*)$/))) {
			r.cases.push(...m[1].split(/[&/、]/));
			continue;
		}
		if (/^\d{5}(?:[&/、]\d{5})+$/.test(t)) {
			r.cases.push(...t.split(/[&/、]/));
			continue;
		}
		const date = parseDateToken(t, ctx);
		if (date) {
			r.date = date;
			continue;
		}
		if ((m = t.match(/^(\d{1,2})月分$/)) && +m[1] >= 1 && +m[1] <= 12) {
			r.month = +m[1];
			continue;
		}
		const amount = parseAmountToken(t);
		if (amount !== null) {
			// 記号の無い5桁の数字が、すでに金額がある後に来たら案件番号
			if (!/[,円万¥]/.test(t) && /^\d{5}$/.test(t) && r.amounts.length > 0 && !pendingWord) {
				r.cases.push(t);
				continue;
			}
			r.amounts.push(amount);
			if (pendingWord) {
				r.pairs.push([pendingWord, amount]);
				pendingWord = null;
			}
			continue;
		}
		r.words.push(t);
		pendingWord = t;
	}
	return r;
}

// ==================== ルールを選ぶ ====================

/** 言葉からルールを選ぶ。多くの言葉が当てはまるキーワード、長いキーワードを優先 */
export function matchRule(
	words: string[],
	rules: InputRule[]
): { best: RuleMatch | null; partial: PartialMatch[] } {
	const lower = words.map((w) => w.toLowerCase());
	let best: (RuleMatch & { score: number }) | null = null;
	const partial = new Map<string, PartialMatch>();
	for (const rule of rules) {
		for (const key of rule.keywords) {
			const parts = key
				.toLowerCase()
				.split('+')
				.map((p) => p.trim())
				.filter(Boolean);
			if (parts.length === 0) continue;
			const hit = parts.filter((p) => lower.some((w) => w.includes(p)));
			if (hit.length === parts.length) {
				const score = parts.length * 100 + key.length;
				if (!best || score > best.score) best = { rule, parts, score };
			} else if (hit.length > 0 && parts.length > 1 && !partial.has(rule.id)) {
				partial.set(rule.id, { rule, missing: parts.filter((p) => !hit.includes(p)) });
			}
		}
	}
	return {
		best: best ? { rule: best.rule, parts: best.parts } : null,
		partial: best ? [] : [...partial.values()]
	};
}

function resolveVendor(name: string, vendors: string[]): string {
	const k = name.toLowerCase();
	return (
		vendors.find((v) => v.toLowerCase() === k) ??
		vendors.find((v) => v.toLowerCase().includes(k)) ??
		name
	);
}

// ==================== 仕訳を作る ====================

export function buildJournal(
	parsed: ParsedLine,
	match: RuleMatch,
	ctx: RuleInputContext
): RuleInputResult {
	const { rule } = match;
	const date = parsed.date ?? ctx.baseDate;
	const usedByKeyword = (w: string) => match.parts.some((p) => w.toLowerCase().includes(p));
	const usedByParts = new Set<string>();

	let lines: SuggestedJournal['lines'];
	let description: string;

	if (rule.parts) {
		const debits: SuggestedJournal['lines'] = [];
		const labels: string[] = [];
		for (const [word, amount] of parsed.pairs) {
			const key = Object.keys(rule.parts).find((k) => word.toLowerCase().includes(k.toLowerCase()));
			if (!key) continue;
			const [account, label] = rule.parts[key];
			debits.push({ type: 'debit', accountName: account, amount });
			if (!labels.includes(label)) labels.push(label);
			usedByParts.add(word);
		}
		if (debits.length === 0) {
			const amount = parsed.amounts[0] ?? rule.amount;
			if (!amount) return { kind: 'need-amount', rule, parsed };
			debits.push({ type: 'debit', accountName: rule.debit, amount });
		}
		const total = debits.reduce((s, l) => s + l.amount, 0);
		lines = [...debits, { type: 'credit', accountName: rule.credit, amount: total }];
		description = rule.description.replace('{内訳}', labels.join('・') || '内訳');
	} else {
		const amount = parsed.amounts[0] ?? rule.amount;
		if (!amount) return { kind: 'need-amount', rule, parsed };
		lines = [
			{ type: 'debit', accountName: rule.debit, amount },
			{ type: 'credit', accountName: rule.credit, amount }
		];
		description = rule.description;
	}

	if (description.includes('{月}')) {
		let month = parsed.month ?? Number(date.slice(5, 7));
		if (!parsed.month && rule.previousMonth) month = month === 1 ? 12 : month - 1;
		description = description.replace('{月}', `${month}月`);
	}

	const memo = parsed.words.filter((w) => !usedByKeyword(w) && !usedByParts.has(w));
	const extra: string[] = [];
	if (parsed.cases.length > 0) extra.push(`案件番号：${parsed.cases.join('&')}`);
	if (memo.length > 0) extra.push(memo.join(' '));
	if (extra.length > 0) description += `（${extra.join('・')}）`;

	const vendor = parsed.vendor
		? resolveVendor(parsed.vendor, ctx.vendors ?? [])
		: (rule.vendor ?? '');

	return {
		kind: 'matched',
		journal: { date, description, vendor, lines },
		rule,
		evidence: !!rule.evidence,
		note: rule.note ?? ''
	};
}

/** 1行をルールで仕訳にする */
export function runRuleInput(
	line: string,
	rules: InputRule[],
	ctx: RuleInputContext
): RuleInputResult {
	const parsed = parseLine(line, ctx);
	const { best, partial } = matchRule(parsed.words, rules);
	if (!best) return { kind: 'no-match', partial, parsed };
	return buildJournal(parsed, best, ctx);
}

/** 画面で追加したルールのデータを確かめる（壊れたデータを読み飛ばす） */
export function sanitizeUserRules(raw: unknown): InputRule[] {
	if (!Array.isArray(raw)) return [];
	return raw
		.filter(
			(r): r is InputRule =>
				!!r &&
				typeof r === 'object' &&
				typeof (r as InputRule).id === 'string' &&
				typeof (r as InputRule).name === 'string' &&
				Array.isArray((r as InputRule).keywords) &&
				typeof (r as InputRule).debit === 'string' &&
				typeof (r as InputRule).credit === 'string' &&
				typeof (r as InputRule).description === 'string'
		)
		.map((r) => ({ ...r, builtIn: false }));
}
