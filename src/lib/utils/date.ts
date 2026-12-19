/**
 * 端末のローカルタイムゾーンで YYYY-MM-DD を返す
 *
 * `new Date().toISOString().slice(0, 10)` は UTC 基準のため、
 * 日本時間 0:00〜8:59 には前日の日付になってしまう。日付入力の既定値には必ずこちらを使う。
 */
export function localDateString(date: Date = new Date()): string {
	const y = date.getFullYear();
	const m = String(date.getMonth() + 1).padStart(2, '0');
	const d = String(date.getDate()).padStart(2, '0');
	return `${y}-${m}-${d}`;
}
