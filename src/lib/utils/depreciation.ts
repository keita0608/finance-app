/**
 * 減価償却計算ユーティリティ
 *
 * 固定資産台帳のデータから減価償却費を計算し、
 * 青色申告決算書3ページ目（減価償却費の計算）のデータを生成する。
 *
 * 対応する償却方法:
 * - 定額法（straight_line）: 取得価額 × 償却率（一定額を毎年償却）
 * - 定率法（declining_balance）: 未償却残高 × 償却率（初期に多く償却）
 *
 * 備忘価額（1円）まで償却し、残存簿価は必ず1円以上となる。
 * 定率法では償却保証額を下回った時点で改定償却率に切り替わる。
 *
 * 私用で取得した資産を事業用に転用した場合（businessStartDate あり）は、
 * 所得税法施行令第85条により、私用だった期間の償却額を差し引いた
 * 未償却残高から、事業で使い始めた月以降の償却を行う。
 *
 * @see 国税庁「減価償却のあらまし」
 */

import type {
	FixedAsset,
	DepreciationAssetRow,
	DepreciationMethod,
	Page3Depreciation
} from '$lib/types/blue-return-types';

// ============================================================
// 定数定義
// ============================================================

/**
 * 定額法の償却率テーブル（耐用年数 → 償却率）
 * 平成19年4月1日以後取得の資産用
 */
export const STRAIGHT_LINE_RATES: Record<number, number> = {
	2: 0.5,
	3: 0.334,
	4: 0.25,
	5: 0.2,
	6: 0.167,
	7: 0.143,
	8: 0.125,
	9: 0.112,
	10: 0.1,
	11: 0.091,
	12: 0.084,
	13: 0.077,
	14: 0.072,
	15: 0.067,
	20: 0.05
};

/**
 * 定率法の償却率テーブル（耐用年数 → 償却率）
 * 平成24年4月1日以後取得の資産用（200%定率法）
 */
export const DECLINING_BALANCE_RATES: Record<number, number> = {
	2: 1.0,
	3: 0.667,
	4: 0.5,
	5: 0.4,
	6: 0.333,
	7: 0.286,
	8: 0.25,
	9: 0.222,
	10: 0.2,
	11: 0.182,
	12: 0.167,
	13: 0.154,
	14: 0.143,
	15: 0.133,
	20: 0.1
};

/**
 * 旧定額法の償却率テーブル（耐用年数 → 償却率）
 * 平成19年3月31日以前取得の資産用。私用期間の償却額の計算にも使う。
 * 出典: 国税庁「減価償却資産の償却率表」
 */
export const OLD_STRAIGHT_LINE_RATES: Record<number, number> = {
	2: 0.5,
	3: 0.333,
	4: 0.25,
	5: 0.2,
	6: 0.166,
	7: 0.142,
	8: 0.125,
	9: 0.111,
	10: 0.1,
	11: 0.09,
	12: 0.083,
	13: 0.076,
	14: 0.071,
	15: 0.066,
	16: 0.062,
	17: 0.058,
	18: 0.055,
	19: 0.052,
	20: 0.05,
	21: 0.048,
	22: 0.046,
	23: 0.044,
	24: 0.042,
	25: 0.04,
	26: 0.039,
	27: 0.037,
	28: 0.036,
	29: 0.035,
	30: 0.034,
	31: 0.033,
	32: 0.032,
	33: 0.031,
	34: 0.03,
	35: 0.029,
	36: 0.028,
	37: 0.027,
	38: 0.027,
	39: 0.026,
	40: 0.025,
	41: 0.025,
	42: 0.024,
	43: 0.024,
	44: 0.023,
	45: 0.023,
	46: 0.022,
	47: 0.022,
	48: 0.021,
	49: 0.021,
	50: 0.02
};

/**
 * 保証率テーブル（定率法用）
 */
export const GUARANTEE_RATES: Record<number, number> = {
	2: 0.0,
	3: 0.11089,
	4: 0.12499,
	5: 0.108,
	6: 0.09911,
	7: 0.0868,
	8: 0.07909,
	9: 0.07126,
	10: 0.06552,
	11: 0.05992,
	12: 0.05566,
	13: 0.0518,
	14: 0.04854,
	15: 0.04565,
	20: 0.03486
};

/**
 * 改定償却率テーブル（定率法用）
 */
export const REVISED_RATES: Record<number, number> = {
	2: 1.0,
	3: 1.0,
	4: 0.5,
	5: 0.5,
	6: 0.334,
	7: 0.334,
	8: 0.334,
	9: 0.25,
	10: 0.25,
	11: 0.2,
	12: 0.2,
	13: 0.167,
	14: 0.167,
	15: 0.143,
	20: 0.112
};

