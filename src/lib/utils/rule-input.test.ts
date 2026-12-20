import { describe, expect, it } from 'vitest';
import {
	matchRule,
	parseAmountToken,
	parseLine,
	runRuleInput,
	sanitizeUserRules,
	type InputRule,
	type RuleInputContext
} from './rule-input';
import { DEFAULT_INPUT_RULES } from './rule-input-defaults';
import { suggestionToJournalData } from '$lib/ai/assistant';
import { defaultAccounts } from '$lib/db/seed';

const ctx: RuleInputContext = {
	baseDate: '2026-12-10',
	today: '2026-12-20',
	vendors: ['東海旅客鉄道株式会社', '株式会社サンプル']
};

const run = (line: string, rules: InputRule[] = DEFAULT_INPUT_RULES) =>
	runRuleInput(line, rules, ctx);

describe('parseLine', () => {
	it('日付・金額・案件番号・取引先・言葉を順不同で読む', () => {
		const p = parseLine('新幹線 12/3 14,920円 #10512 @東海', ctx);
		expect(p).toMatchObject({
			date: '2026-12-03',
			amounts: [14920],
			cases: ['10512'],
			vendor: '東海',
			words: ['新幹線']
		});
	});

	it('全角の数字・記号も読める', () => {
		const p = parseLine('１２／３　新幹線　１４，９２０', ctx);
		expect(p.date).toBe('2026-12-03');
		expect(p.amounts).toEqual([14920]);
	});

	it('今日・昨日・3日・12月3日・年付きの日付', () => {
		expect(parseLine('今日', ctx).date).toBe('2026-12-20');
		expect(parseLine('昨日', ctx).date).toBe('2026-12-19');
		expect(parseLine('3日', ctx).date).toBe('2026-12-03');
		expect(parseLine('11月30日', ctx).date).toBe('2026-11-30');
		expect(parseLine('2025-01-05', ctx).date).toBe('2025-01-05');
	});

	it('存在しない日付は日付として扱わない', () => {
		expect(parseLine('2/30', ctx).date).toBeNull();
	});

	it('金額の後の記号の無い5桁の数字は案件番号', () => {
		const p = parseLine('新幹線 14920 10512', ctx);
		expect(p.amounts).toEqual([14920]);
		expect(p.cases).toEqual(['10512']);
	});

	it('「10512&10516」は案件番号が2つ', () => {
		expect(parseLine('新幹線 23110 10512&10516', ctx).cases).toEqual(['10512', '10516']);
	});

	it('何月分', () => {
		expect(parseLine('11月分', ctx).month).toBe(11);
	});
});

describe('parseAmountToken', () => {
	it('いろいろな書き方の金額', () => {
		expect(parseAmountToken('14920')).toBe(14920);
		expect(parseAmountToken('14,920')).toBe(14920);
		expect(parseAmountToken('¥14,920')).toBe(14920);
		expect(parseAmountToken('1.5万')).toBe(15000);
		expect(parseAmountToken('3万円')).toBe(30000);
		expect(parseAmountToken('abc')).toBeNull();
	});
});

