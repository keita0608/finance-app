import { describe, it, expect } from 'vitest';
import {
	getDepreciationRate,
	calculateDepreciationMonths,
	calculateYearlyDepreciation,
	generateDepreciationRow,
	generatePage3Depreciation,
	depreciationToCsv,
	validateFixedAsset,
	isSmallScaleAsset,
	isBulkDepreciationAsset,
	isDepreciableAsset,
	STRAIGHT_LINE_RATES,
	DECLINING_BALANCE_RATES,
	OLD_STRAIGHT_LINE_RATES,
	isConvertedAsset,
	calculateNonBusinessYears,
	calculateNonBusinessDepreciation,
	getOpeningBookValue,
	calculateAccumulatedDepreciation
} from './depreciation';
import type { FixedAsset } from '$lib/types/blue-return-types';

const mockAssets: FixedAsset[] = [
	{
		id: '1',
		name: 'MacBook Pro',
		category: 'equipment',
		acquisitionDate: '2024-04-01',
		acquisitionCost: 200000,
		usefulLife: 4,
		depreciationMethod: 'straight-line',
		depreciationRate: 0.25,
		businessRatio: 100,
		status: 'active',
		memo: '',
		createdAt: '',
		updatedAt: ''
	},
	{
		id: '2',
		name: '業務用車両',
		category: 'vehicle',
		acquisitionDate: '2023-01-15',
		acquisitionCost: 2000000,
		usefulLife: 6,
		depreciationMethod: 'declining-balance',
		depreciationRate: 0.333,
		businessRatio: 80,
		status: 'active',
		memo: '',
		createdAt: '',
		updatedAt: ''
	},
	{
		id: '3',
		name: '会計ソフト',
		category: 'other', // ソフトウェアはotherカテゴリ
		acquisitionDate: '2025-07-01',
		acquisitionCost: 50000,
		usefulLife: 5,
		depreciationMethod: 'straight-line',
		depreciationRate: 0.2,
		businessRatio: 100,
		status: 'active',
		memo: '',
		createdAt: '',
		updatedAt: ''
	}
];