// ============================================================
// 償却率取得関数
// ============================================================

/**
 * 償却方法と耐用年数から償却率を取得する。
 *
 * @param method - 償却方法（'straight_line' / 'declining_balance'）
 * @param usefulLife - 耐用年数（年）
 * @returns 償却率（例: 0.2 = 20%）、テーブルにない場合は 1/耐用年数 で概算
 */
export function getDepreciationRate(method: DepreciationMethod, usefulLife: number): number {
	const rates = method === 'straight-line' ? STRAIGHT_LINE_RATES : DECLINING_BALANCE_RATES;

	// テーブルにある場合はそれを使用
	if (rates[usefulLife]) {
		return rates[usefulLife];
	}

	// テーブルにない場合は計算（定額法: 1/耐用年数）
	if (method === 'straight-line') {
		return Math.round((1 / usefulLife) * 1000) / 1000;
	}

	// 定率法は200%定率法（2/耐用年数）
	return Math.round((2 / usefulLife) * 1000) / 1000;
}

// ============================================================
// 私用から事業用への転用（所得税法施行令 第85条）
// ============================================================

/** YYYY-MM-DD を年・月・日の数値に分解する（タイムゾーンの影響を受けない） */
function parseYmd(date: string): { y: number; m: number; d: number } {
	const [y, m, d] = date.split('-').map(Number);
	return { y, m, d };
}

/**
 * 私用から事業用に転用した資産か
 * （事業で使い始めた日が取得日より後に設定されている）
 */
export function isConvertedAsset(
	asset: Pick<FixedAsset, 'acquisitionDate' | 'businessStartDate'>
): boolean {
	return !!asset.businessStartDate && asset.businessStartDate > asset.acquisitionDate;
}

/**
 * 償却を始める日。転用した資産は事業で使い始めた日、それ以外は取得日。
 */
export function getDepreciationStartDate(
	asset: Pick<FixedAsset, 'acquisitionDate' | 'businessStartDate'>
): string {
	return isConvertedAsset(asset) ? asset.businessStartDate! : asset.acquisitionDate;
}

/**
 * 私用だった期間の年数を求める。
 * 取得日から事業で使い始めた日の前日までの期間について、
 * 1年未満の端数が6か月以上なら1年、6か月未満なら切り捨てる。
 */
export function calculateNonBusinessYears(
	acquisitionDate: string,
	businessStartDate: string
): number {
	const a = parseYmd(acquisitionDate);
	const b = parseYmd(businessStartDate);
	let months = (b.y - a.y) * 12 + (b.m - a.m);
	if (b.d < a.d) months -= 1;
	if (months <= 0) return 0;
	const years = Math.floor(months / 12);
	return months % 12 >= 6 ? years + 1 : years;
}

/**
 * 私用期間の償却に使う耐用年数（法定耐用年数 × 1.5、1年未満の端数は切り捨て）
 */
export function getNonBusinessUsefulLife(usefulLife: number): number {
	return Math.floor(usefulLife * 1.5);
}

/**
 * 私用だった期間の償却額（減価の額）を求める。
 * 取得価額 × 0.9 × 旧定額法の償却率（耐用年数×1.5年）× 私用だった年数。
 * 取得価額の90%を上限とし、円未満は切り捨てる。
 *
 * @returns 償却額。転用した資産でなければ 0
 * @throws 耐用年数×1.5年の旧定額法償却率が表にない場合
 */
export function calculateNonBusinessDepreciation(asset: FixedAsset): number {
	if (!isConvertedAsset(asset)) return 0;
	const years = calculateNonBusinessYears(asset.acquisitionDate, asset.businessStartDate!);
	if (years === 0) return 0;
	const life = getNonBusinessUsefulLife(asset.usefulLife);
	const rate = OLD_STRAIGHT_LINE_RATES[life];
	if (rate === undefined) {
		throw new Error(`耐用年数${life}年の旧定額法償却率がありません`);
	}
	const amount = Math.floor(asset.acquisitionCost * 0.9 * rate * years);
	return Math.min(amount, Math.floor(asset.acquisitionCost * 0.9));
}

/**
 * 事業で使い始めた時点の未償却残高（償却を始めるときの帳簿価額）。
 * 転用していない資産は取得価額そのもの。
 */
export function getOpeningBookValue(asset: FixedAsset): number {
	return asset.acquisitionCost - calculateNonBusinessDepreciation(asset);
}

// ============================================================
// 減価償却計算関数
// ============================================================

/**
 * 経過月数を計算
 */
