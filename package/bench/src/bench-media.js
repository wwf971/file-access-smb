// Pictures and sound a browser can make by itself, for the sample world of the bench: drawn on a canvas,
// or computed, so the bench needs no file of its own. -> nodes for file-api-memory.js (nodeFile)

import { nodeFile } from '@file-remote/comp-mdx/file/file-api-memory.js';

const DAY = 86400000;

function pictureBlob(index, type, width = 960, height = 640) {
	return new Promise((resolve) => {
		const canvas = document.createElement('canvas');
		canvas.width = width;
		canvas.height = height;
		const context = canvas.getContext('2d');
		const hue = (index * 67) % 360;
		const gradient = context.createLinearGradient(0, 0, width, height);
		gradient.addColorStop(0, `hsl(${hue} 70% 62%)`);
		gradient.addColorStop(1, `hsl(${(hue + 80) % 360} 65% 32%)`);
		context.fillStyle = gradient;
		context.fillRect(0, 0, width, height);
		context.fillStyle = 'rgba(255,255,255,0.22)';
		for (let ring = 0; ring < 6; ring += 1) {
			context.beginPath();
			context.arc(width * (0.2 + 0.13 * ring), height * (0.3 + 0.08 * ((ring * index) % 5)), 40 + ring * 22, 0, Math.PI * 2);
			context.fill();
		}
		context.fillStyle = '#fff';
		context.font = '600 96px sans-serif';
		context.fillText(String(index + 1), 48, height - 56);
		canvas.toBlob((blob) => resolve(blob), type, 0.85);
	});
}

// a second of a tone, as a wav file
function toneBlob(hertz = 440, second = 2, rate = 22050) {
	const count = rate * second;
	const buffer = new ArrayBuffer(44 + count * 2);
	const view = new DataView(buffer);
	const text = (at, value) => { for (let index = 0; index < value.length; index += 1) view.setUint8(at + index, value.charCodeAt(index)); };
	text(0, 'RIFF'); view.setUint32(4, 36 + count * 2, true); text(8, 'WAVE'); text(12, 'fmt ');
	view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true); view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
	text(36, 'data'); view.setUint32(40, count * 2, true);
	for (let index = 0; index < count; index += 1) view.setInt16(44 + index * 2, Math.sin(index / rate * hertz * 2 * Math.PI) * 9000 * Math.min(1, (count - index) / 4000), true);
	return new Blob([buffer], { type: 'audio/wav' });
}

// a short film of a canvas, where the browser records one (else none)
async function filmBlob() {
	try {
		const canvas = document.createElement('canvas');
		canvas.width = 320;
		canvas.height = 180;
		const context = canvas.getContext('2d');
		const stream = canvas.captureStream(15);
		const type = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find((one) => MediaRecorder.isTypeSupported(one));
		if (!type) return null;
		const recorder = new MediaRecorder(stream, { mimeType: type });
		const partList = [];
		recorder.ondataavailable = (event) => { if (event.data.size) partList.push(event.data); };
		const ended = new Promise((resolve) => { recorder.onstop = resolve; });
		recorder.start();
		for (let frame = 0; frame < 24; frame += 1) {
			context.fillStyle = `hsl(${frame * 15} 60% 40%)`;
			context.fillRect(0, 0, 320, 180);
			context.fillStyle = '#fff';
			context.font = '600 48px sans-serif';
			context.fillText(`frame ${frame}`, 40, 100);
			await new Promise((resolve) => { setTimeout(resolve, 60); });
		}
		recorder.stop();
		await Promise.race([ended, new Promise((resolve) => { setTimeout(resolve, 1500); })]);
		return partList.length ? new Blob(partList, { type: 'video/webm' }) : null;
	} catch {
		return null;
	}
}

export async function mediaListMake(now = Date.now()) {
	const t0 = now - 20 * DAY;
	const list = [];
	for (let index = 0; index < 7; index += 1) {
		const isPng = index % 3 === 0;
		const blob = await pictureBlob(index, isPng ? 'image/png' : 'image/jpeg');
		list.push(nodeFile(`IMG_${String(2040 + index)}.${isPng ? 'png' : 'jpg'}`, blob, { mtimeMs: t0 + index * DAY, type: blob.type }));
	}
	list.push(nodeFile('tone.wav', toneBlob(), { mtimeMs: t0 + 9 * DAY, type: 'audio/wav' }));
	const film = await filmBlob();
	if (film) list.push(nodeFile('clip.webm', film, { mtimeMs: t0 + 10 * DAY, type: 'video/webm' }));
	return list;
}
