/**
 * Messages to Bao that aren't finished: written to IndexedDB the moment they are sent and removed
 * once their outcome is known, so closing the app loses nothing. The page (`messages.svelte.ts`)
 * and the service worker both send from here. Sending is safe to repeat: the server knows a message
 * by its `id` and never runs it twice.
 */
import { Refused, sendTurn } from './agent.ts';

export interface Message {
	id: string;
	/** Whose message it is; nobody else signed in on this device sends it. */
	user: number;
	/** The log date. */
	scope: string;
	text: string;
	photos: Blob[];
	/** One opening of Bao's sheet. `thread_id` is its thread, once the server has made one. */
	conversation: string;
	thread_id: number | null;
	created_at: number;
	/** The server has it, and finishes it whatever happens here. */
	delivered: boolean;
	/** Why the server said no. Sent again only when asked to. */
	refused: string | null;
}

const NAME = 'bao-outbox';
const STORE = 'messages';
let database: Promise<IDBDatabase> | undefined;

function connect(): Promise<IDBDatabase> {
	return (database ??= new Promise<IDBDatabase>((resolve, reject) => {
		const req = indexedDB.open(NAME, 1);
		req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
		req.onsuccess = () => resolve(req.result);
		req.onerror = () => reject(req.error);
	}).catch((err) => {
		database = undefined;
		throw err;
	}));
}

/** One transaction over the stored messages. Transactions run in the order they are asked for. */
async function change(run: (store: IDBObjectStore, all: Message[]) => void): Promise<Message[]> {
	const tx = (await connect()).transaction(STORE, 'readwrite');
	const store = tx.objectStore(STORE);
	const req = store.getAll() as IDBRequest<Message[]>;
	req.onsuccess = () => run(store, req.result);
	return new Promise((resolve, reject) => {
		tx.oncomplete = () => resolve(req.result);
		tx.onabort = () => reject(tx.error);
	});
}

/** The person's messages, oldest first. */
export async function stored(user: number): Promise<Message[]> {
	const all = await change(() => {});
	return all.filter((m) => m.user === user).sort((a, b) => a.created_at - b.created_at);
}

export async function save(message: Message): Promise<void> {
	await change((store) => store.put(message));
}

export async function forget(id: string): Promise<void> {
	await change((store) => store.delete(id));
}

/** The server has the message: note it, and give its thread to those waiting behind it in the same conversation. */
export async function delivered(message: Message, threadId: number): Promise<void> {
	await change((store, all) => {
		for (const m of all) {
			if (m.id === message.id) store.put({ ...m, delivered: true, thread_id: threadId });
			else if (m.conversation === message.conversation && m.thread_id === null) store.put({ ...m, thread_id: threadId });
		}
	});
}

/**
 * Run `work` while no other tab or the service worker sends. It only saves sending twice, so after
 * `patience` ms (a tab the phone froze can hold on for long) it goes ahead anyway.
 */
export async function alone(work: () => Promise<void>, patience: number): Promise<void> {
	if (!navigator.locks) return work();
	let started = false;
	const run = () => {
		started = true;
		return work();
	};
	try {
		await navigator.locks.request(NAME, { signal: AbortSignal.timeout(patience) }, run);
	} catch (err) {
		if (started) throw err;
		await run();
	}
}

/** Ask the browser to wake the service worker to send what is left, even once the app is closed (Chrome and Android). */
export async function sendInBackground(): Promise<void> {
	const registration = (await navigator.serviceWorker?.ready) as
		| (ServiceWorkerRegistration & { sync?: { register(tag: string): Promise<void> } })
		| undefined;
	await registration?.sync?.register(NAME);
}

/** The service worker's part: send every message that hasn't reached the server. Throws when it can't, so the browser tries again. */
export async function sendStored(): Promise<void> {
	const isUnsent = (m: Message) => !m.delivered && !m.refused;
	if (!(await change(() => {})).some(isUnsent)) return;
	const res = await fetch('/api/me', { credentials: 'same-origin' });
	if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
	const { id: user } = (await res.json()) as { id: number };
	const unsent = async () => (await stored(user)).filter(isUnsent);
	await alone(async () => {
		for (;;) {
			const [message, ...rest] = await unsent();
			if (!message) return;
			try {
				for await (const event of sendTurn(message)) {
					if (event.type !== 'turn') continue;
					await delivered(message, event.thread_id);
					// The server finishes alone; only a reply to this one has to wait for it.
					if (!rest.some((m) => m.conversation === message.conversation)) break;
				}
			} catch (err) {
				if (!(err instanceof Refused)) throw err;
				await save({ ...message, refused: err.message });
			}
		}
	}, 30_000);
}

export const SYNC_TAG = NAME;
