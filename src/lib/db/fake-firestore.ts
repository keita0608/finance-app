/**
 * テスト専用：メモリ上で動く Firestore の偽物
 *
 * test-setup.ts で `firebase/firestore` をこのモジュールに差し替える。
 * アプリが使う範囲（collection / doc / getDoc / getDocs / setDoc / updateDoc / deleteDoc /
 * query / where / orderBy / writeBatch）だけを、本物と同じ振る舞いになるように実装している。
 *
 * - データは「ドキュメントのパス → データ」の Map に持つ（読み書きのたびに複製し、参照を共有しない）
 * - 本番は initializeFirestore(app, { ignoreUndefinedProperties: true }) なので、undefined のフィールドは無視して保存する
 * - updateDoc は本物と同じく、ドキュメントが無ければエラー
 */

type Data = Record<string, unknown>;

const store = new Map<string, Data>();

/** すべてのデータを消す（テストの前後で呼ぶ） */
export function resetFakeFirestore(): void {
	store.clear();
}

// ==================== 参照 ====================

interface CollectionRef {
	type: 'collection';
	path: string;
	id: string;
}

interface DocRef {
	type: 'document';
	path: string;
	id: string;
	parent: CollectionRef;
}

type WhereOp = '==' | '!=' | '<' | '<=' | '>' | '>=' | 'in' | 'not-in' | 'array-contains';

interface WhereConstraint {
	kind: 'where';
	field: string;
	op: WhereOp;
	value: unknown;
}

interface OrderByConstraint {
	kind: 'orderBy';
	field: string;
	direction: 'asc' | 'desc';
}

interface LimitConstraint {
	kind: 'limit';
	count: number;
}

type Constraint = WhereConstraint | OrderByConstraint | LimitConstraint;

interface Query {
	type: 'query';
	collection: CollectionRef;
	constraints: Constraint[];
}

function joinPath(segments: string[]): string {
	const parts = segments.flatMap((s) => String(s).split('/')).filter((s) => s !== '');
	return parts.join('/');
}

export function getFirestore(): object {
	return {};
}

export function initializeFirestore(): object {
	return {};
}

export function collection(parent: unknown, ...segments: string[]): CollectionRef {
	const base =
		parent && typeof parent === 'object' && 'path' in parent
			? [(parent as { path: string }).path]
			: [];
	const path = joinPath([...base, ...segments]);
	if (path.split('/').length % 2 !== 1) {
		throw new Error(`fake-firestore: コレクションのパスではありません: ${path}`);
	}
	return { type: 'collection', path, id: path.split('/').pop() as string };
}

let autoId = 0;

export function doc(parent: unknown, ...segments: string[]): DocRef {
	let path: string;
	if (parent && typeof parent === 'object' && (parent as CollectionRef).type === 'collection') {
		const col = parent as CollectionRef;
		const rest = segments.length > 0 ? segments : [`auto-${++autoId}`];
		path = joinPath([col.path, ...rest]);
	} else {
		path = joinPath(segments);
	}
	const parts = path.split('/');
	if (parts.length % 2 !== 0) {
		throw new Error(`fake-firestore: ドキュメントのパスではありません: ${path}`);
	}
	const id = parts[parts.length - 1];
	const colPath = parts.slice(0, -1).join('/');
	return {
		type: 'document',
		path,
		id,
		parent: { type: 'collection', path: colPath, id: parts[parts.length - 2] }
	};
}

// ==================== 値の複製 ====================

/** deleteField() の目印。updateDoc / setDoc(merge) でそのフィールドを消す */
const DELETE_FIELD = Symbol('deleteField');

export function deleteField(): unknown {
	return DELETE_FIELD;
}

/** undefined を取り除きながら複製する（ignoreUndefinedProperties: true と同じ） */
function cloneForWrite(value: unknown): unknown {
	if (value === DELETE_FIELD) return value;
	if (Array.isArray(value)) return value.map((v) => (v === undefined ? null : cloneForWrite(v)));
	if (value instanceof Date) return new Date(value.getTime());
	if (value && typeof value === 'object') {
		const out: Data = {};
		for (const [k, v] of Object.entries(value as Data)) {
			if (v !== undefined) out[k] = cloneForWrite(v);
		}
		return out;
	}
	return value;
}

function cloneForRead<T>(value: T): T {
	return structuredClone(value);
}

// ==================== スナップショット ====================

interface DocSnapshot {
	id: string;
	ref: DocRef;
	exists(): boolean;
	data(): Data | undefined;
	get(field: string): unknown;
}

function snapshot(ref: DocRef): DocSnapshot {
	const raw = store.get(ref.path);
	return {
		id: ref.id,
		ref,
		exists: () => raw !== undefined,
		data: () => (raw === undefined ? undefined : cloneForRead(raw)),
		get: (field: string) => (raw === undefined ? undefined : cloneForRead(getField(raw, field)))
	};
}

function getField(data: Data, field: string): unknown {
	let cur: unknown = data;
	for (const key of field.split('.')) {
		if (!cur || typeof cur !== 'object') return undefined;
		cur = (cur as Data)[key];
	}
	return cur;
}

// ==================== 読み取り ====================

export async function getDoc(ref: DocRef): Promise<DocSnapshot> {
	return snapshot(ref);
}

export function where(field: string, op: WhereOp, value: unknown): WhereConstraint {
	return { kind: 'where', field, op, value };
}

export function orderBy(field: string, direction: 'asc' | 'desc' = 'asc'): OrderByConstraint {
	return { kind: 'orderBy', field, direction };
}

export function limit(count: number): LimitConstraint {
	return { kind: 'limit', count };
}

