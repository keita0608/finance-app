/**
 * 本業の給与（給与明細）の集計ユーティリティ
 *
 * 給与明細を「項目 × 月」の表として持ち、支給総額・控除総額・手取り、
 * 控除の分類（税金・社会保険・その他）別の合計、確定申告で使う給与収入を計算する。
 *
 * 列は 1〜12 月と、夏・冬の賞与（B1・B2）の 14 列。
 * 通勤費のような非課税の支給は、給与収入（源泉徴収票の支払金額）から除く。
 */

/** 控除の分類 */
export type DeductionCategory = 'tax' | 'social' | 'other';

export const DeductionCategoryLabels: Record<DeductionCategory, string> = {
	tax: '税金',
	social: '社会保険',
	other: 'その他の控除'
};

/** 支給の項目 */
export interface SalaryPayItem {
	name: string;
	/** 非課税（通勤費など）。給与収入に含めない */
	nonTaxable?: boolean;
}

/** 控除の項目 */
export interface SalaryDeductionItem {
	name: string;
	category: DeductionCategory;
}

/** 列（1〜12 月、B1 = 夏の賞与、B2 = 冬の賞与） */
export type SalaryColumn =
	| '1'
	| '2'
	| '3'
	| '4'
	| '5'
	| '6'
	| '7'
	| '8'
	| '9'
	| '10'
	| '11'
	| '12'
	| 'B1'
	| 'B2';

export const SALARY_COLUMNS: { key: SalaryColumn; label: string; short: string }[] = [
	...Array.from({ length: 12 }, (_, i) => ({
		key: String(i + 1) as SalaryColumn,
		label: `${i + 1}月`,
		short: String(i + 1)
	})),
	{ key: 'B1', label: '夏の賞与', short: '夏' },
	{ key: 'B2', label: '冬の賞与', short: '冬' }
];

/** 明細を入れずに、年の合計だけを入れる場合 */
export interface SalaryYearTotal {
	pay: number;
	nonTaxable: number;
	tax: number;
	social: number;
	other: number;
}

/** 1 年分の給与明細（Firestore: users/{uid}/salary/{year}） */
export interface SalaryYear {
	year: number;
	payItems: SalaryPayItem[];
	deductionItems: SalaryDeductionItem[];
	/** 列 → 項目名 → 金額 */
	months: Partial<Record<SalaryColumn, Record<string, number>>>;
	yearTotal?: SalaryYearTotal;
	updatedAt?: string;
}

/** 新しい年の既定の項目（給与明細によくある項目。画面で名前の変更・追加・削除ができる） */
export function createEmptySalaryYear(year: number): SalaryYear {
	return {
		year,
		payItems: [
			{ name: '基本給' },
			{ name: '時間外手当' },
			{ name: '各種手当' },
			{ name: '通勤費', nonTaxable: true },
			{ name: '賞与' }
		],
		deductionItems: [
			{ name: '健康保険', category: 'social' },
			{ name: '介護保険', category: 'social' },
			{ name: '厚生年金保険', category: 'social' },
			{ name: '雇用保険料', category: 'social' },
			{ name: '子ども・子育て支援金', category: 'social' },
			{ name: '所得税', category: 'tax' },
			{ name: '住民税', category: 'tax' },
			{ name: 'その他の控除', category: 'other' }
		],
		months: {}
	};
}

/** 1 列分の集計 */
export interface SalaryColumnSummary {
	key: SalaryColumn;
	label: string;
	short: string;
	/** 支給総額 */
	pay: number;
	/** うち非課税（通勤費など） */
	nonTaxable: number;
	/** 控除総額 */
	deduction: number;
	tax: number;
	social: number;
	other: number;
	/** 差引支給額（手取り） */
	takeHome: number;
	/** 給与収入（支給総額 − 非課税） */
	income: number;
	/** 支給が入っているか */
	filled: boolean;
}

export interface SalaryTotals {
	pay: number;
	nonTaxable: number;
	deduction: number;
	tax: number;
	social: number;
	other: number;
	takeHome: number;
	income: number;
}

export interface SalarySummary {
	columns: SalaryColumnSummary[];
	totals: SalaryTotals;
	/** 支給が入っている月の数（賞与の列を除く） */
	filledMonths: number;
	/** 支給が入っている賞与の回数 */
	filledBonuses: number;
	/** 項目ごとの年間合計 */
	payItemTotals: { name: string; amount: number }[];
	deductionItemTotals: { name: string; amount: number; category: DeductionCategory }[];
	/** 明細ではなく年の合計から計算したか */
	fromYearTotal: boolean;
}

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

