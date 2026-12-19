/**
 * ホーム（ダッシュボード）の集計ユーティリティ
 *
 * 選択中の年度の仕訳から、月ごとの件数・売上・経費・証憑のない経費、
 * 取引先別の売上、科目別の経費を集計する。
 */

import type { Account, JournalEntry } from '$lib/types';

/** 経費の仕訳なのに証憑がない（証憑不要科目を除く） */
export function needsEvidence(journal: JournalEntry, accounts: Account[]): boolean {
	if (journal.evidenceStatus !== 'none' || journal.attachments.length > 0) return false;
	return journal.lines.some((l) => {
		if (l.type !== 'debit' || l.amount <= 0) return false;
		const account = accounts.find((a) => a.code === l.accountCode);
		return account?.type === 'expense' && !account.evidenceOptional;
	});
}

/** 仕訳 1 件の売上（収益の貸方 − 借方） */
export function journalRevenue(journal: JournalEntry, types: Map<string, Account['type']>): number {
	let v = 0;
	for (const l of journal.lines) {
		if (types.get(l.accountCode) !== 'revenue') continue;
		v += l.type === 'credit' ? l.amount : -l.amount;
	}
	return v;
}

/** 仕訳 1 件の経費（費用の借方 − 貸方） */
export function journalExpense(journal: JournalEntry, types: Map<string, Account['type']>): number {
	let v = 0;
	for (const l of journal.lines) {
		if (types.get(l.accountCode) !== 'expense') continue;
		v += l.type === 'debit' ? l.amount : -l.amount;
	}
	return v;
}

export interface MonthStat {
	month: number;
	count: number;
	revenue: number;
	expense: number;
	/** 証憑のない経費の仕訳の件数 */
	missingEvidence: number;
}

export interface HomeStats {
	months: MonthStat[];
	revenue: number;
	expense: number;
	profit: number;
	missingEvidence: { count: number; amount: number };
	/** 取引先別の売上 */
	revenueByVendor: { name: string; amount: number }[];
	/** 科目別の経費 */
	expenseByAccount: { name: string; amount: number }[];
	/** 科目別の証憑のない経費 */
	missingEvidenceByAccount: { name: string; amount: number }[];
	/** 最初に仕訳がある月（無ければ 0） */
	firstMonth: number;
	/** 集計の対象にする最後の月（今年なら今月、過去の年なら 12） */
	lastMonth: number;
	/** 仕訳がまだ無い月（firstMonth 〜 lastMonth） */
	emptyMonths: number[];
}

const toList = (m: Map<string, number>) =>
	[...m.entries()]
		.filter(([, v]) => v !== 0)
		.map(([name, amount]) => ({ name, amount }))
		.sort((a, b) => b.amount - a.amount);

const add = (m: Map<string, number>, k: string, v: number) => m.set(k, (m.get(k) ?? 0) + v);

export function computeHomeStats(
	journals: JournalEntry[],
	accounts: Account[],
	year: number,
	today: Date = new Date()
): HomeStats {
	const types = new Map(accounts.map((a) => [a.code, a.type]));
	const names = new Map(accounts.map((a) => [a.code, a.name]));
	const months: MonthStat[] = Array.from({ length: 12 }, (_, i) => ({
		month: i + 1,
		count: 0,
		revenue: 0,
		expense: 0,
		missingEvidence: 0
	}));
	const byVendor = new Map<string, number>();
	const byAccount = new Map<string, number>();
	const missingByAccount = new Map<string, number>();
	let missingCount = 0;
	let missingAmount = 0;

	for (const j of journals) {
		if (!j.date.startsWith(`${year}-`)) continue;
		const m = months[Number(j.date.slice(5, 7)) - 1];
		if (!m) continue;
		m.count++;
		const revenue = journalRevenue(j, types);
		const expense = journalExpense(j, types);
		m.revenue += revenue;
		m.expense += expense;
		if (revenue) add(byVendor, j.vendor || '（取引先なし）', revenue);
		const missing = needsEvidence(j, accounts);
		if (missing) {
			m.missingEvidence++;
			missingCount++;
		}
		for (const l of j.lines) {
			if (types.get(l.accountCode) !== 'expense') continue;
			const v = l.type === 'debit' ? l.amount : -l.amount;
			const name = names.get(l.accountCode) ?? l.accountCode;
			add(byAccount, name, v);
			if (missing) {
				add(missingByAccount, name, v);
				missingAmount += v;
			}
		}
	}

	const revenue = months.reduce((a, m) => a + m.revenue, 0);
	const expense = months.reduce((a, m) => a + m.expense, 0);
	const firstMonth = months.find((m) => m.count > 0)?.month ?? 0;
	const lastMonth =
		year < today.getFullYear() ? 12 : year > today.getFullYear() ? 0 : today.getMonth() + 1;
	const emptyMonths = firstMonth
		? months
				.filter((m) => m.month >= firstMonth && m.month <= lastMonth && m.count === 0)
				.map((m) => m.month)
		: [];

	return {
		months,
		revenue,
		expense,
		profit: revenue - expense,
		missingEvidence: { count: missingCount, amount: missingAmount },
		revenueByVendor: toList(byVendor),
		expenseByAccount: toList(byAccount),
		missingEvidenceByAccount: toList(missingByAccount),
		firstMonth,
		lastMonth,
		emptyMonths
	};
}

/** 年ごとの売上（全年度の仕訳から） */
export function revenueByYear(journals: JournalEntry[], accounts: Account[]): Map<number, number> {
	const types = new Map(accounts.map((a) => [a.code, a.type]));
	const out = new Map<number, number>();
	for (const j of journals) {
		const y = Number(j.date.slice(0, 4));
		if (!y) continue;
		out.set(y, (out.get(y) ?? 0) + journalRevenue(j, types));
	}
	return out;
}

/** 月の並びを「4〜6月、9月」のように短く書く */
export function formatMonthRanges(months: number[]): string {
	const sorted = [...new Set(months)].sort((a, b) => a - b);
	const parts: string[] = [];
	for (let i = 0; i < sorted.length; ) {
		let j = i;
		while (j + 1 < sorted.length && sorted[j + 1] === sorted[j] + 1) j++;
		parts.push(j > i ? `${sorted[i]}〜${sorted[j]}月` : `${sorted[i]}月`);
		i = j + 1;
	}
	return parts.join('、');
}

/** 確定申告の期限（翌年 3 月 15 日。土日なら翌月曜） */
export function taxFilingDeadline(year: number): Date {
	const d = new Date(year + 1, 2, 15);
	const day = d.getDay();
	if (day === 6) d.setDate(d.getDate() + 2);
	if (day === 0) d.setDate(d.getDate() + 1);
	return d;
}

export function daysUntil(target: Date, today: Date = new Date()): number {
	const a = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
	const b = new Date(target.getFullYear(), target.getMonth(), target.getDate()).getTime();
	return Math.round((b - a) / 86_400_000);
}
