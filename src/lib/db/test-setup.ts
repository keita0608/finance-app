/**
 * Vitest（server プロジェクト）の共通セットアップ
 *
 * - fake-indexeddb: Node.js 環境で IndexedDB をエミュレート（証憑の Blob 保存などで使用）
 * - $lib/firebase: テスト環境には Firebase の設定（.env）が無く、読み込むだけで
 *   auth/invalid-api-key で落ちるため、空のオブジェクトに差し替える。
 *   Firestore に実際に読み書きするテストは、各テストで firebase/firestore をモックする。
 */
import 'fake-indexeddb/auto';
import { vi } from 'vitest';

vi.mock('$lib/firebase', () => ({
	auth: {},
	firestore: {},
	storage: {}
}));
