// The config of the package (../../doc/README.md#config): one group of the package-level config of
// the page (@react-doc/main/doc_page_impl_config.md#package-level-config), carried by the portals
// (expose.meta.configPackage).
//
//   config:
//     packageConfig:
//       file-remote:
//         SharedUrl: https://shared.example/

import { PACKAGE_NAME } from '../file/file-format.js';

export const fileRemoteConfigPackage = Object.freeze({
	name: PACKAGE_NAME,
	label: 'file-remote',
	description: 'Where whoever holds a public link of a folder is sent.',
	configDefineList: Object.freeze([
		{
			key: 'SharedUrl', type: 'string', valueDefault: '',
			description: 'The address of the page a public link of a folder opens (the portal Shared of a page of this package): a link is this address with ?link={key}. Empty: the portal Shared of this page itself, so one page works alone; a page whose portal Files stands behind a sign-in names the address of a second placement of it that shows the portal Shared to anybody.',
		},
	]),
});

export function preferenceGet(packageConfig) {
	return { SharedUrl: typeof packageConfig?.SharedUrl === 'string' ? packageConfig.SharedUrl.trim() : '' };
}
