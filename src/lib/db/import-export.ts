import type {
	Attachment,
	BackupData,
	ExportData,
	JournalEntry,
	SettingsValueMap,
	StorageType
} from '$lib/types';
import type { FixedAsset } from '$lib/types/blue-return-types';
import type { Invoice } from '$lib/types/invoice';
import { restoreAllSettings } from './settings-repository';
import { listRecords, createRecord } from './api-client';
import { uploadAttachment as apiUploadAttachment } from './api-client';
import { updateJournal, getAllJournals } from './journal-repository';

// ==================== インポート関連 ====================

export type ImportMode = 'merge' | 'overwrite';

export interface ImportResult {
	success: boolean;
	journalsImported: number;
	accountsImported: number;
	vendorsImported: number;
	fixedAssetsImported: number;
	invoicesImported: number;
	settingsRestored: boolean;
	errors: string[];
}

export function validateExportData(data: unknown): data is ExportData {
	if (!data || typeof data !== 'object') return false;
	const d = data as Record<string, unknown>;
	if (typeof d.version !== 'string') return false;
	if (typeof d.exportedAt !== 'string') return false;
	if (typeof d.fiscalYear !== 'number') return false;
	if (!Array.isArray(d.journals)) return false;
	if (!Array.isArray(d.accounts)) return false;
	if (!Array.isArray(d.vendors)) return false;
	for (const journal of d.journals as Record<string, unknown>[]) {
		if (typeof journal.id !== 'string') return false;
		if (typeof journal.date !== 'string') return false;
		if (typeof journal.createdAt !== 'string') return false;
		if (typeof journal.updatedAt !== 'string') return false;
		if (!Array.isArray(journal.lines)) return false;
	}
	return true;
}

export function validateBackupData(data: unknown): data is BackupData {
	if (!data || typeof data !== 'object') return false;
	const d = data as Record<string, unknown>;
	if (d.type !== 'backup') return false;
	if (typeof d.version !== 'string') return false;
	if (typeof d.exportedAt !== 'string') return false;
	if (!Array.isArray(d.journals)) return false;
	if (!Array.isArray(d.accounts)) return false;
	if (!Array.isArray(d.vendors)) return false;
	for (const journal of d.journals as Record<string, unknown>[]) {
		if (typeof journal.id !== 'string') return false;
		if (typeof journal.date !== 'string') return false;
		if (typeof journal.createdAt !== 'string') return false;
		if (typeof journal.updatedAt !== 'string') return false;
		if (!Array.isArray(journal.lines)) return false;
	}
	return true;
}

export function detectDataType(data: unknown): 'backup' | 'export' | 'unknown' {
	if (validateBackupData(data)) return 'backup';
	if (validateExportData(data)) return 'export';
	return 'unknown';
}

// ==================== インポート ====================