export function calculateElapsedMonths(acquisitionDate: string, fiscalYearEnd: string): number {
	const start = new Date(acquisitionDate);
	const end = new Date(fiscalYearEnd);

	// 取得日から年度末までの月数
	const months =
		(end.getFullYear() - start.getFullYear()) * 12 + (end.getMonth() - start.getMonth()) + 1;

	return Math.max(0, months);
}

/**
 * 当年度の償却月数を計算
 */
export function calculateDepreciationMonths(
	acquisitionDate: string,
	fiscalYear: number,
	status: 'active' | 'sold' | 'disposed',
	disposalDate?: string
): number {
	const acqDate = new Date(acquisitionDate);

	// 取得年より前の年度の場合は12ヶ月
	if (acqDate.getFullYear() < fiscalYear) {
		// 売却・除却された場合
		if ((status === 'sold' || status === 'disposed') && disposalDate) {
			const dispDate = new Date(disposalDate);
			if (dispDate.getFullYear() === fiscalYear) {
				return dispDate.getMonth() + 1; // 1月から処分月まで
			}
			if (dispDate.getFullYear() < fiscalYear) {
				return 0; // 前年以前に処分済み
			}
		}
		return 12;
	}

	// 取得年と同じ年度の場合
	if (acqDate.getFullYear() === fiscalYear) {
		const startMonth = acqDate.getMonth() + 1; // 1-12
		let endMonth = 12;

		// 売却・除却された場合
		if ((status === 'sold' || status === 'disposed') && disposalDate) {
			const dispDate = new Date(disposalDate);
			if (dispDate.getFullYear() === fiscalYear) {
				endMonth = dispDate.getMonth() + 1;
			}
		}

		return endMonth - startMonth + 1;
	}

	// 取得年より後の年度の場合（通常はない）
	return 0;
}

/**
 * 指定年度末時点での累計償却額を計算する。
 *
 * 取得年度（転用した資産は事業で使い始めた年度）から指定年度まで
 * 各年の償却額を積み上げて算出する。転用した資産は私用期間の償却額も含む。
 * 売却・除却済みの場合は処分年度以降の償却は行わない。
 *
 * @param asset - 固定資産データ
 * @param fiscalYear - 計算対象の年度
 * @returns 累計償却額
 */
export function calculateAccumulatedDepreciation(asset: FixedAsset, fiscalYear: number): number {
	const startDate = getDepreciationStartDate(asset);
	const startYear = parseYmd(startDate).y;

	if (startYear > fiscalYear) {
		return 0;
	}

	// 転用した資産は、私用期間の償却額を差し引いた残高から始める
	let accumulated = calculateNonBusinessDepreciation(asset);
	let bookValue = asset.acquisitionCost - accumulated;

	// 償却開始年から対象年度まで年度ごとに計算
	for (let year = startYear; year <= fiscalYear; year++) {
		const months = calculateDepreciationMonths(
			startDate,
			year,
			year === fiscalYear ? asset.status : 'active',
			asset.disposalDate
		);

		if (months === 0) continue;

		const yearlyDepreciation = calculateYearlyDepreciation(
			asset.acquisitionCost,
			bookValue,
			asset.depreciationMethod,
			asset.depreciationRate,
			months,
			asset.usefulLife
		);

		accumulated += yearlyDepreciation;
		bookValue -= yearlyDepreciation;

		// 備忘価額（1円）を下回らないようにする
		if (bookValue <= 1) {
			accumulated = asset.acquisitionCost - 1;
			break;
		}
	}

	return Math.round(accumulated);
}

/**
 * 年間の減価償却額を計算する。
 *
 * 定額法: 取得価額 × 償却率 × (月数/12)
 * 定率法: 未償却残高 × 償却率 × (月数/12)
 *         ※ 保証額を下回ったら改定償却率に切替
 * いずれの場合も備忘価額（1円）を下回らないよう調整。
 *
 * @param acquisitionCost - 取得価額
 * @param bookValue - 期首簿価（未償却残高）
 * @param method - 償却方法
 * @param rate - 償却率
 * @param months - 当年の償却月数（1〜12）
 * @param usefulLife - 耐用年数（保証率・改定償却率の参照に使用）
 * @returns 年間償却額（円、端数切り捨て）
 */
