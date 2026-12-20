/**
 * バックアップ復元の「計画」を組み立てる純粋関数群（Firebase に依存しない）
 *
 * 復元は次の順で行う:
 *   1. バックアップから書き込むドキュメントを全件組み立てる（ここで失敗したら何も消さない）
 *   2. 組み立てたドキュメントをバッチで書き込む（同じIDは上書き）
 *   3. 書き込みが全部成功した後で、バックアップに無い既存ドキュメントだけを削除する
 *
 * 「先に全削除→1件ずつ書き戻し」だと、途中で失敗したときにデータが消えたまま残るため。
 */
import type { Account, BackupData, JournalEntry, Vendor } from '$lib/types';
import type { FixedAsset } from '$lib/types/blue-return-types';
import type { Invoice } from '$lib/types/invoice';
import type { SalaryYear } from '$lib/utils/salary';

/** Firestore の1バッチ上限は500操作。余裕を持たせる */
export const BATCH_LIMIT = 450;

export type RestoreCollection =
	| 'accounts'
	| 'vendors'
	| 'journals'
	| 'fixed_assets'
	| 'invoices'
	| 'salary';

export interface PlannedDoc {
	id: string;
	data: Record<string, unknown>;
}

export type RestorePlan = Record<RestoreCollection, PlannedDoc[]>;

/** 復元時に書き込む順序（参照される側を先に） */
export const RESTORE_ORDER: RestoreCollection[] = [
	'accounts',
	'vendors',
	'fixed_assets',
	'invoices',
	'journals',
	'salary'
];

/**
 * このバックアップで復元する（書き込み・不要分の削除をする）コレクション
 *
 * 給与明細は後から追加したため、古いバックアップには入っていない。
 * そのまま復元すると「バックアップに無い＝削除」の扱いで今の給与明細が消えるので、
 * バックアップに salary が無いときは給与には一切触れない。
 */
export function collectionsToRestore(data: BackupData): RestoreCollection[] {
	return RESTORE_ORDER.filter((name) => name !== 'salary' || Array.isArray(data.salary));
}

/** 配列を size 件ずつに分割 */
export function chunk<T>(items: T[], size = BATCH_LIMIT): T[][] {
	if (size <= 0) throw new Error('size must be positive');
	const out: T[][] = [];
	for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
	return out;
}

/**
 * undefined のプロパティを再帰的に取り除く（配列内の undefined は null にせず要素ごと除外しない）
 * Firestore は undefined を書き込めないため。
 */
export function stripUndefined<T>(value: T): T {
	if (Array.isArray(value)) {
		return value.map((v) => stripUndefined(v)) as T;
	}
	if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
		const out: Record<string, unknown> = {};
		for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
			if (v !== undefined) out[k] = stripUndefined(v);
		}
		return out as T;
	}
	return value;
}

export function toAccountDoc(account: Account): Record<string, unknown> {
	return stripUndefined({
		code: account.code,
		name: account.name,
		type: account.type,
		isSystem: account.isSystem,
		defaultTaxCategory: account.defaultTaxCategory,
		businessRatioEnabled: account.businessRatioEnabled,
		defaultBusinessRatio: account.defaultBusinessRatio,
		isFavorite: account.isFavorite,
		evidenceOptional: account.evidenceOptional,
		createdAt: account.createdAt
	});
}

export function toVendorDoc(vendor: Vendor): Record<string, unknown> {
	return stripUndefined({
		id: vendor.id,
		name: vendor.name,
		address: vendor.address,
		contactName: vendor.contactName,
		email: vendor.email,
		phone: vendor.phone,
		paymentTerms: vendor.paymentTerms,
		note: vendor.note,
		createdAt: vendor.createdAt,
		updatedAt: vendor.updatedAt
	});
}

export function toJournalDoc(journal: JournalEntry): JournalEntry {
	return stripUndefined({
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
		starred: journal.starred,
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
	} as JournalEntry);
}