describe('depreciation', () => {
	describe('getDepreciationRate', () => {
		it('定額法の償却率を正しく返す', () => {
			expect(getDepreciationRate('straight-line', 4)).toBe(0.25);
			expect(getDepreciationRate('straight-line', 5)).toBe(0.2);
			expect(getDepreciationRate('straight-line', 6)).toBe(0.167);
		});

		it('定率法の償却率を正しく返す', () => {
			expect(getDepreciationRate('declining-balance', 4)).toBe(0.5);
			expect(getDepreciationRate('declining-balance', 5)).toBe(0.4);
			expect(getDepreciationRate('declining-balance', 6)).toBe(0.333);
		});

		it('未定義の耐用年数の場合は計算値を返す', () => {
			// 定額法: 1/耐用年数
			const rate = getDepreciationRate('straight-line', 100);
			expect(rate).toBe(0.01); // 1/100 = 0.01
		});

		it('テーブルにある値をそのまま返す', () => {
			expect(STRAIGHT_LINE_RATES[4]).toBe(0.25);
			expect(DECLINING_BALANCE_RATES[4]).toBe(0.5);
		});
	});

	describe('calculateDepreciationMonths', () => {
		it('取得年より前の年度は12ヶ月を返す', () => {
			const months = calculateDepreciationMonths('2023-04-01', 2024, 'active');
			expect(months).toBe(12);
		});

		it('取得年と同じ年度は取得月からの月数を返す', () => {
			// 4月取得 → 4〜12月の9ヶ月
			const months = calculateDepreciationMonths('2024-04-01', 2024, 'active');
			expect(months).toBe(9);
		});

		it('取得年より後の年度は0を返す', () => {
			const months = calculateDepreciationMonths('2025-07-01', 2024, 'active');
			expect(months).toBe(0);
		});

		it('1月取得は12ヶ月を返す', () => {
			const months = calculateDepreciationMonths('2024-01-01', 2024, 'active');
			expect(months).toBe(12);
		});
	});

	describe('calculateYearlyDepreciation', () => {
		it('定額法の年間償却費を正しく計算する', () => {
			// 取得価額200,000 × 償却率0.25 × 12/12 = 50,000
			const result = calculateYearlyDepreciation(200000, 200000, 'straight-line', 0.25, 12, 4);
			expect(result).toBe(50000);
		});

		it('定額法の月割償却費を正しく計算する', () => {
			// 取得価額200,000 × 償却率0.25 × 9/12 = 37,500
			const result = calculateYearlyDepreciation(200000, 200000, 'straight-line', 0.25, 9, 4);
			expect(result).toBe(37500);
		});

		it('定率法の年間償却費を正しく計算する', () => {
			// 期首帳簿価額2,000,000 × 償却率0.333 × 12/12 = 666,000
			const result = calculateYearlyDepreciation(
				2000000,
				2000000,
				'declining-balance',
				0.333,
				12,
				6
			);
			expect(result).toBe(666000);
		});
	});

	describe('generateDepreciationRow', () => {
		it('減価償却明細行を正しく生成する', () => {
			const asset = mockAssets[0]; // MacBook Pro
			const row = generateDepreciationRow(asset, 2024);

			expect(row.assetName).toBe('MacBook Pro');
			expect(row.acquisitionDate).toBe('2024-04');
			expect(row.acquisitionCost).toBe(200000);
			expect(row.usefulLife).toBe(4);
			expect(row.depreciationMethod).toBe('straight-line');
		});

		it('定率法の資産を正しく処理する', () => {
			const asset = mockAssets[1]; // 業務用車両
			const row = generateDepreciationRow(asset, 2023);

			expect(row.depreciationMethod).toBe('declining-balance');
		});

		it('事業専用割合を正しく反映する', () => {
			const asset = mockAssets[1]; // 80%
			const row = generateDepreciationRow(asset, 2023);

			expect(row.businessRatio).toBe(80);
			// 必要経費算入額 = 償却費 × 80%
			expect(row.businessDepreciation).toBe(Math.floor(row.currentYearDepreciation * 0.8));
		});
	});

	describe('generatePage3Depreciation', () => {
		it('3ページ目のデータを正しく生成する', () => {
			// 2024年時点でアクティブな資産: mockAssets[0]と[1]
			const result = generatePage3Depreciation([mockAssets[0], mockAssets[1]], 2024);

			expect(result.assets.length).toBe(2);
		});

		it('合計額を正しく計算する', () => {
			const result = generatePage3Depreciation([mockAssets[0]], 2024);

			// 200,000 × 0.25 × 9/12 = 37,500
			expect(result.totalDepreciation).toBe(37500);
			expect(result.totalBusinessDepreciation).toBe(37500); // 100%
		});

		it('空配列の場合は0を返す', () => {
			const result = generatePage3Depreciation([], 2024);

			expect(result.assets).toHaveLength(0);
			expect(result.totalDepreciation).toBe(0);
			expect(result.totalBusinessDepreciation).toBe(0);
		});

		it('取得前の資産は償却費0で含まれる', () => {
			const result = generatePage3Depreciation([mockAssets[2]], 2024); // 2025年7月取得

			// アクティブな資産は含まれるが、償却費は0
			expect(result.assets).toHaveLength(1);
			expect(result.assets[0].currentYearDepreciation).toBe(0);
			expect(result.totalDepreciation).toBe(0);
		});
	});

	describe('depreciationToCsv', () => {
		it('CSV形式に変換する', () => {
			const page3 = generatePage3Depreciation([mockAssets[0]], 2024);
			const csv = depreciationToCsv(page3, 2024);

			expect(csv).toContain('減価償却費の計算,2024年分');
			expect(csv).toContain('MacBook Pro');
			expect(csv).toContain('資産の名称');
		});

		it('ヘッダー行を含む', () => {
			const page3 = generatePage3Depreciation([mockAssets[0]], 2024);
			const csv = depreciationToCsv(page3, 2024);

			expect(csv).toContain('取得年月');
			expect(csv).toContain('取得価額');
			expect(csv).toContain('償却方法');
			expect(csv).toContain('耐用年数');
		});
	});

	describe('validateFixedAsset', () => {
		it('正常な資産はエラーを返さない', () => {
			const errors = validateFixedAsset(mockAssets[0]);
			expect(errors).toHaveLength(0);
		});

		it('資産名が空の場合はエラー', () => {
			const errors = validateFixedAsset({ ...mockAssets[0], name: '' });
			expect(errors).toContain('資産名は必須です');
		});

		it('取得価額が0以下の場合はエラー', () => {
			const errors = validateFixedAsset({ ...mockAssets[0], acquisitionCost: 0 });
			expect(errors.some((e) => e.includes('取得価額'))).toBe(true);
		});

		it('耐用年数が0以下の場合はエラー', () => {
			const errors = validateFixedAsset({ ...mockAssets[0], usefulLife: 0 });
			expect(errors.some((e) => e.includes('耐用年数'))).toBe(true);
		});

		it('事業専用割合が範囲外の場合はエラー', () => {
			const errors = validateFixedAsset({ ...mockAssets[0], businessRatio: 150 });
			expect(errors.some((e) => e.includes('事業専用割合'))).toBe(true);
		});
	});

	describe('少額資産判定', () => {
		it('isSmallScaleAsset: 令和8年3月までの取得は30万円未満かどうか', () => {
			expect(isSmallScaleAsset(299999, '2026-03-31')).toBe(true);
			expect(isSmallScaleAsset(300000, '2026-03-31')).toBe(false);
		});

		it('isSmallScaleAsset: 令和8年4月以後の取得は40万円未満かどうか', () => {
			expect(isSmallScaleAsset(399999, '2026-04-01')).toBe(true);
			expect(isSmallScaleAsset(400000, '2026-04-01')).toBe(false);
			expect(isSmallScaleAsset(300000)).toBe(true);
		});

		it('isBulkDepreciationAsset: 10万円以上20万円未満かどうか', () => {
			expect(isBulkDepreciationAsset(100000)).toBe(true);
			expect(isBulkDepreciationAsset(199999)).toBe(true);
			expect(isBulkDepreciationAsset(200000)).toBe(false);
			expect(isBulkDepreciationAsset(99999)).toBe(false);
		});

		it('isDepreciableAsset: 10万円以上かどうか', () => {
			expect(isDepreciableAsset(100000)).toBe(true);
			expect(isDepreciableAsset(99999)).toBe(false);
		});
	});
});