export function calculateYearlyDepreciation(
	acquisitionCost: number,
	bookValue: number,
	method: DepreciationMethod,
	rate: number,
	months: number,
	usefulLife: number
): number {
	// 備忘価額（1円）を残す
	const limit = Math.max(0, Math.round(bookValue) - 1);

	if (method === 'straight-line') {
		// 定額法: 取得価額 × 償却率 × 月数/12
		const yearlyAmount = acquisitionCost * rate;
		return Math.min(Math.round((yearlyAmount * months) / 12), limit);
	} else {
		// 定率法: 期首帳簿価額 × 償却率 × 月数/12
		// （保証額を下回る場合は改定償却率を使用）
		const guaranteeRate = GUARANTEE_RATES[usefulLife] || 0;
		const guaranteeAmount = acquisitionCost * guaranteeRate;
		const revisedRate = REVISED_RATES[usefulLife] || rate;

		let depreciation: number;
		if (bookValue * rate >= guaranteeAmount) {
			depreciation = bookValue * rate;
		} else {
			// 改定償却率を使用
			depreciation = bookValue * revisedRate;
		}

		return Math.min(Math.round((depreciation * months) / 12), limit);
	}
}

// ============================================================
// 減価償却データ生成
// ============================================================

/**
 * 固定資産データから青色申告決算書用の減価償却資産行を生成する。
 *
 * 取得価額・累計償却額・当年償却額・期末簿価を算出し、
 * 3ページ目のテーブル1行分のデータとして返す。
 *
 * @param asset - 固定資産データ
 * @param fiscalYear - 対象年度
 * @returns 減価償却資産行データ
 */
export function generateDepreciationRow(
	asset: FixedAsset,
	fiscalYear: number
): DepreciationAssetRow {
	const months = calculateDepreciationMonths(
		getDepreciationStartDate(asset),
		fiscalYear,
		asset.status,
		asset.disposalDate
	);

	// 期首の累計償却額（前年度末まで。転用した資産は私用期間の償却額を含む）
	const converted = isConvertedAsset(asset);
	const startYear = parseYmd(getDepreciationStartDate(asset)).y;
	// 事業で使い始めた年は、私用期間の償却額だけを差し引いた残高から始める
	const prevAccumulated =
		converted && startYear === fiscalYear
			? calculateNonBusinessDepreciation(asset)
			: calculateAccumulatedDepreciation(asset, fiscalYear - 1);
	const bookValueStart = asset.acquisitionCost - prevAccumulated;

	// 当年度の償却費
	const currentYearDepreciation = calculateYearlyDepreciation(
		asset.acquisitionCost,
		bookValueStart,
		asset.depreciationMethod,
		asset.depreciationRate,
		months,
		asset.usefulLife
	);

	// 必要経費算入額（事業専用割合を適用）
	const businessDepreciation = Math.round(currentYearDepreciation * (asset.businessRatio / 100));

	// 期末の累計償却額
	const accumulatedDepreciation = prevAccumulated + currentYearDepreciation;

	// 期末帳簿価額
	const bookValue = Math.max(1, asset.acquisitionCost - accumulatedDepreciation);

	return {
		assetName: asset.name,
		acquisitionDate: asset.acquisitionDate.substring(0, 7), // YYYY-MM
		acquisitionCost: asset.acquisitionCost,
		depreciationMethod: asset.depreciationMethod,
		usefulLife: asset.usefulLife,
		depreciationRate: asset.depreciationRate,
		depreciationMonths: months,
		// 定額法は取得価額、定率法は期首の未償却残高
		depreciationBase:
			asset.depreciationMethod === 'straight-line' ? asset.acquisitionCost : bookValueStart,
		currentYearDepreciation,
		businessRatio: asset.businessRatio,
		businessDepreciation,
		accumulatedDepreciation,
		bookValue,
		...(converted
			? {
					businessStartDate: asset.businessStartDate,
					conversionBookValue: getOpeningBookValue(asset)
				}
			: {})
	};
}

/**
 * 青色申告決算書3ページ目（減価償却費の計算）の全データを生成する。
 *
 * 全固定資産について減価償却資産行を生成し、
 * 当年度の減価償却費合計を算出する。
 *
 * @param assets - 固定資産台帳の全データ
 * @param fiscalYear - 対象年度
 * @returns 3ページ目データ（資産行一覧・減価償却費合計）
 */
export function generatePage3Depreciation(
	assets: FixedAsset[],
	fiscalYear: number
): Page3Depreciation {
	// アクティブな資産、または当年度に処分した資産を処理
	const activeAssets = assets.filter(
		(a) =>
			// 私用から転用した資産は、事業で使い始める前の年度には載せない
			!(isConvertedAsset(a) && parseYmd(a.businessStartDate!).y > fiscalYear) &&
			(a.status === 'active' ||
				(a.disposalDate && new Date(a.disposalDate).getFullYear() === fiscalYear))
	);

	const rows = activeAssets.map((asset) => generateDepreciationRow(asset, fiscalYear));

	const totalDepreciation = rows.reduce((sum, r) => sum + r.currentYearDepreciation, 0);
	const totalBusinessDepreciation = rows.reduce((sum, r) => sum + r.businessDepreciation, 0);

	return {
		assets: rows,
		totalDepreciation,
		totalBusinessDepreciation,
		interestDetails: [],
		interestTotal: 0
	};
}