/** 給与明細を集計する */
export function summarizeSalary(data: SalaryYear): SalarySummary {
	const columns = SALARY_COLUMNS.map(({ key, label, short }) => {
		const m = data.months[key] ?? {};
		const pay = sum(data.payItems.map((i) => m[i.name] ?? 0));
		const nonTaxable = sum(data.payItems.filter((i) => i.nonTaxable).map((i) => m[i.name] ?? 0));
		const byCat = (c: DeductionCategory) =>
			sum(data.deductionItems.filter((i) => i.category === c).map((i) => m[i.name] ?? 0));
		const tax = byCat('tax');
		const social = byCat('social');
		const other = byCat('other');
		const deduction = tax + social + other;
		return {
			key,
			label,
			short,
			pay,
			nonTaxable,
			deduction,
			tax,
			social,
			other,
			takeHome: pay - deduction,
			income: pay - nonTaxable,
			filled: pay > 0
		};
	});

	const total = (k: keyof SalaryTotals) => sum(columns.map((c) => c[k]));
	let totals: SalaryTotals = {
		pay: total('pay'),
		nonTaxable: total('nonTaxable'),
		deduction: total('deduction'),
		tax: total('tax'),
		social: total('social'),
		other: total('other'),
		takeHome: total('takeHome'),
		income: total('income')
	};

	const fromYearTotal = totals.pay === 0 && !!data.yearTotal && data.yearTotal.pay > 0;
	if (fromYearTotal && data.yearTotal) {
		const t = data.yearTotal;
		const deduction = t.tax + t.social + t.other;
		totals = {
			pay: t.pay,
			nonTaxable: t.nonTaxable,
			deduction,
			tax: t.tax,
			social: t.social,
			other: t.other,
			takeHome: t.pay - deduction,
			income: t.pay - t.nonTaxable
		};
	}

	const itemTotal = (name: string) =>
		sum(SALARY_COLUMNS.map(({ key }) => data.months[key]?.[name] ?? 0));

	return {
		columns,
		totals,
		filledMonths: columns.slice(0, 12).filter((c) => c.filled).length,
		filledBonuses: columns.slice(12).filter((c) => c.filled).length,
		payItemTotals: data.payItems.map((i) => ({ name: i.name, amount: itemTotal(i.name) })),
		deductionItemTotals: data.deductionItems.map((i) => ({
			name: i.name,
			category: i.category,
			amount: itemTotal(i.name)
		})),
		fromYearTotal
	};
}

/**
 * まだ給与が入っていない月（1 月〜 upToMonth 月）
 */
export function missingSalaryMonths(summary: SalarySummary, upToMonth: number): number[] {
	return summary.columns
		.slice(0, Math.max(0, Math.min(12, upToMonth)))
		.filter((c) => !c.filled)
		.map((c) => Number(c.key));
}

/**
 * 給与所得控除（令和7年分以降）
 *
 * 給与収入から差し引く額。給与所得 = 給与収入 − 給与所得控除。
 */
export function salaryIncomeDeduction(income: number): number {
	if (income <= 0) return 0;
	if (income <= 1_900_000) return Math.min(income, 650_000);
	if (income <= 3_600_000) return Math.floor(income * 0.3) + 80_000;
	if (income <= 6_600_000) return Math.floor(income * 0.2) + 440_000;
	if (income <= 8_500_000) return Math.floor(income * 0.1) + 1_100_000;
	return 1_950_000;
}

/** 項目名の変更を明細の数字ごと反映する */
export function renameSalaryItem(data: SalaryYear, from: string, to: string): SalaryYear {
	const months: SalaryYear['months'] = {};
	for (const [col, values] of Object.entries(data.months)) {
		const next: Record<string, number> = {};
		for (const [name, amount] of Object.entries(values ?? {}))
			next[name === from ? to : name] = amount;
		months[col as SalaryColumn] = next;
	}
	return {
		...data,
		payItems: data.payItems.map((i) => (i.name === from ? { ...i, name: to } : i)),
		deductionItems: data.deductionItems.map((i) => (i.name === from ? { ...i, name: to } : i)),
		months
	};
}

/** 項目を明細の数字ごと削除する */
export function removeSalaryItem(data: SalaryYear, name: string): SalaryYear {
	const months: SalaryYear['months'] = {};
	for (const [col, values] of Object.entries(data.months)) {
		const next = { ...(values ?? {}) };
		delete next[name];
		months[col as SalaryColumn] = next;
	}
	return {
		...data,
		payItems: data.payItems.filter((i) => i.name !== name),
		deductionItems: data.deductionItems.filter((i) => i.name !== name),
		months
	};
}
