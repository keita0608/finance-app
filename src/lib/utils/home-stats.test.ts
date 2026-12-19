import { describe, it, expect } from 'vitest';
import {
	computeHomeStats,
	needsEvidence,
	formatMonthRanges,
	taxFilingDeadline,
	daysUntil,
	revenueByYear
} from './home-stats';
import type { Account, JournalEntry } from '$lib/types';

const accounts: Account[] = [
	{ code: '1003', name: '普通預金', type: 'asset', isSystem: true, createdAt: '' },
	{ code: '3002', name: '事業主借', type: 'equity', isSystem: true, createdAt: '' },
	{ code: '4001', name: '売上高', type: 'revenue', isSystem: true, createdAt: '' },
	{
		code: '5005',
		name: '旅費交通費',
		type: 'expense',
		isSystem: true,
		createdAt: '',
		evidenceOptional: true
	},
	{ code: '5008', name: '消耗品費', type: 'expense', isSystem: true, createdAt: '' }
];

function j(
	id: string,
	date: string,
	dr: string,
	cr: string,
	amount: number,
	vendor = '',
	withEvidence = false
): JournalEntry {
	return {
		id,
		date,
		vendor,
		description: '',
		evidenceStatus: withEvidence ? 'digital' : 'none',
		attachments: [],
		lines: [
			{ id: id + 'd', type: 'debit', accountCode: dr, amount },
			{ id: id + 'c', type: 'credit', accountCode: cr, amount }
		],
		createdAt: '',
		updatedAt: ''
	};
}

const journals = [
	j('1', '2026-04-10', '1003', '4001', 100000, '取引先A', true),
	j('2', '2026-04-20', '5008', '3002', 30000),
	j('3', '2026-05-02', '5005', '3002', 5000),
	j('4', '2026-07-01', '1003', '4001', 50000, '取引先B', true),
	j('5', '2025-12-01', '1003', '4001', 99999, '取引先A', true)
];

describe('needsEvidence', () => {
	it('証憑不要科目は対象外', () => {
		expect(needsEvidence(journals[1], accounts)).toBe(true);
		expect(needsEvidence(journals[2], accounts)).toBe(false);
		expect(needsEvidence(journals[0], accounts)).toBe(false);
	});
});

describe('computeHomeStats', () => {
	const s = computeHomeStats(journals, accounts, 2026, new Date(2026, 7, 15));

	it('月ごとと年間の売上・経費を集計する', () => {
		expect(s.months[3]).toMatchObject({
			count: 2,
			revenue: 100000,
			expense: 30000,
			missingEvidence: 1
		});
		expect(s.revenue).toBe(150000);
		expect(s.expense).toBe(35000);
		expect(s.profit).toBe(115000);
	});

	it('取引先別の売上と科目別の経費', () => {
		expect(s.revenueByVendor).toEqual([
			{ name: '取引先A', amount: 100000 },
			{ name: '取引先B', amount: 50000 }
		]);
		expect(s.expenseByAccount[0]).toEqual({ name: '消耗品費', amount: 30000 });
		expect(s.missingEvidence).toEqual({ count: 1, amount: 30000 });
	});

	it('最初の仕訳の月から今月までの空いている月', () => {
		expect(s.firstMonth).toBe(4);
		expect(s.lastMonth).toBe(8);
		expect(s.emptyMonths).toEqual([6, 8]);
	});

	it('過去の年は 12 月まで見る', () => {
		expect(computeHomeStats(journals, accounts, 2025, new Date(2026, 7, 15)).lastMonth).toBe(12);
	});
});

describe('補助関数', () => {
	it('月の並びを短く書く', () => {
		expect(formatMonthRanges([8, 9, 10, 12, 3])).toBe('3月、8〜10月、12月');
	});

	it('確定申告の期限は土日なら翌月曜', () => {
		expect(taxFilingDeadline(2026).getDate()).toBe(15); // 2027-03-15 は月曜
		expect(taxFilingDeadline(2025).getDate()).toBe(16); // 2026-03-15 は日曜
	});

	it('日数を数える', () => {
		expect(daysUntil(new Date(2027, 2, 15), new Date(2026, 11, 19))).toBe(86);
	});

	it('年ごとの売上', () => {
		const r = revenueByYear(journals, accounts);
		expect(r.get(2026)).toBe(150000);
		expect(r.get(2025)).toBe(99999);
	});
});
