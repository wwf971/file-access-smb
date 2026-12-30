// How much is asked of the service at once, and what is asked again. A deployment runs only so many
// functions at a time (an account of AWS may be held to ten, for all it runs), and one request of this page
// takes two of them for as long as the agent at home works on it: what comes when there is no room is turned
// away, though nothing is wrong with it. So a page asks a few things at a time, and a READ that was turned
// away is asked again a moment later. A change is never sent twice: an answer that did not come does not say
// that nothing was done.
//
//   const gate = callGateBuild({ countMax, backgroundMax, retryMsList, wait })
//   gate(api, fn) -> Promise<the answer of fn()>
//
//   countMax        requests on their way at once
//   backgroundMax   of them, those nobody waits for (small pictures, how many things a folder holds): a file
//                   that is opened always finds a way past them
//
// Pure: file-gate.test.js.

export const GATE_COUNT_MAX = 4;
export const GATE_BACKGROUND_MAX = 2;
const RETRY_MS_LIST = [350, 900, 2000];

const BACKGROUND_LIST = ['thumbGet', 'dirCount'];
const READ_LIST = [
	'spaceGet', 'dirList', 'entryGet', 'dirCount', 'fileUrlGet', 'thumbGet', 'textGet', 'fileSearch',
	'jobGet', 'jobList', 'bookmarkGet', 'linkList', 'linkGet',
];
// what a platform answers when it had no room for a request (the driver says the status: data.httpStatus)
const HTTP_STATUS_NO_ROOM_LIST = [429, 502, 503, 504];

export function answerIsNoRoom(result) {
	return HTTP_STATUS_NO_ROOM_LIST.includes(result?.data?.httpStatus) || (result?.code === -4 && result?.data?.reason === 'providerUnreachable');
}

export function callGateBuild({ countMax = GATE_COUNT_MAX, backgroundMax = GATE_BACKGROUND_MAX, retryMsList = RETRY_MS_LIST, wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); }) } = {}) {
	const waitingList = [];
	let count = 0;
	let backgroundCount = 0;
	const next = () => {
		while (count < countMax) {
			// what somebody waits for goes first
			let index = waitingList.findIndex((one) => !one.isBackground);
			if (index < 0) index = backgroundCount < backgroundMax ? 0 : -1;
			const one = index < 0 ? undefined : waitingList.splice(index, 1)[0];
			if (!one) return;
			count += 1;
			if (one.isBackground) backgroundCount += 1;
			one.go();
		}
	};
	const once = async (isBackground, fn) => {
		await new Promise((resolve) => { waitingList.push({ isBackground, go: resolve }); next(); });
		try {
			return await fn();
		} finally {
			count -= 1;
			if (isBackground) backgroundCount -= 1;
			next();
		}
	};
	return async (api, fn) => {
		const isBackground = BACKGROUND_LIST.includes(api);
		const tryCount = READ_LIST.includes(api) ? retryMsList.length : 0;
		for (let index = 0; ; index += 1) {
			const result = await once(isBackground, fn);
			if (index >= tryCount || !answerIsNoRoom(result)) return result;
			// its place is given to another while it waits; not all of a page's come back at the same moment
			await wait(retryMsList[index] * (0.8 + Math.random() * 0.4));
		}
	};
}
