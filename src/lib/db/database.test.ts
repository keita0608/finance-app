/**
 * データベース初期化のテスト
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { initializeDatabase, getAllAccounts } from './index';
import { clearAllTables, countDocs, testDb } from './test-helpers';
import { deleteAccount } from './account-repository';

describe('データベース初期化', () => {
	beforeEach(async () => {
		await clearAllTables();
	});

	afterEach(async () => {
		await clearAllTables();
	});

	it('初回起動時にデフォルト勘定科目が登録される', async () => {
		await initializeDatabase();

		const accounts = await getAllAccounts();
		expect(accounts.length).toBeGreaterThan(0);

		// システム科目が登録されていることを確認
		const cashAccount = accounts.find((a) => a.code === '1001');
		expect(cashAccount).toBeDefined();
		expect(cashAccount?.name).toBe('現金');
		expect(cashAccount?.isSystem).toBe(true);
	});

	it('2回目以降の初期化では重複登録されない', async () => {
		await initializeDatabase();
		const countFirst = await countDocs('accounts');

		await initializeDatabase();
		const countSecond = await countDocs('accounts');

		expect(countFirst).toBe(countSecond);
	});

	it('初期の勘定科目はシステム科目として登録され、削除できない', async () => {
		await initializeDatabase();
		const accounts = await getAllAccounts();
		expect(accounts.every((a) => a.isSystem)).toBe(true);
		await expect(deleteAccount('1001')).rejects.toThrow('システム勘定科目は削除できません');
	});

	it('isSystem: false で登録されてしまった初期の勘定科目を直す（ユーザー追加の科目はそのまま）', async () => {
		const createdAt = '2026-01-01T00:00:00Z';
		await testDb.accounts.put({
			code: '1001',
			name: '現金',
			type: 'asset',
			isSystem: false,
			createdAt
		});
		await testDb.accounts.put({
			code: '5101',
			name: '自分で追加',
			type: 'expense',
			isSystem: false,
			createdAt
		});

		await initializeDatabase();

		expect((await testDb.accounts.get('1001'))?.isSystem).toBe(true);
		expect((await testDb.accounts.get('1001'))?.name).toBe('現金');
		expect((await testDb.accounts.get('5101'))?.isSystem).toBe(false);
		expect(await countDocs('accounts')).toBe(2);
	});
});
