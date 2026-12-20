/**
 * 固定資産台帳のリポジトリのテスト
 */
import { describe, it, expect } from 'vitest';
import {
	addFixedAsset,
	getActiveFixedAssets,
	getAllFixedAssets,
	getFixedAssetById,
	markFixedAssetAsSold,
	updateFixedAsset
} from './fixed-asset-repository';
import type { FixedAsset } from '$lib/types/blue-return-types';

const asset = (
	over: Partial<FixedAsset> = {}
): Omit<FixedAsset, 'id' | 'createdAt' | 'updatedAt'> => ({
	name: 'ノートPC',
	category: 'equipment',
	acquisitionDate: '2026-04-10',
	acquisitionCost: 250000,
	usefulLife: 4,
	depreciationMethod: 'straight-line',
	depreciationRate: 0.25,
	businessRatio: 100,
	status: 'active',
	...over
});

describe('固定資産台帳', () => {
	it('追加・取得ができ、取得日の新しい順に並ぶ', async () => {
		await addFixedAsset(asset({ name: '古い', acquisitionDate: '2025-01-01' }));
		await addFixedAsset(asset({ name: '新しい', acquisitionDate: '2026-06-01' }));
		const all = await getAllFixedAssets();
		expect(all.map((a) => a.name)).toEqual(['新しい', '古い']);
	});

	it('売却した資産は使用中の一覧に出ない', async () => {
		const id = await addFixedAsset(asset());
		await markFixedAssetAsSold(id, '2026-12-01');
		expect(await getActiveFixedAssets()).toEqual([]);
		expect((await getFixedAssetById(id))?.disposalDate).toBe('2026-12-01');
	});

	it('「私用から転用」をやめると、事業で使い始めた日が消える', async () => {
		const id = await addFixedAsset(asset({ businessStartDate: '2026-04-10' }));
		expect((await getFixedAssetById(id))?.businessStartDate).toBe('2026-04-10');

		await updateFixedAsset(id, { businessStartDate: undefined });

		const updated = await getFixedAssetById(id);
		expect(updated).not.toHaveProperty('businessStartDate');
		expect(updated?.name).toBe('ノートPC');
	});
});
