/**
 * Tell the user's other open tabs that their account changed (e.g. a new profile photo),
 * so they reload their data instead of showing the old navbar until a full page reload.
 */

const CHANNEL = 'bookshelf-account';

function openChannel(): BroadcastChannel | null {
	return typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(CHANNEL);
}

export function announceAccountChange(): void {
	const channel = openChannel();
	if (!channel) return;
	channel.postMessage('changed');
	channel.close();
}

/** Call `listener` when another tab announces a change; returns the unsubscribe function. */
export function onAccountChange(listener: () => void): () => void {
	const channel = openChannel();
	if (!channel) return () => {};
	channel.onmessage = () => listener();
	return () => channel.close();
}
