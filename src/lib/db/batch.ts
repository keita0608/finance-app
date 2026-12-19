import { firestore } from '$lib/firebase';
import { doc, getDocs, writeBatch } from 'firebase/firestore';
import { userCol } from './database';
import { BATCH_LIMIT, chunk, type PlannedDoc } from './restore-plan';

/**
 * ドキュメントを BATCH_LIMIT 件ずつまとめて書き込む（同じIDは上書き）
 * 1バッチ内は原子的。途中のバッチで失敗した場合は例外を投げ、それ以降は書き込まない。
 */
export async function setDocsInBatches(collectionName: string, docs: PlannedDoc[]): Promise<void> {
	const col = userCol(collectionName);
	for (const part of chunk(docs, BATCH_LIMIT)) {
		const batch = writeBatch(firestore);
		for (const d of part) batch.set(doc(col, d.id), d.data);
		await batch.commit();
	}
}

/** 指定IDのドキュメントを BATCH_LIMIT 件ずつまとめて削除 */
export async function deleteDocsInBatches(collectionName: string, ids: string[]): Promise<void> {
	const col = userCol(collectionName);
	for (const part of chunk(ids, BATCH_LIMIT)) {
		const batch = writeBatch(firestore);
		for (const id of part) batch.delete(doc(col, id));
		await batch.commit();
	}
}

/** コレクション内の全ドキュメントIDを取得 */
export async function listDocIds(collectionName: string): Promise<string[]> {
	const snap = await getDocs(userCol(collectionName));
	return snap.docs.map((d) => d.id);
}
