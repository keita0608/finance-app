import { describe, it, expect } from 'vitest';
import {
	createEmptySalaryYear,
	summarizeSalary,
	missingSalaryMonths,
	salaryIncomeDeduction,
	renameSalaryItem,
	removeSalaryItem,
	type SalaryYear
} from './salary';

function sample(): SalaryYear {
	const s = createEmptySalaryYear(2026);
	s.months['1'] = {
		基本給: 300000,
		通勤費: 20000,
		健康保険: 15000,
		厚生年金保険: 27000,
		所得税: 8000,
		住民税: 12000,
		その他の控除: 1000
	};
	s.months['2'] = { 基本給: 300000, 時間外手当: 50000, 健康保険: 15000, 所得税: 9000 };
	s.months.B1 = { 賞与: 600000, 健康保険: 30000, 所得税: 40000 };
	return s;
}

describe('summarizeSalary', () => {
	it('列ごとに支給・控除・手取りを集計する', () => {
		const r = summarizeSalary(sample());
		const jan = r.columns[0];
		expect(jan.pay).toBe(320000);
		expect(jan.nonTaxable).toBe(20000);
		expect(jan.income).toBe(300000);
		expect(jan.tax).toBe(20000);
		expect(jan.social).toBe(42000);
		expect(jan.other).toBe(1000);
		expect(jan.takeHome).toBe(320000 - 63000);
	});

	it('年間の合計と入力済みの月数を出す', () => {
		const r = summarizeSalary(sample());
		expect(r.totals.pay).toBe(320000 + 350000 + 600000);
		expect(r.totals.income).toBe(r.totals.pay - 20000);
		expect(r.filledMonths).toBe(2);
		expect(r.filledBonuses).toBe(1);
		expect(r.payItemTotals.find((i) => i.name === '基本給')?.amount).toBe(600000);
		expect(r.fromYearTotal).toBe(false);
	});

	it('明細が無いときは年の合計を使う', () => {
		const s = createEmptySalaryYear(2024);
		s.yearTotal = { pay: 5000000, nonTaxable: 100000, tax: 300000, social: 700000, other: 50000 };
		const r = summarizeSalary(s);
		expect(r.fromYearTotal).toBe(true);
		expect(r.totals.income).toBe(4900000);
		expect(r.totals.takeHome).toBe(5000000 - 1050000);
	});
});

describe('missingSalaryMonths', () => {
	it('指定の月までで支給が無い月を返す', () => {
		expect(missingSalaryMonths(summarizeSalary(sample()), 4)).toEqual([3, 4]);
	});
});

describe('salaryIncomeDeduction', () => {
	it('令和7年分以降の給与所得控除', () => {
		expect(salaryIncomeDeduction(1_000_000)).toBe(650_000);
		expect(salaryIncomeDeduction(500_000)).toBe(500_000);
		expect(salaryIncomeDeduction(3_000_000)).toBe(980_000);
		expect(salaryIncomeDeduction(5_000_000)).toBe(1_440_000);
		expect(salaryIncomeDeduction(8_000_000)).toBe(1_900_000);
		expect(salaryIncomeDeduction(9_000_000)).toBe(1_950_000);
	});
});

describe('項目の変更', () => {
	it('名前を変えると明細の数字も移る', () => {
		const r = renameSalaryItem(sample(), '基本給', '本給');
		expect(r.payItems.some((i) => i.name === '本給')).toBe(true);
		expect(r.months['1']?.['本給']).toBe(300000);
		expect(r.months['1']?.['基本給']).toBeUndefined();
	});

	it('削除すると明細の数字も消える', () => {
		const r = removeSalaryItem(sample(), '所得税');
		expect(r.deductionItems.some((i) => i.name === '所得税')).toBe(false);
		expect(r.months.B1?.['所得税']).toBeUndefined();
	});
});
