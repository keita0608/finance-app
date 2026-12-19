import { doc, getDoc, getDocs, setDoc } from 'firebase/firestore';
import { userCol } from './database';
import { createEmptySalaryYear, type SalaryYear } from '$lib/utils/salary';

/**
 * 本業の給与明細（users/{uid}/salary/{year}）
 */

/** その年の給与明細。まだ無ければ既定の項目だけの空の表を返す（保存はしない） */
export async function getSalaryYear(year: number): Promise<SalaryYear> {
	const snap = await getDoc(doc(userCol('salary'), String(year)));
	if (!snap.exists()) return createEmptySalaryYear(year);
	return normalize(snap.data() as Partial<SalaryYear>, year);
}

/** 保存済みのすべての年 */
export async function getAllSalaryYears(): Promise<SalaryYear[]> {
	const snap = await getDocs(userCol('salary'));
	return snap.docs
		.map((d) => normalize(d.data() as Partial<SalaryYear>, Number(d.id)))
		.filter((s) => Number.isInteger(s.year))
		.sort((a, b) => a.year - b.year);
}

export async function saveSalaryYear(data: SalaryYear): Promise<void> {
	const plain = JSON.parse(JSON.stringify({ ...data, updatedAt: new Date().toISOString() }));
	await setDoc(doc(userCol('salary'), String(data.year)), plain);
}

function normalize(raw: Partial<SalaryYear>, year: number): SalaryYear {
	const base = createEmptySalaryYear(year);
	return {
		year,
		payItems: Array.isArray(raw.payItems) ? raw.payItems : base.payItems,
		deductionItems: Array.isArray(raw.deductionItems) ? raw.deductionItems : base.deductionItems,
		months: raw.months && typeof raw.months === 'object' ? raw.months : {},
		yearTotal: raw.yearTotal,
		updatedAt: raw.updatedAt
	};
}
