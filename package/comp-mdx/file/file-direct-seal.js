// What a device needs to ask a share itself (its host, its account, its password), handed over sealed
// (@file-access-smb/doc/file-remote-direct.md#the-password-on-its-way). The device makes a pair of keys
// that never leaves this page, sends the public half with directAccessGet, and the agent at home seals
// the access for it: nothing on the way (the service, the table, the queue) can read it.
//
//   sealKeyMake()                    -> { publicKey (base64 of its spki), open(sealed) -> access }
//   sealed = { key, iv, data }       key: an AES-256 key sealed with RSA-OAEP (SHA-256); data: the json of
//                                    the access sealed with AES-GCM under that key and iv; each base64
//
// the same shape as agent/agent_direct.py seals. needs a secure context (https, or the page of an app).

const bytesOf = (base64) => Uint8Array.from(atob(String(base64 ?? '')), (char) => char.charCodeAt(0));
const base64Of = (buffer) => {
	let text = '';
	for (const byte of new Uint8Array(buffer)) text += String.fromCharCode(byte);
	return btoa(text);
};

export const SEAL_ALGORITHM = 'RSA-OAEP-256+A256GCM';

export async function sealKeyMake(subtle = globalThis.crypto?.subtle) {
	if (!subtle) throw new Error('this page has no crypto: direct mode needs a secure context');
	const pair = await subtle.generateKey({ name: 'RSA-OAEP', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, false, ['decrypt']);
	const publicKey = base64Of(await subtle.exportKey('spki', pair.publicKey));
	const open = async (sealed) => {
		const keyRaw = await subtle.decrypt({ name: 'RSA-OAEP' }, pair.privateKey, bytesOf(sealed?.key));
		const key = await subtle.importKey('raw', keyRaw, { name: 'AES-GCM' }, false, ['decrypt']);
		const plain = await subtle.decrypt({ name: 'AES-GCM', iv: bytesOf(sealed?.iv) }, key, bytesOf(sealed?.data));
		return JSON.parse(new TextDecoder().decode(plain));
	};
	return { publicKey, open };
}
