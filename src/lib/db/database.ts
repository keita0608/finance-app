import { firestore } from '$lib/firebase';
import { getUid } from '$lib/stores/auth.svelte';
import { collection, type CollectionReference, type DocumentData } from 'firebase/firestore';
import type { SettingsKey, SettingsValueMap } from '$lib/types';

export type SettingsRecord = {
	[K in SettingsKey]: {
		key: K;
		value: SettingsValueMap[K];
		updatedAt: string;
	};
}[SettingsKey];

export function userCol(name: string): CollectionReference<DocumentData> {
	return collection(firestore, 'users', getUid(), name);
}

export async function initializeDatabase(): Promise<void> {
	const { getAllAccounts } = await import('./account-repository');
	const { defaultAccounts } = await import('./seed');
	const { setDocsInBatches } = await import('./batch');
	const accounts = await getAllAccounts();

	if (accounts.length === 0) {
		// 初期の勘定科目は「システム科目」として登録する
		// （addAccount はユーザー追加用で isSystem: false になるため使わない）
		await setDocsInBatches(
			'accounts',
			defaultAccounts.map((a) => ({
				id: a.code,
				data: JSON.parse(JSON.stringify({ ...a, isSystem: true }))
			}))
		);
		return;
	}

	// 以前の初期化で isSystem: false として登録されてしまった初期の勘定科目を直す
	const systemCodes = new Set(defaultAccounts.map((a) => a.code));
	const broken = accounts.filter((a) => systemCodes.has(a.code) && a.isSystem !== true);
	if (broken.length > 0) {
		const { doc, writeBatch } = await import('firebase/firestore');
		const batch = writeBatch(firestore);
		for (const a of broken) batch.update(doc(userCol('accounts'), a.code), { isSystem: true });
		await batch.commit();
	}
}