export async function importData(
	data: ExportData,
	mode: ImportMode = 'merge'
): Promise<ImportResult> {
	const result: ImportResult = {
		success: false,
		journalsImported: 0,
		accountsImported: 0,
		vendorsImported: 0,
		fixedAssetsImported: 0,
		invoicesImported: 0,
		settingsRestored: false,
		errors: []
	};

	try {
		const existingAccounts = await listRecords<{ code: string; isSystem: boolean }>('accounts');
		const existingAccountMap = new Map(existingAccounts.map((a) => [a.code, a]));

		const existingVendors = await listRecords<{ name: string }>('vendors');
		const existingVendorNames = new Set(existingVendors.map((v) => v.name));

		const existingJournals = await getAllJournals();
		const existingJournalIds = new Set(existingJournals.map((j) => j.id));

		// 上書きモード: 対象年度の仕訳を削除
		if (mode === 'overwrite') {
			const startDate = `${data.fiscalYear}-01-01`;
			const endDate = `${data.fiscalYear}-12-31`;
			for (const j of existingJournals) {
				if (j.date >= startDate && j.date <= endDate) {
					await fetch(`/api/data/journals/${encodeURIComponent(j.id)}`, { method: 'DELETE' });
				}
			}
		}

		// 勘定科目のインポート
		for (const account of data.accounts) {
			const existing = existingAccountMap.get(account.code);
			if (account.isSystem) {
				if (existing) {
					await fetch(`/api/data/accounts/${encodeURIComponent(account.code)}`, {
						method: 'PATCH',
						headers: { 'Content-Type': 'application/json' },
						body: JSON.stringify({
							defaultTaxCategory: account.defaultTaxCategory,
							businessRatioEnabled: account.businessRatioEnabled,
							defaultBusinessRatio: account.defaultBusinessRatio
						})
					});
				}
				continue;
			}
			if (!existing) {
				await createRecord('accounts', {
					code: account.code,
					name: account.name,
					type: account.type,
					isSystem: false,
					defaultTaxCategory: account.defaultTaxCategory,
					businessRatioEnabled: account.businessRatioEnabled,
					defaultBusinessRatio: account.defaultBusinessRatio,
					createdAt: account.createdAt
				});
				result.accountsImported++;
			} else if (mode === 'overwrite') {
				await fetch(`/api/data/accounts/${encodeURIComponent(account.code)}`, {
					method: 'PATCH',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({
						name: account.name,
						type: account.type,
						defaultTaxCategory: account.defaultTaxCategory,
						businessRatioEnabled: account.businessRatioEnabled,
						defaultBusinessRatio: account.defaultBusinessRatio
					})
				});
				result.accountsImported++;
			}
		}

		// 取引先のインポート
		for (const vendor of data.vendors) {
			if (!existingVendorNames.has(vendor.name)) {
				await createRecord('vendors', {
					id: crypto.randomUUID(),
					name: vendor.name,
					createdAt: vendor.createdAt
				});
				result.vendorsImported++;
			}
		}

		// 仕訳のインポート
		for (const journal of data.journals) {
			const cleanJournal: JournalEntry = {
				id: journal.id,
				date: journal.date,
				lines: (journal.lines || []).map((line) => ({
					id: line.id,
					type: line.type,
					accountCode: line.accountCode,
					amount: line.amount,
					taxCategory: line.taxCategory,
					memo: line.memo,
					_businessRatioApplied: line._businessRatioApplied,
					_originalAmount: line._originalAmount,
					_businessRatio: line._businessRatio,
					_businessRatioGenerated: line._businessRatioGenerated
				})),
				vendor: journal.vendor,
				description: journal.description,
				evidenceStatus: journal.evidenceStatus,
				attachments: (journal.attachments || []).map((att) => ({
					id: att.id,
					journalEntryId: att.journalEntryId,
					documentDate: att.documentDate,
					documentType: att.documentType,
					originalName: att.originalName,
					generatedName: att.generatedName,
					mimeType: att.mimeType,
					size: att.size,
					description: att.description,
					amount: att.amount,
					vendor: att.vendor,
					storageType: att.storageType,
					filePath: att.filePath,
					exportedAt: att.exportedAt,
					blobPurgedAt: att.blobPurgedAt,
					archived: att.archived,
					createdAt: att.createdAt
				})),
				createdAt: journal.createdAt,
				updatedAt: journal.updatedAt
			};

			if (!existingJournalIds.has(journal.id)) {
				await createRecord('journals', cleanJournal);
				result.journalsImported++;
			} else if (mode === 'overwrite') {
				await fetch(`/api/data/journals/${encodeURIComponent(journal.id)}`, {
					method: 'PATCH',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify(cleanJournal)
				});
				result.journalsImported++;
			}
		}

		// 固定資産のインポート
		if (data.fixedAssets && Array.isArray(data.fixedAssets)) {
			const existingAssets = await listRecords<{ id: string }>('fixed-assets');
			const existingAssetIds = new Set(existingAssets.map((a) => a.id));
			for (const asset of data.fixedAssets as FixedAsset[]) {
				if (!existingAssetIds.has(asset.id)) {
					await createRecord('fixed-assets', asset);
					result.fixedAssetsImported++;
				} else if (mode === 'overwrite') {
					await fetch(`/api/data/fixed-assets/${encodeURIComponent(asset.id)}`, {
						method: 'PATCH',
						headers: { 'Content-Type': 'application/json' },
						body: JSON.stringify(asset)
					});
					result.fixedAssetsImported++;
				}
			}
		}

		// 請求書のインポート
		if (data.invoices && Array.isArray(data.invoices)) {
			const existingInvoices = await listRecords<{ id: string }>('invoices');
			const existingInvoiceIds = new Set(existingInvoices.map((i) => i.id));
			for (const invoice of data.invoices as Invoice[]) {
				const clean = JSON.parse(JSON.stringify(invoice));
				if (!existingInvoiceIds.has(invoice.id)) {
					await createRecord('invoices', clean);
					result.invoicesImported++;
				} else if (mode === 'overwrite') {
					await fetch(`/api/data/invoices/${encodeURIComponent(invoice.id)}`, {
						method: 'PATCH',
						headers: { 'Content-Type': 'application/json' },
						body: JSON.stringify(clean)
					});
					result.invoicesImported++;
				}
			}
		}

		// 設定の復元
		if (data.allSettings && typeof data.allSettings === 'object') {
			try {
				await restoreAllSettings(data.allSettings as Partial<SettingsValueMap>);
				result.settingsRestored = true;
			} catch (e) {
				result.errors.push(`設定の復元に失敗: ${e instanceof Error ? e.message : '不明なエラー'}`);
			}
		}

		result.success = true;
	} catch (error) {
		result.errors.push(error instanceof Error ? error.message : '不明なエラー');
	}

	return result;
}

