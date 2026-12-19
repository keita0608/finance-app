import { describe, expect, it } from 'vitest';
import type { Account } from '$lib/types';
import { resolveAccount, suggestionToJournalData, type SuggestedJournal } from './assistant';

const acc = (code: string, name: string, extra: Partial<Account> = {}): Account => ({
	code,
	name,
	type: 'asset',
	isSystem: true,
	createdAt: '2026-01-01T00:00:00Z',
	...extra
});

const accounts: Account[] = [
	acc('1002', '普通預金', { defaultTaxCategory: 'na' }),
	acc('1003', '定期預金', { defaultTaxCategory: 'na' }),
	acc('5005', '旅費交通費', { type: 'expense', defaultTaxCategory: 'purchase_10' }),
	acc('3002', '事業主借', { type: 'equity', defaultTaxCategory: 'na' })
];

const base = (over: Partial<SuggestedJournal> = {}): SuggestedJournal => ({
	date: '2026-12-19',
	description: '電車代',
	vendor: 'JR東日本',
	lines: [
		{ type: 'debit', accountName: '旅費交通費', amount: 480, taxCategory: 'purchase_10' },
		{ type: 'credit', accountName: '事業主借', amount: 480 }
	],
	...over
});

describe('resolveAccount', () => {
	it('完全一致を優先する', () => {
		expect(resolveAccount('普通預金', accounts).code).toBe('1002');
	});
	it('科目コードでも一致する', () => {
		expect(resolveAccount('5005', accounts).name).toBe('旅費交通費');
	});
	it('部分一致が1件なら採用する', () => {
		expect(resolveAccount('交通費', accounts).code).toBe('5005');
	});
	it('部分一致が複数ならエラー', () => {
		expect(() => resolveAccount('預金', accounts)).toThrow(/候補が複数/);
	});
	it('見つからなければエラー', () => {
		expect(() => resolveAccount('接待交際費', accounts)).toThrow(/見つかりません/);
	});
});

describe('suggestionToJournalData', () => {
	it('正しい提案を登録データに変換する', () => {
		const data = suggestionToJournalData(base(), accounts);
		expect(data.lines.map((l) => [l.type, l.accountCode, l.amount, l.taxCategory])).toEqual([
			['debit', '5005', 480, 'purchase_10'],
			['credit', '3002', 480, 'na']
		]);
		expect(data.evidenceStatus).toBe('none');
	});

	it('貸借が一致しなければエラー', () => {
		const s = base();
		s.lines[1].amount = 500;
		expect(() => suggestionToJournalData(s, accounts)).toThrow(/一致しません/);
	});

	it('金額が負・小数・文字列ならエラー', () => {
		for (const bad of [-480, 480.5, '480' as unknown as number, 0]) {
			const s = base();
			s.lines[0].amount = bad;
			s.lines[1].amount = bad;
			expect(() => suggestionToJournalData(s, accounts)).toThrow(/金額/);
		}
	});

	it('存在しない日付ならエラー', () => {
		expect(() => suggestionToJournalData(base({ date: '2026-02-30' }), accounts)).toThrow(/日付/);
		expect(() => suggestionToJournalData(base({ date: '2026/12/19' }), accounts)).toThrow(/日付/);
	});

	it('片側しかない仕訳はエラー', () => {
		const s = base({
			lines: [
				{ type: 'debit', accountName: '旅費交通費', amount: 100 },
				{ type: 'debit', accountName: '普通預金', amount: 100 }
			]
		});
		expect(() => suggestionToJournalData(s, accounts)).toThrow(/両方/);
	});
});
