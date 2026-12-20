import { deleteDoc, doc, getDoc, getDocs, setDoc } from 'firebase/firestore';
import { userCol, type SettingsRecord } from './database';
import type { Account, JournalEntry, Vendor } from '$lib/types';
import type { FixedAsset } from '$lib/types/blue-return-types';
import type { Invoice } from '$lib/types/invoice';

export async function clearAllTables() {
	const collections = [
		'accounts',
		'journals',
		'vendors',
		'settings',
		'invoices',
		'fixed_assets',
		'salary'
	];
	for (const name of collections) {
		const snap = await getDocs(userCol(name));
		for (const d of snap.docs) await deleteDoc(d.ref);
	}
}

/** テスト用に、ID を指定してドキュメントを直接書き込む（旧 Dexie の db.xxx.add の代わり） */
export async function putDocs(
	collectionName: string,
	docs: ({ id: string } & Record<string, unknown>)[]
): Promise<void> {
	for (const d of docs) await setDoc(doc(userCol(collectionName), d.id), d);
}

/** コレクションのドキュメント数 */
export async function countDocs(collectionName: string): Promise<number> {
	const snap = await getDocs(userCol(collectionName));
	return snap.size;
}

/**
 * 旧 Dexie の db.xxx.get / add / put に相当する、テスト専用の小さなラッパー
 * （テストデータの直接投入と、保存結果の確認に使う）
 */
function testTable<T>(collectionName: string, idKey: string) {
	const idOf = (item: T) => String((item as Record<string, unknown>)[idKey]);
	return {
		async get(id: string): Promise<T | undefined> {
			const snap = await getDoc(doc(userCol(collectionName), id));
			return snap.exists() ? (snap.data() as T) : undefined;
		},
		async add(item: T): Promise<void> {
			await setDoc(doc(userCol(collectionName), idOf(item)), item as Record<string, unknown>);
		},
		async put(item: T): Promise<void> {
			await setDoc(doc(userCol(collectionName), idOf(item)), item as Record<string, unknown>);
		},
		async count(): Promise<number> {
			return countDocs(collectionName);
		}
	};
}

export const testDb = {
	accounts: testTable<Account>('accounts', 'code'),
	journals: testTable<JournalEntry>('journals', 'id'),
	vendors: testTable<Vendor>('vendors', 'id'),
	invoices: testTable<Invoice>('invoices', 'id'),
	fixedAssets: testTable<FixedAsset>('fixed_assets', 'id'),
	settings: testTable<SettingsRecord>('settings', 'key')
};
