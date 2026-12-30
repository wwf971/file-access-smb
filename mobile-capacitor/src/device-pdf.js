// The library that reads a pdf (pdf.js), for the host of the app: the web view of Android shows no pdf
// by itself, so the viewer of the portal Files draws its pages with this. Loaded when the first pdf is
// opened, its worker bundled with the app (nothing is fetched from elsewhere). Its legacy build: the
// web view of a phone may be years older than what the plain build of pdf.js asks of a browser (on a
// Chromium 133 it fails with "toHex is not a function").
let loading = null;

export function pdfLoad() {
	if (!loading) {
		loading = Promise.all([import('pdfjs-dist/legacy/build/pdf.mjs'), import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')]).then(([pdfjs, worker]) => {
			pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
			return pdfjs;
		}, (error) => {
			loading = null;
			throw error;
		});
	}
	return loading;
}
