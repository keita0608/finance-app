import { describe, expect, it } from 'vitest';
import type { BackupData } from '$lib/types';
import { buildRestorePlan, chunk, idsToDelete, stripUndefined } from './restore-plan';

const backup = (over: Partial<BackupData> = {}): BackupData =>
	({
		type: 'backup',
		version: '3.0.0',
		exportedAt: '2026-12-19T00:00:00Z',
		journals: [
			{
				id: 'j1',
				date: '2026-03-01',
				lines: [
					{ id: 'l1', type: 'debit', accountCode: '5005', amount: 100, memo: undefined },
					{ id: 'l2', type: 'credit', accountCode: '1001', amount: 100 }
				],
				vendor: '',
				description: 'テスト',
				evidenceStatus: 'none',
				attachments: [],
				starred: true,
				createdAt: '2026-03-01T00:00:00Z',
				updatedAt: '2026-03-01T00:00:00Z'
			}
		],
		accounts: [
			{
				code: '5005',
				name: '旅費交通費',
				type: 'expense',
				isSystem: true,
				createdAt: '2026-01-01T00:00:00Z',
				businessRatioEnabled: undefined,
				isFavorite: true,
				evidenceOptional: true
			}
		],
		vendors: [{ id: 'v1', name: 'JR', address: undefined, createdAt: '2026-01-01T00:00:00Z' }],
		fixedAssets: [],
		invoices: [],
		allSettings: {},
		...over
	}) as BackupData;

function hasUndefined(v: unknown): boolean {
	if (v === undefined) return true;
	if (Array.isArray(v)) return v.some(hasUndefined);
	if (v && typeof v === 'object') return Object.values(v).some(hasUndefined);
	return false;
}

describe('chunk', () => {
	it('指定件数ごとに分割する', () => {
		expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
		expect(chunk([], 2)).toEqual([]);
	});
});

describe('stripUndefined', () => {
	it('ネストした undefined を取り除く', () => {
		expect(stripUndefined({ a: 1, b: undefined, c: [{ d: undefined, e: 2 }] })).toEqual({
			a: 1,
			c: [{ e: 2 }]
		});
	});
});

describe('buildRestorePlan', () => {
	it('undefined を含まないドキュメントを組み立てる（Firestoreに書き込める）', () => {
		const plan = buildRestorePlan(backup());
		for (const docs of Object.values(plan)) {
			for (const d of docs) expect(hasUndefined(d.data)).toBe(false);
		}
	});

	it('お気に入り・証憑不要・★マークを保持する', () => {
		const plan = buildRestorePlan(backup());
		expect(plan.accounts[0].data).toMatchObject({ isFavorite: true, evidenceOptional: true });
		expect(plan.journals[0].data).toMatchObject({ starred: true });
	});

	it('IDが無いデータがあれば例外（書き込み前に中断できる）', () => {
		const b = backup();
		(b.vendors[0] as { id: unknown }).id = undefined;
		expect(() => buildRestorePlan(b)).toThrow(/ID/);
	});

	it('fixedAssets / invoices が無い古いバックアップでも動く', () => {
		const b = backup();
		delete (b as Partial<BackupData>).fixedAssets;
		delete (b as Partial<BackupData>).invoices;
		const plan = buildRestorePlan(b);
		expect(plan.fixed_assets).toEqual([]);
		expect(plan.invoices).toEqual([]);
	});
});

describe('idsToDelete', () => {
	it('バックアップに無い既存IDだけを返す', () => {
		expect(idsToDelete(['a', 'b', 'c'], [{ id: 'b', data: {} }])).toEqual(['a', 'c']);
	});
});
