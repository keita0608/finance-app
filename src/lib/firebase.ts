import { initializeApp, getApps } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { getFirestore, initializeFirestore, type Firestore } from 'firebase/firestore';
import { getStorage } from 'firebase/storage';

const firebaseConfig = {
	apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
	authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
	projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
	storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
	messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
	appId: import.meta.env.VITE_FIREBASE_APP_ID
};

const isFirstInit = getApps().length === 0;
const app = isFirstInit ? initializeApp(firebaseConfig) : getApps()[0];

export const auth = getAuth(app);

/**
 * Firestore は既定で undefined を含むドキュメントの書き込みを拒否する。
 * 任意項目（memo, address, businessRatioEnabled など）が未設定のレコードを
 * 復元・登録できるよう、undefined のフィールドは無視して書き込む。
 */
export const firestore: Firestore = isFirstInit
	? initializeFirestore(app, { ignoreUndefinedProperties: true })
	: getFirestore(app);

export const storage = getStorage(app);