/**
 * ZIP インポート後に証憑の Blob を Google Drive にアップロード
 */
export async function restoreAttachmentBlobs(
	attachmentBlobs: Map<string, Blob>,
	_storageMode: StorageType,
	_directoryHandle?: FileSystemDirectoryHandle | null,
	onProgress?: (current: number, total: number) => void
): Promise<{ restored: number; failed: number; errors: string[] }> {
	const result = { restored: 0, failed: 0, errors: [] as string[] };
	const total = attachmentBlobs.size;
	let current = 0;

	const journals = await getAllJournals();

	for (const [attachmentId, blob] of attachmentBlobs) {
		current++;
		onProgress?.(current, total);

		let targetJournal: JournalEntry | undefined;
		let targetAttachment: Attachment | undefined;

		for (const journal of journals) {
			const att = journal.attachments.find((a) => a.id === attachmentId);
			if (att) {
				targetJournal = journal;
				targetAttachment = att;
				break;
			}
		}

		if (!targetJournal || !targetAttachment) {
			result.failed++;
			result.errors.push(`証憑ID ${attachmentId} に対応する仕訳が見つかりません`);
			continue;
		}

		try {
			const year = parseInt(targetAttachment.documentDate.substring(0, 4), 10);
			const file = new File([blob], targetAttachment.generatedName, {
				type: targetAttachment.mimeType
			});
			const driveFileId = await apiUploadAttachment(file, year, targetAttachment.generatedName);

			// 仕訳の添付ファイルメタデータを更新（Drive ファイル ID を保存）
			const updatedAttachments = targetJournal.attachments.map((a) =>
				a.id === attachmentId
					? ({ ...a, storageType: 'googledrive' as StorageType, filePath: driveFileId } as Attachment)
					: a
			);
			await updateJournal(targetJournal.id, { attachments: updatedAttachments });
			result.restored++;
		} catch (error) {
			result.failed++;
			result.errors.push(
				`${targetAttachment.generatedName}: ${error instanceof Error ? error.message : '不明なエラー'}`
			);
		}
	}

	return result;
}

