import type { Turn } from './types.ts';

export type AgentEvent =
	| { type: 'turn'; turn_id: number; thread_id: number }
	| { type: 'text'; delta: string }
	| { type: 'tool'; name: string }
	| { type: 'changed'; touched: string[] }
	| { type: 'done'; turn: Turn; touched: string[] }
	| { type: 'error'; message: string };

export const TOOL_LABEL: Record<string, string> = {
	search_foods: 'Searching foods',
	get_entries: 'Reading your log',
	log_entries: 'Logging',
	update_entries: 'Updating entries',
	delete_entries: 'Removing entries',
	save_food: 'Saving food',
	delete_food: 'Deleting food'
};

/** The server won't take this message as it is; sending it again by itself won't help. */
export class Refused extends Error {}

/**
 * POST a message to the assistant and yield its server-sent events, `turn` first: from then on the
 * server has the message and finishes it, whatever happens to this connection. Throws `Refused` when
 * the server says no, and any other error when it can't be known whether the message arrived.
 */
export async function* sendTurn(
	message: { id: string; scope: string; text: string; photos: Blob[]; thread_id: number | null },
	signal?: AbortSignal
): AsyncGenerator<AgentEvent> {
	const form = new FormData();
	form.set('client_id', message.id);
	form.set('scope', message.scope);
	form.set('text', message.text);
	if (message.thread_id != null) form.set('thread_id', String(message.thread_id));
	for (const photo of message.photos) form.append('photos', photo, 'photo.jpg');
	const res = await fetch('/api/agent/turns', {
		method: 'POST',
		body: form,
		headers: { 'X-Warren': '1' },
		credentials: 'same-origin',
		signal,
		// Words go out even if the app closes this instant. Browsers allow that only for small requests.
		keepalive: !message.photos.length && message.text.length < 10_000
	});
	if (!res.ok || !res.body) {
		const detail = await res.json().then(
			(body) => (typeof body?.detail === 'string' ? (body.detail as string) : null),
			() => null
		);
		// Signed out, too many requests, or a proxy answering while the server restarts: later may work.
		const later = [401, 408, 429].includes(res.status) || (res.status >= 500 && !detail);
		const reason = detail ?? `${res.status} ${res.statusText}`;
		throw later ? new Error(reason) : new Refused(reason);
	}
	const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
	let buffer = '';
	let arrived = false;
	try {
		for (;;) {
			const { value, done } = await reader.read();
			if (done) break;
			buffer += value;
			let idx;
			while ((idx = buffer.indexOf('\n\n')) >= 0) {
				const chunk = buffer.slice(0, idx);
				buffer = buffer.slice(idx + 2);
				const data = chunk
					.split('\n')
					.filter((l) => l.startsWith('data:'))
					.map((l) => l.slice(5).trimStart())
					.join('\n');
				if (!data) continue;
				const event = JSON.parse(data) as AgentEvent;
				if (event.type === 'turn') arrived = true;
				else if (event.type === 'error' && !arrived) throw new Refused(event.message);
				yield event;
			}
		}
	} finally {
		reader.cancel().catch(() => {});
	}
	if (!arrived) throw new Error('Connection lost');
}