describe('私用から事業用に転用した資産', () => {
	// 私用で買った普通車（耐用年数6年）を、あとから事業でも使い始めた例
	const car: FixedAsset = {
		id: 'car',
		name: '乗用車',
		category: 'vehicle',
		acquisitionDate: '2023-10-01',
		businessStartDate: '2026-05-01',
		acquisitionCost: 3000000,
		usefulLife: 6,
		depreciationMethod: 'straight-line',
		depreciationRate: 0.167,
		businessRatio: 10,
		status: 'active',
		createdAt: '',
		updatedAt: ''
	};

	it('旧定額法の償却率表（国税庁）の値', () => {
		expect(OLD_STRAIGHT_LINE_RATES[9]).toBe(0.111);
		expect(OLD_STRAIGHT_LINE_RATES[33]).toBe(0.031);
		expect(OLD_STRAIGHT_LINE_RATES[19]).toBe(0.052);
		expect(OLD_STRAIGHT_LINE_RATES[50]).toBe(0.02);
	});

	it('事業で使い始めた日が取得日より後なら転用した資産', () => {
		expect(isConvertedAsset(car)).toBe(true);
		expect(isConvertedAsset({ ...car, businessStartDate: undefined })).toBe(false);
		expect(isConvertedAsset({ ...car, businessStartDate: car.acquisitionDate })).toBe(false);
	});

	it('私用期間の端数は6か月以上を1年、6か月未満を切り捨て', () => {
		// 2年7か月 → 3年
		expect(calculateNonBusinessYears('2023-10-01', '2026-05-01')).toBe(3);
		// 2年6か月（日の端数は切り捨て）→ 3年
		expect(calculateNonBusinessYears('2023-10-20', '2026-05-15')).toBe(3);
		// 2年5か月 → 2年
		expect(calculateNonBusinessYears('2023-10-20', '2026-04-15')).toBe(2);
		// 5か月 → 0年
		expect(calculateNonBusinessYears('2026-01-01', '2026-06-01')).toBe(0);
	});

	it('私用期間の償却額 = 取得価額 × 0.9 × 旧定額法の償却率（耐用年数×1.5年）× 年数', () => {
		// 6年 × 1.5 = 9年 → 0.111、3年分
		expect(calculateNonBusinessDepreciation(car)).toBe(899100);
		expect(getOpeningBookValue(car)).toBe(2100900);
	});

	it('私用期間の償却額は取得価額の90%が上限', () => {
		const old = { ...car, acquisitionDate: '2010-01-01' };
		expect(calculateNonBusinessDepreciation(old)).toBe(2700000);
		expect(getOpeningBookValue(old)).toBe(300000);
	});

	it('転用した年は、事業で使い始めた月から償却する', () => {
		const row = generateDepreciationRow(car, 2026);
		expect(row.depreciationMonths).toBe(8);
		// 取得価額 × 定額法の償却率 0.167 × 8/12
		expect(row.currentYearDepreciation).toBe(334000);
		expect(row.businessDepreciation).toBe(33400);
		expect(row.bookValue).toBe(2100900 - 334000);
		expect(row.conversionBookValue).toBe(2100900);
		expect(row.businessStartDate).toBe('2026-05-01');
	});

	it('翌年以降は12か月分を償却し、最後は1円を残す', () => {
		expect(generateDepreciationRow(car, 2027).currentYearDepreciation).toBe(501000);
		expect(generateDepreciationRow(car, 2027).bookValue).toBe(1265900);
		const last = generateDepreciationRow(car, 2030);
		expect(last.currentYearDepreciation).toBe(263899);
		expect(last.bookValue).toBe(1);
		expect(generateDepreciationRow(car, 2031).currentYearDepreciation).toBe(0);
		expect(calculateAccumulatedDepreciation(car, 2031)).toBe(2999999);
	});

	it('事業で使い始める前の年度の決算書には載せない', () => {
		expect(generatePage3Depreciation([car], 2025).assets).toHaveLength(0);
		expect(generatePage3Depreciation([car], 2026).assets).toHaveLength(1);
	});

	it('転用した資産の入力チェック', () => {
		expect(validateFixedAsset(car)).toEqual([]);
		expect(validateFixedAsset({ ...car, businessStartDate: '2023-09-01' })).toContain(
			'事業で使い始めた日は取得日より後の日付にしてください'
		);
		expect(validateFixedAsset({ ...car, usefulLife: 34 })).toContain(
			'私用から転用した資産は、耐用年数33年までに対応しています'
		);
	});
});

describe('通常の資産の最終年度', () => {
	it('定額法の最終年度は1円を残す', () => {
		const pc: FixedAsset = {
			id: 'pc',
			name: 'PC',
			category: 'equipment',
			acquisitionDate: '2022-01-01',
			acquisitionCost: 250000,
			usefulLife: 4,
			depreciationMethod: 'straight-line',
			depreciationRate: 0.25,
			businessRatio: 100,
			status: 'active',
			createdAt: '',
			updatedAt: ''
		};
		const last = generateDepreciationRow(pc, 2025);
		expect(last.currentYearDepreciation).toBe(62499);
		expect(last.bookValue).toBe(1);
	});
});