export function toFixedAssetDoc(asset: FixedAsset): Record<string, unknown> {
	return stripUndefined({
		id: asset.id,
		name: asset.name,
		category: asset.category,
		acquisitionDate: asset.acquisitionDate,
		acquisitionCost: asset.acquisitionCost,
		usefulLife: asset.usefulLife,
		depreciationMethod: asset.depreciationMethod,
		depreciationRate: asset.depreciationRate,
		businessRatio: asset.businessRatio,
		status: asset.status,
		disposalDate: asset.disposalDate,
		businessStartDate: asset.businessStartDate,
		memo: asset.memo,
		createdAt: asset.createdAt,
		updatedAt: asset.updatedAt
	});
}

export function toInvoiceDoc(invoice: Invoice): Record<string, unknown> {
	return stripUndefined({
		id: invoice.id,
		invoiceNumber: invoice.invoiceNumber,
		issueDate: invoice.issueDate,
		dueDate: invoice.dueDate,
		vendorId: invoice.vendorId,
		items: invoice.items || [],
		subtotal: invoice.subtotal,
		taxAmount: invoice.taxAmount,
		total: invoice.total,
		taxBreakdown: invoice.taxBreakdown,
		status: invoice.status,
		note: invoice.note,
		journalId: invoice.journalId,
		createdAt: invoice.createdAt,
		updatedAt: invoice.updatedAt
	});
}

export function toSalaryDoc(salary: SalaryYear): Record<string, unknown> {
	return stripUndefined({
		year: salary.year,
		payItems: salary.payItems || [],
		deductionItems: salary.deductionItems || [],
		months: salary.months || {},
		yearTotal: salary.yearTotal,
		updatedAt: salary.updatedAt
	});
}

function requireSalaryYear(year: unknown, index: number): string {
	if (typeof year !== 'number' || !Number.isInteger(year) || year < 1900 || year > 2999) {
		throw new Error(
			`本業の給与の${index + 1}件目の年が正しくありません。バックアップファイルが壊れている可能性があります`
		);
	}
	return String(year);
}

function requireId(kind: string, id: unknown, index: number): string {
	if (typeof id !== 'string' || id.trim() === '') {
		throw new Error(
			`${kind}の${index + 1}件目にIDがありません。バックアップファイルが壊れている可能性があります`
		);
	}
	if (id.includes('/')) {
		throw new Error(`${kind}のID「${id}」に使えない文字（/）が含まれています`);
	}
	return id;
}

/**
 * バックアップから復元計画を組み立てる。不正なデータがあれば例外（この時点では何も変更していない）
 */
export function buildRestorePlan(data: BackupData): RestorePlan {
	return {
		accounts: data.accounts.map((a, i) => ({
			id: requireId('勘定科目', a.code, i),
			data: toAccountDoc(a)
		})),
		vendors: data.vendors.map((v, i) => ({
			id: requireId('取引先', v.id, i),
			data: toVendorDoc(v)
		})),
		journals: data.journals.map((j, i) => ({
			id: requireId('仕訳', j.id, i),
			data: toJournalDoc(j) as unknown as Record<string, unknown>
		})),
		fixed_assets: (Array.isArray(data.fixedAssets) ? data.fixedAssets : []).map((f, i) => ({
			id: requireId('固定資産', f.id, i),
			data: toFixedAssetDoc(f)
		})),
		invoices: (Array.isArray(data.invoices) ? data.invoices : []).map((inv, i) => ({
			id: requireId('請求書', inv.id, i),
			data: toInvoiceDoc(inv)
		})),
		salary: (Array.isArray(data.salary) ? data.salary : []).map((sal, i) => ({
			id: requireSalaryYear(sal?.year, i),
			data: toSalaryDoc(sal)
		}))
	};
}

/** 既存IDのうち、復元後に不要になる（バックアップに含まれない）もの */
export function idsToDelete(existingIds: Iterable<string>, keep: PlannedDoc[]): string[] {
	const keepSet = new Set(keep.map((d) => d.id));
	return [...existingIds].filter((id) => !keepSet.has(id));
}
