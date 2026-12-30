// The link api of the package public-link (@react-doc/package/public-link/doc/README.md#the-contract)
// over the links of ONE folder of a drive: what its panel and its dialogs ask. A link read here
// carries its key ({serviceId}.{token}): what the address of the portal Shared holds.
//
//   folderLinkApiBuild({ api, driveId, path, keyAdd, onChange })
//     api        fileApiBuild(…) of ../file/file-api.js
//     keyAdd     (link) -> the link with its key (ManageStore.linkKeyAdd)
//     onChange   () -> void, after a link was issued, changed, revoked or forgotten: whoever lists
//                the links of the space reads them again
//
// Pure: tested with a made-up api (manage-link.test.js).

import { LINK_PERMISSION_DEEP, LINK_PERMISSION_READ } from '../file/file-format.js';

// read always; the folders below it too when that is asked
const permissionListOf = (permissionList) => [LINK_PERMISSION_READ, ...((permissionList ?? []).includes(LINK_PERMISSION_DEEP) ? [LINK_PERMISSION_DEEP] : [])];

export function folderLinkApiBuild({ api, driveId, path, keyAdd = async (link) => link, onChange = () => {} }) {
	const one = async (result) => {
		if (result.code !== 0) return result;
		onChange();
		return { ...result, data: await keyAdd(result.data?.link ?? result.data) };
	};
	return {
		list: async () => {
			const result = await api.linkList({ driveId, path });
			if (result.code !== 0) return result;
			return { ...result, data: { ...result.data, linkList: await Promise.all((result.data?.linkList ?? []).map(keyAdd)) } };
		},
		create: async ({ expire, note, permissionList }) => one(await api.linkCreate(driveId, path, { expire, note, permissionList: permissionListOf(permissionList) })),
		set: async ({ linkId, expire, note, permissionList }) => one(await api.linkSet(driveId, linkId, { expire, note, permissionList: permissionList ? permissionListOf(permissionList) : undefined })),
		revoke: async ({ linkId }) => one(await api.linkRevoke(driveId, linkId)),
		remove: async ({ linkId }) => {
			const result = await api.linkRemove(driveId, linkId);
			if (result.code !== 0) return result;
			onChange();
			return { ...result, data: { linkId } };
		},
	};
}