export async function getImportPreview(data: ExportData): Promise<{
	fiscalYear: number;
	journalCount: number;
	newJournalCount: number;
	accountCount: number;
	newAccountCount: number;
	vendorCount: number;
	newVendorCount: number;
	fixedAssetCount: number;
	newFixedAssetCount: number;
	invoiceCount: number;
	newInvoiceCount: number;
	hasSettings: boolean;
}> {
	const [existingJournals, existingAccounts, existingVendors, existingAssets, existingInvoices] =
		await Promise.all([
			getAllJournals(),
			listRecords<{ code: string }>('accounts'),
			listRecords<{ name: string }>('vendors'),
			listRecords<{ id: string }>('fixed-assets'),
			listRecords<{ id: string }>('invoices')
		]);

	const existingJournalIds = new Set(existingJournals.map((j) => j.id));
	const existingAccountCodes = new Set(existingAccounts.map((a) => a.code));
	const existingVendorNames = new Set(existingVendors.map((v) => v.name));
	const existingAssetIds = new Set(existingAssets.map((a) => a.id));
	const existingInvoiceIds = new Set(existingInvoices.map((i) => i.id));

	const fixedAssets = (data.fixedAssets as FixedAsset[] | undefined) ?? [];
	const invoices = (data.invoices as Invoice[] | undefined) ?? [];

	return {
		fiscalYear: data.fiscalYear,
		journalCount: data.journals.length,
		newJournalCount: data.journals.filter((j) => !existingJournalIds.has(j.id)).length,
		accountCount: data.accounts.filter((a) => !a.isSystem).length,
		newAccountCount: data.accounts.filter((a) => !a.isSystem && !existingAccountCodes.has(a.code))
			.length,
		vendorCount: data.vendors.length,
		newVendorCount: data.vendors.filter((v) => !existingVendorNames.has(v.name)).length,
		fixedAssetCount: fixedAssets.length,
		newFixedAssetCount: fixedAssets.filter((a) => !existingAssetIds.has(a.id)).length,
		invoiceCount: invoices.length,
		newInvoiceCount: invoices.filter((i) => !existingInvoiceIds.has(i.id)).length,
		hasSettings: !!data.allSettings && Object.keys(data.allSettings).length > 0
	};
}

// ==================== フルリストア（BackupData） ====================

export interface FullRestoreResult {
	success: boolean;
	journalsRestored: number;
	accountsRestored: number;
	vendorsRestored: number;
	fixedAssetsRestored: number;
	invoicesRestored: number;
	settingsRestored: boolean;
	errors: string[];
}

export async function importBackupData(data: BackupData): Promise<FullRestoreResult> {
	const result: FullRestoreResult = {
		success: false,
		journalsRestored: 0,
		accountsRestored: 0,
		vendorsRestored: 0,
		fixedAssetsRestored: 0,
		invoicesRestored: 0,
		settingsRestored: false,
		errors: []
	};

	try {
		// テーブルをクリア
		await Promise.all(
			['journals', 'accounts', 'vendors', 'fixed-assets', 'invoices'].map((t) =>
				fetch(`/api/data/${t}`, { method: 'DELETE' })
			)
		);

		// 勘定科目の復元
		for (const account of data.accounts) {
			try {
				await createRecord('accounts', {
					code: account.code,
					name: account.name,
					type: account.type,
					isSystem: account.isSystem,
					defaultTaxCategory: account.defaultTaxCategory,
					businessRatioEnabled: account.businessRatioEnabled,
					defaultBusinessRatio: account.defaultBusinessRatio,
					createdAt: account.createdAt
				});
				result.accountsRestored++;
			} catch (e) {
				result.errors.push(
					`勘定科目 ${account.code}: ${e instanceof Error ? e.message : '不明なエラー'}`
				);
			}
		}

		// 取引先の復元
		for (const vendor of data.vendors) {
			try {
				await createRecord('vendors', vendor);
				result.vendorsRestored++;
			} catch (e) {
				result.errors.push(
					`取引先 ${vendor.name}: ${e instanceof Error ? e.message : '不明なエラー'}`
				);
			}
		}

		// 仕訳の復元
		for (const journal of data.journals) {
			try {
				await createRecord('journals', journal);
				result.journalsRestored++;
			} catch (e) {
				result.errors.push(
					`仕訳 ${journal.id}: ${e instanceof Error ? e.message : '不明なエラー'}`
				);
			}
		}

		// 固定資産の復元
		if (data.fixedAssets && Array.isArray(data.fixedAssets)) {
			for (const asset of data.fixedAssets as FixedAsset[]) {
				try {
					await createRecord('fixed-assets', asset);
					result.fixedAssetsRestored++;
				} catch (e) {
					result.errors.push(
						`固定資産 ${(asset as { name?: string }).name}: ${e instanceof Error ? e.message : '不明なエラー'}`
					);
				}
			}
		}

		// 請求書の復元
		if (data.invoices && Array.isArray(data.invoices)) {
			for (const invoice of data.invoices as Invoice[]) {
				try {
					await createRecord('invoices', JSON.parse(JSON.stringify(invoice)));
					result.invoicesRestored++;
				} catch (e) {
					result.errors.push(
						`請求書 ${(invoice as { invoiceNumber?: string }).invoiceNumber}: ${e instanceof Error ? e.message : '不明なエラー'}`
					);
				}
			}
		}

		// 設定の復元
		if (data.allSettings && typeof data.allSettings === 'object') {
			try {
				await restoreAllSettings(data.allSettings as Partial<SettingsValueMap>);
				result.settingsRestored = true;
			} catch (e) {
				result.errors.push(`設定の復元に失敗: ${e instanceof Error ? e.message : '不明なエラー'}`);
			}
		}

		result.success = true;
	} catch (error) {
		result.errors.push(error instanceof Error ? error.message : '不明なエラー');
	}

	return result;
}

