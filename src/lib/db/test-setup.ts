/**
 * Vitest（server プロジェクト）の共通セットアップ
 *
 * - fake-indexeddb: Node.js 環境で IndexedDB をエミュレート（証憑の Blob 保存などで使用）
 * - $lib/firebase: テスト環境には Firebase の設定（.env）が無く、読み込むだけで
 *   auth/invalid-api-key で落ちるため、ログイン済みのテスト用ユーザーに差し替える
 * - firebase/firestore: メモリ上で動く偽物（fake-firestore.ts）に差し替える。テストごとに空にする
 */
import 'fake-indexeddb/auto';
import { beforeEach, vi } from 'vitest';
import { resetFakeFirestore } from './fake-firestore';

vi.mock('$lib/firebase', () => ({
	auth: { currentUser: { uid: 'test-user' } },
	firestore: {},
	storage: {}
}));

vi.mock('firebase/firestore', () => import('./fake-firestore'));

beforeEach(() => {
	resetFakeFirestore();
});