// ============================================================
// CSV出力
// ============================================================

/**
 * 減価償却費の計算をCSV形式に変換
 */
export function depreciationToCsv(data: Page3Depreciation, fiscalYear: number): string {
	const lines: string[] = [];

	lines.push(`減価償却費の計算,${fiscalYear}年分`);
	lines.push('');
	lines.push(
		[
			'資産の名称',
			'取得年月',
			'取得価額',
			'償却方法',
			'耐用年数',
			'償却率',
			'本年中の償却期間',
			'償却の基礎となる金額',
			'本年分の償却費',
			'事業専用割合',
			'本年分の必要経費算入額',
			'期末償却累計額',
			'期末未償却残高'
		].join(',')
	);

	for (const row of data.assets) {
		lines.push(
			[
				row.assetName,
				row.acquisitionDate,
				row.acquisitionCost,
				row.depreciationMethod === 'straight-line' ? '定額' : '定率',
				row.usefulLife,
				row.depreciationRate,
				`${row.depreciationMonths}ヶ月`,
				row.depreciationBase,
				row.currentYearDepreciation,
				`${row.businessRatio}%`,
				row.businessDepreciation,
				row.accumulatedDepreciation,
				row.bookValue
			].join(',')
		);
	}

	lines.push('');
	lines.push(
		`本年分の償却費合計,,,,,,,,${data.totalDepreciation},,${data.totalBusinessDepreciation},,`
	);

	return lines.join('\n');
}

// ============================================================
// 固定資産の検証
// ============================================================

/**
 * 固定資産データのバリデーション
 */
export function validateFixedAsset(asset: Partial<FixedAsset>): string[] {
	const errors: string[] = [];

	if (!asset.name || asset.name.trim() === '') {
		errors.push('資産名は必須です');
	}

	if (!asset.acquisitionDate) {
		errors.push('取得日は必須です');
	} else if (!/^\d{4}-\d{2}-\d{2}$/.test(asset.acquisitionDate)) {
		errors.push('取得日の形式が不正です（YYYY-MM-DD）');
	}

	if (!asset.acquisitionCost || asset.acquisitionCost <= 0) {
		errors.push('取得価額は0より大きい値を入力してください');
	}

	if (!asset.usefulLife || asset.usefulLife <= 0) {
		errors.push('耐用年数は1以上を入力してください');
	}

	if (asset.businessRatio === undefined || asset.businessRatio < 0 || asset.businessRatio > 100) {
		errors.push('事業専用割合は0〜100の範囲で入力してください');
	}

	if (asset.businessStartDate) {
		if (!/^\d{4}-\d{2}-\d{2}$/.test(asset.businessStartDate)) {
			errors.push('事業で使い始めた日の形式が不正です（YYYY-MM-DD）');
		} else if (asset.acquisitionDate && asset.businessStartDate <= asset.acquisitionDate) {
			errors.push('事業で使い始めた日は取得日より後の日付にしてください');
		} else if (
			asset.usefulLife &&
			OLD_STRAIGHT_LINE_RATES[getNonBusinessUsefulLife(asset.usefulLife)] === undefined
		) {
			errors.push('私用から転用した資産は、耐用年数33年までに対応しています');
		}
	}

	return errors;
}

/**
 * 少額減価償却資産の特例が適用可能か判定
 * （青色申告者のみ。令和8年4月1日以後の取得は40万円未満、それより前は30万円未満）
 *
 * @param acquisitionDate - 取得日（YYYY-MM-DD）。省略時は最新の基準（40万円未満）
 */
export function isSmallScaleAsset(acquisitionCost: number, acquisitionDate?: string): boolean {
	const limit = !acquisitionDate || acquisitionDate >= '2026-04-01' ? 400000 : 300000;
	return acquisitionCost < limit;
}

/**
 * 一括償却資産か判定
 * （10万円以上20万円未満の資産、3年均等償却）
 */
export function isBulkDepreciationAsset(acquisitionCost: number): boolean {
	return acquisitionCost >= 100000 && acquisitionCost < 200000;
}

/**
 * 減価償却資産か判定（10万円以上）
 */
export function isDepreciableAsset(acquisitionCost: number): boolean {
	return acquisitionCost >= 100000;
}