export function getBackupPreview(data: BackupData): {
	journalCount: number;
	accountCount: number;
	vendorCount: number;
	fixedAssetCount: number;
	invoiceCount: number;
	hasSettings: boolean;
	years: number[];
} {
	const yearSet = new Set<number>();
	for (const journal of data.journals) {
		const year = parseInt(journal.date.substring(0, 4), 10);
		if (!isNaN(year)) yearSet.add(year);
	}
	return {
		journalCount: data.journals.length,
		accountCount: data.accounts.length,
		vendorCount: data.vendors.length,
		fixedAssetCount: data.fixedAssets?.length ?? 0,
		invoiceCount: data.invoices?.length ?? 0,
		hasSettings: !!data.allSettings && Object.keys(data.allSettings).length > 0,
		years: Array.from(yearSet).sort((a, b) => a - b)
	};
}

// ==================== アーカイブリストア ====================

export interface ArchiveRestoreResult {
	success: boolean;
	journalsRestored: number;
	journalsSkipped: number;
	errors: string[];
}

export async function importArchiveData(data: ExportData): Promise<ArchiveRestoreResult> {
	const result: ArchiveRestoreResult = {
		success: false,
		journalsRestored: 0,
		journalsSkipped: 0,
		errors: []
	};

	try {
		const existingJournals = await getAllJournals();
		const existingJournalIds = new Set(existingJournals.map((j) => j.id));

		for (const journal of data.journals) {
			if (existingJournalIds.has(journal.id)) {
				result.journalsSkipped++;
				continue;
			}
			try {
				await createRecord('journals', journal);
				result.journalsRestored++;
			} catch (e) {
				result.errors.push(
					`仕訳 ${journal.id}: ${e instanceof Error ? e.message : '不明なエラー'}`
				);
			}
		}
		result.success = true;
	} catch (error) {
		result.errors.push(error instanceof Error ? error.message : '不明なエラー');
	}

	return result;
}

export async function getArchiveRestorePreview(data: ExportData): Promise<{
	fiscalYear: number;
	journalCount: number;
	newJournalCount: number;
	skippedJournalCount: number;
	attachmentCount: number;
}> {
	const existing = await getAllJournals();
	const existingIds = new Set(existing.map((j) => j.id));
	const newJournals = data.journals.filter((j) => !existingIds.has(j.id));
	let attachmentCount = 0;
	for (const j of newJournals) attachmentCount += (j.attachments || []).length;

	return {
		fiscalYear: data.fiscalYear,
		journalCount: data.journals.length,
		newJournalCount: newJournals.length,
		skippedJournalCount: data.journals.filter((j) => existingIds.has(j.id)).length,
		attachmentCount
	};
}
