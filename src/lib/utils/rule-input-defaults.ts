/**
 * ルール入力の、最初から入っているルール
 *
 * 個人事業主によくある取引だけを入れている（取引先の名前など個人の情報は入れない）。
 * 自分の取引に合わせたルールは、仕訳帳の入力欄の「ルール」から追加する（Firestore の設定 inputRules に保存）。
 *
 * 貸方は「事業主借」（個人のお金・カードで払った）を基本にしている。
 */
import type { InputRule } from './rule-input';

const TRAVEL_PARTS: Record<string, [string, string]> = {
	高速: ['旅費交通費', '高速道路代'],
	etc: ['旅費交通費', '高速道路代'],
	宿泊: ['旅費交通費', '宿泊費'],
	ホテル: ['旅費交通費', '宿泊費'],
	充電: ['旅費交通費', '充電代'],
	ガソリン: ['旅費交通費', 'ガソリン代'],
	駐車: ['旅費交通費', '駐車場代'],
	新幹線: ['旅費交通費', '新幹線代'],
	在来線: ['旅費交通費', '在来線代'],
	電車: ['旅費交通費', '電車代'],
	バス: ['旅費交通費', 'バス代'],
	飛行機: ['旅費交通費', '飛行機代'],
	タクシー: ['旅費交通費', 'タクシー代']
};

export const DEFAULT_INPUT_RULES: InputRule[] = [
	{
		id: 'builtin-trip',
		name: '出張（内訳ごと）',
		keywords: ['出張'],
		debit: '旅費交通費',
		credit: '事業主借',
		description: '出張費用（{内訳}）',
		evidence: true,
		parts: TRAVEL_PARTS,
		note: '「出張 高速 3200 宿泊 9800」のように、内訳の直後に金額を書くと行を分けます。'
	},
	{
		id: 'builtin-train',
		name: '電車・バス',
		keywords: ['在来線', '電車', 'モノレール', 'バス', '地下鉄'],
		debit: '旅費交通費',
		credit: '事業主借',
		description: '電車・バス代'
	},
	{
		id: 'builtin-shinkansen',
		name: '新幹線',
		keywords: ['新幹線'],
		debit: '旅費交通費',
		credit: '事業主借',
		description: '新幹線代',
		evidence: true
	},
	{
		id: 'builtin-flight',
		name: '飛行機',
		keywords: ['飛行機', '航空券'],
		debit: '旅費交通費',
		credit: '事業主借',
		description: '飛行機代',
		evidence: true
	},
	{
		id: 'builtin-taxi',
		name: 'タクシー',
		keywords: ['タクシー'],
		debit: '旅費交通費',
		credit: '事業主借',
		description: 'タクシー代',
		evidence: true
	},
	{
		id: 'builtin-highway',
		name: '高速道路',
		keywords: ['etc', '高速'],
		debit: '旅費交通費',
		credit: '事業主借',
		description: '高速道路代',
		evidence: true
	},
	{
		id: 'builtin-charge',
		name: '充電・ガソリン',
		keywords: ['充電', 'ガソリン', '給油'],
		debit: '旅費交通費',
		credit: '事業主借',
		description: '充電・ガソリン代',
		evidence: true,
		note: '私用と兼ねている車なら、事業で使った割合の金額にしてください。'
	},
	{
		id: 'builtin-parking',
		name: '駐車場',
		keywords: ['駐車'],
		debit: '旅費交通費',
		credit: '事業主借',
		description: '駐車場代',
		evidence: true
	},
	{
		id: 'builtin-hotel',
		name: '宿泊',
		keywords: ['宿泊', 'ホテル'],
		debit: '旅費交通費',
		credit: '事業主借',
		description: '宿泊費',
		evidence: true
	},
	{
		id: 'builtin-supplies',
		name: '消耗品',
		keywords: ['消耗品', '文房具', '備品'],
		debit: '消耗品費',
		credit: '事業主借',
		description: '消耗品',
		evidence: true,
		note: '10万円以上のものは固定資産台帳に登録してください。'
	},
	{
		id: 'builtin-books',
		name: '書籍',
		keywords: ['書籍', '本代', '雑誌'],
		debit: '新聞図書費',
		credit: '事業主借',
		description: '書籍代',
		evidence: true
	},
	{
		id: 'builtin-training',
		name: '研修・セミナー',
		keywords: ['研修', 'セミナー', '講座'],
		debit: '研修費',
		credit: '事業主借',
		description: '研修費',
		evidence: true,
		note: '仕事との関係が分かるよう、摘要に内容を書いておくと安心です。'
	},
	{
		id: 'builtin-subscription',
		name: 'AI・サブスク',
		keywords: ['ai', 'サブスク', 'サーバー', 'ドメイン'],
		debit: '通信費',
		credit: '事業主借',
		description: 'サービス利用料',
		evidence: true,
		note: '本業や私用と兼ねているなら、使っている割合の金額にしてください。'
	},
	{
		id: 'builtin-entertainment',
		name: '会食・手土産',
		keywords: ['会食', '手土産', '交際'],
		debit: '接待交際費',
		credit: '事業主借',
		description: '会食・手土産',
		evidence: true,
		note: '相手と目的を摘要に書いてください（例：打ち合わせ）。'
	},
	{
		id: 'builtin-meeting',
		name: '打ち合わせ（カフェ）',
		keywords: ['打ち合わせ', 'カフェ'],
		debit: '会議費',
		credit: '事業主借',
		description: '打ち合わせ',
		evidence: true
	},
	{
		id: 'builtin-fee',
		name: '振込手数料',
		keywords: ['振込手数料', '手数料'],
		debit: '支払手数料',
		credit: '事業主借',
		description: '振込手数料'
	},
	{
		id: 'builtin-advance',
		name: '立替',
		keywords: ['立替'],
		debit: '立替金',
		credit: '事業主借',
		description: '立替（取引先の代わりに購入）',
		evidence: true,
		note: '取引先に精算してもらう分です。経費にはなりません。'
	},
	{
		id: 'builtin-interest',
		name: '預金利息',
		keywords: ['利息'],
		debit: '普通預金',
		credit: '事業主借',
		description: '預金利息の入金',
		note: '預金の利息は事業の収入ではない（利子所得）ので、事業主借にしています。'
	},
	{
		id: 'builtin-withdraw',
		name: '生活費の引き出し',
		keywords: ['生活費', '引き出し'],
		debit: '事業主貸',
		credit: '普通預金',
		description: '生活費引き出し'
	}
].map((r) => ({ ...r, builtIn: true }));
