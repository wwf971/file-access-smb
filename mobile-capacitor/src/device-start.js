import { fileApiBuild, transportAccountBuild } from '@file-remote/comp-mdx/file/file-api.js';
import { TEMPLATE_NAME } from '@file-remote/comp-mdx/file/file-format.js';
import { OWNER_ANYONE } from '@file-remote/comp-mdx/file/file-keep.js';
import { spaceEnsure } from '@capacitor-common/auth/device-space.js';

// How the app starts, as far as it is no drawing (FileDevice.jsx draws it; ../doc/mobile-capacitor.md
// #how-the-app-starts): NOTHING IS ASKED BEFORE THE DESK IS THERE. The api of the account is made without a
// request; the space of the account is looked for by the first request that needs it, once, and every
// request waits for that. Pure of React and of the build: tested by direct/device-start.test.js.
//
//   accountApiBuild({ authStore, serviceStore, account, policy, appName, where }) -> the api (file-api.js)
//     authStore      who is signed in (capacitor-common: DeviceAuthStore)
//     serviceStore   the backend service subsystem as that account (capacitor-common: deviceServiceStoreCreate)
//     account        { isAsked }: whether the backend asks for an account, as it is known now
//                    (true | false | null: not known yet)
//     policy         the sign-up policy that gives the role of the product
//     appName, where the app's name, and where an account is given it: said to an account that is refused
//   ownerOf(authStore, account) -> whose drives the phone keeps (FileStore.open): who is signed in; ''
//     where nobody is; OWNER_ANYONE where nobody signs in at all

const CODE_NOT_ALLOWED = -8;
const CODE_SIGN_IN = -7;
export const REASON_ACCOUNT_NOT_ALLOWED = 'accountNotAllowed';

export function accountApiBuild({ authStore, serviceStore, account, policy, appName, where = '' }) {
	const spaceStore = {
		...serviceStore,
		// the instance of the template, made the first time; an account refused one takes the sign-up policy
		// of the product once (spaceEnsure). nobody signed in: answered so at once, without the service,
		// until somebody is, or the backend turned out to sign nobody in
		instanceOfTemplateEnsure: async (templateName) => {
			if (!authStore.isSignedIn && account.isAsked !== false) return { code: CODE_SIGN_IN, message: 'nobody is signed in', data: null };
			const ensured = await spaceEnsure({ authStore, serviceStore, templateName, policy });
			if (ensured.code !== CODE_NOT_ALLOWED || !authStore.isSignedIn) return ensured;
			// said in the place of the drives: who is refused, why, and where an account is given the app
			const why = ensured.message ? `: ${ensured.message}` : '';
			const how = where ? ` An account is given it by registering at ${where}, or by whoever runs it.` : '';
			return { ...ensured, message: `The account ${authStore.name} may not use ${appName}${why}.${how}`, data: { ...(ensured.data ?? {}), reason: REASON_ACCOUNT_NOT_ALLOWED } };
		},
	};
	return fileApiBuild(transportAccountBuild({ serviceStore: spaceStore, templateName: TEMPLATE_NAME }));
}

export function ownerOf(authStore, account) {
	if (!authStore) return OWNER_ANYONE;
	if (authStore.isSignedIn) return String(authStore.identity?.subject ?? '');
	return account?.isAsked === false ? OWNER_ANYONE : '';
}