describe('runRuleInput', () => {
	it('新幹線：旅費交通費 / 事業主借、案件番号を摘要に入れる', () => {
		const r = run('12/3 新幹線 14920 10512');
		expect(r.kind).toBe('matched');
		if (r.kind !== 'matched') return;
		expect(r.journal).toEqual({
			date: '2026-12-03',
			description: '新幹線代（案件番号：10512）',
			vendor: '',
			lines: [
				{ type: 'debit', accountName: '旅費交通費', amount: 14920 },
				{ type: 'credit', accountName: '事業主借', amount: 14920 }
			]
		});
		expect(r.evidence).toBe(true);
	});

	it('日付を書かなければ直前に使った日付', () => {
		const r = run('タクシー 2000');
		expect(r.kind === 'matched' && r.journal.date).toBe('2026-12-10');
	});

	it('@取引先は登録済みの取引先に部分一致すればその名前にする', () => {
		const r = run('新幹線 14920 @東海');
		expect(r.kind === 'matched' && r.journal.vendor).toBe('東海旅客鉄道株式会社');
		const r2 = run('新幹線 14920 @知らない会社');
		expect(r2.kind === 'matched' && r2.journal.vendor).toBe('知らない会社');
	});

	it('ルールに使われなかった言葉は摘要に残す', () => {
		const r = run('タクシー 2000 客先訪問');
		expect(r.kind === 'matched' && r.journal.description).toBe('タクシー代（客先訪問）');
	});

	it('出張：内訳ごとに借方の行を分け、貸方は合計', () => {
		const r = run('出張 高速 3200 宿泊 9800 充電 1500');
		expect(r.kind).toBe('matched');
		if (r.kind !== 'matched') return;
		expect(r.journal.description).toBe('出張費用（高速道路代・宿泊費・充電代）');
		expect(r.journal.lines).toEqual([
			{ type: 'debit', accountName: '旅費交通費', amount: 3200 },
			{ type: 'debit', accountName: '旅費交通費', amount: 9800 },
			{ type: 'debit', accountName: '旅費交通費', amount: 1500 },
			{ type: 'credit', accountName: '事業主借', amount: 14500 }
		]);
	});

	it('金額が無ければ need-amount', () => {
		expect(run('新幹線').kind).toBe('need-amount');
	});

	it('当てはまるルールが無ければ no-match（AIに回す）', () => {
		const r = run('よく分からない支払い 5000');
		expect(r.kind).toBe('no-match');
	});

	it('どの既定ルールの結果も、そのまま仕訳として登録できる（科目が全部ある・貸借が一致する）', () => {
		const accounts = defaultAccounts.map((a) => ({ ...a }));
		for (const rule of DEFAULT_INPUT_RULES) {
			const key = rule.keywords[0].replace('+', ' ');
			const r = run(`${key} 1000`, [rule]);
			expect(r.kind, rule.name).toBe('matched');
			if (r.kind !== 'matched') continue;
			expect(() => suggestionToJournalData(r.journal, accounts), rule.name).not.toThrow();
		}
	});
});

describe('自分で追加したルール', () => {
	const mine: InputRule = {
		id: 'u1',
		name: '取引先の入金',
		keywords: ['サンプル+入金'],
		debit: '普通預金',
		credit: '売掛金',
		description: 'サンプル {月}分報酬入金',
		vendor: '株式会社サンプル',
		previousMonth: true
	};

	it('「a+b」は両方の言葉があるときだけ当てはまる', () => {
		expect(matchRule(['サンプル', '入金'], [mine]).best?.rule.id).toBe('u1');
		const { best, partial } = matchRule(['サンプル'], [mine]);
		expect(best).toBeNull();
		expect(partial[0].missing).toEqual(['入金']);
	});

	it('{月}は前の月（previousMonth）。何月分を書けばその月', () => {
		const r = runRuleInput('12/5 サンプル 入金 50000', [mine], ctx);
		expect(r.kind === 'matched' && r.journal.description).toBe('サンプル 11月分報酬入金');
		const r2 = runRuleInput('1/5 サンプル 入金 50000', [mine], ctx);
		expect(r2.kind === 'matched' && r2.journal.description).toBe('サンプル 12月分報酬入金');
		const r3 = runRuleInput('12/5 サンプル 入金 50000 10月分', [mine], ctx);
		expect(r3.kind === 'matched' && r3.journal.description).toBe('サンプル 10月分報酬入金');
	});

	it('同じ点数なら先に並んだルール（自分のルールを既定より先に並べる）', () => {
		const myTaxi: InputRule = {
			...DEFAULT_INPUT_RULES[4],
			id: 'u2',
			description: '自分のタクシー'
		};
		const r = runRuleInput('タクシー 1000', [myTaxi, ...DEFAULT_INPUT_RULES], ctx);
		expect(r.kind === 'matched' && r.rule.id).toBe('u2');
	});

	it('保存データの壊れたルールは読み飛ばす', () => {
		expect(sanitizeUserRules([mine, { id: 1 }, null, 'x'])).toEqual([{ ...mine, builtIn: false }]);
		expect(sanitizeUserRules(undefined)).toEqual([]);
	});
});