export function query(col: CollectionRef | Query, ...constraints: Constraint[]): Query {
	if (col.type === 'query') {
		return {
			type: 'query',
			collection: col.collection,
			constraints: [...col.constraints, ...constraints]
		};
	}
	return { type: 'query', collection: col, constraints };
}

function compare(a: unknown, b: unknown): number {
	if (a === b) return 0;
	if (a === undefined || a === null) return -1;
	if (b === undefined || b === null) return 1;
	if (typeof a === 'number' && typeof b === 'number') return a - b;
	return String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0;
}

function matches(data: Data, w: WhereConstraint): boolean {
	const v = getField(data, w.field);
	switch (w.op) {
		case '==':
			return v === w.value;
		case '!=':
			return v !== undefined && v !== w.value;
		case '<':
			return v !== undefined && compare(v, w.value) < 0;
		case '<=':
			return v !== undefined && compare(v, w.value) <= 0;
		case '>':
			return v !== undefined && compare(v, w.value) > 0;
		case '>=':
			return v !== undefined && compare(v, w.value) >= 0;
		case 'in':
			return Array.isArray(w.value) && w.value.includes(v);
		case 'not-in':
			return Array.isArray(w.value) && v !== undefined && !w.value.includes(v);
		case 'array-contains':
			return Array.isArray(v) && v.includes(w.value);
	}
}

interface QuerySnapshot {
	docs: DocSnapshot[];
	size: number;
	empty: boolean;
	forEach(cb: (d: DocSnapshot) => void): void;
}

export async function getDocs(target: CollectionRef | Query): Promise<QuerySnapshot> {
	const col = target.type === 'query' ? target.collection : target;
	const constraints = target.type === 'query' ? target.constraints : [];
	const prefix = col.path + '/';

	let refs: DocRef[] = [];
	for (const path of store.keys()) {
		if (!path.startsWith(prefix)) continue;
		const rest = path.slice(prefix.length);
		if (rest.includes('/')) continue; // サブコレクションのドキュメントは含めない
		refs.push(doc(col, rest));
	}
	// 本物と同じく、並び順の指定が無ければドキュメントID順
	refs.sort((a, b) => compare(a.id, b.id));

	for (const c of constraints) {
		if (c.kind === 'where') refs = refs.filter((r) => matches(store.get(r.path) as Data, c));
	}
	const orders = constraints.filter((c): c is OrderByConstraint => c.kind === 'orderBy');
	if (orders.length > 0) {
		// orderBy したフィールドが無いドキュメントは、本物と同じく結果に含めない
		refs = refs.filter((r) =>
			orders.every((o) => getField(store.get(r.path) as Data, o.field) !== undefined)
		);
		refs.sort((a, b) => {
			for (const o of orders) {
				const diff = compare(
					getField(store.get(a.path) as Data, o.field),
					getField(store.get(b.path) as Data, o.field)
				);
				if (diff !== 0) return o.direction === 'desc' ? -diff : diff;
			}
			return compare(a.id, b.id);
		});
	}
	const lim = constraints.find((c): c is LimitConstraint => c.kind === 'limit');
	if (lim) refs = refs.slice(0, lim.count);

	const docs = refs.map(snapshot);
	return { docs, size: docs.length, empty: docs.length === 0, forEach: (cb) => docs.forEach(cb) };
}

// ==================== 書き込み ====================

function applySet(ref: DocRef, data: Data, options?: { merge?: boolean }): void {
	const value = cloneForWrite(data) as Data;
	const merged: Data =
		options?.merge && store.has(ref.path) ? { ...(store.get(ref.path) as Data), ...value } : value;
	for (const [k, v] of Object.entries(merged)) if (v === DELETE_FIELD) delete merged[k];
	store.set(ref.path, merged);
}

function applyUpdate(ref: DocRef, data: Data): void {
	const current = store.get(ref.path);
	if (current === undefined) {
		throw new Error(`fake-firestore: No document to update: ${ref.path}`);
	}
	const next = cloneForRead(current);
	for (const [field, v] of Object.entries(cloneForWrite(data) as Data)) {
		const keys = field.split('.');
		let cur = next;
		for (const k of keys.slice(0, -1)) {
			if (!cur[k] || typeof cur[k] !== 'object') cur[k] = {};
			cur = cur[k] as Data;
		}
		if (v === DELETE_FIELD) delete cur[keys[keys.length - 1]];
		else cur[keys[keys.length - 1]] = v;
	}
	store.set(ref.path, next);
}

export async function setDoc(
	ref: DocRef,
	data: Data,
	options?: { merge?: boolean }
): Promise<void> {
	applySet(ref, data, options);
}

export async function updateDoc(ref: DocRef, data: Data): Promise<void> {
	applyUpdate(ref, data);
}

export async function deleteDoc(ref: DocRef): Promise<void> {
	store.delete(ref.path);
}

/** バッチ：commit まで何も反映せず、commit で全部を反映する（途中で失敗したら何も反映しない） */
export function writeBatch() {
	const ops: (() => void)[] = [];
	let committed = false;
	const batch = {
		set(ref: DocRef, data: Data, options?: { merge?: boolean }) {
			ops.push(() => applySet(ref, data, options));
			return batch;
		},
		update(ref: DocRef, data: Data) {
			ops.push(() => applyUpdate(ref, data));
			return batch;
		},
		delete(ref: DocRef) {
			ops.push(() => store.delete(ref.path));
			return batch;
		},
		async commit() {
			if (committed) throw new Error('fake-firestore: このバッチは commit 済みです');
			committed = true;
			const backup = new Map(store);
			try {
				for (const op of ops) op();
			} catch (e) {
				store.clear();
				for (const [k, v] of backup) store.set(k, v);
				throw e;
			}
		}
	};
	return batch;
}
