import { createElement, Fragment } from 'react';
import { compDefine, compIconDefine } from '@wwf971/react-doc';
import { fileRemoteConfigPackage } from '../manage/manage-config.js';
import { FilesPortal } from './FilesPortal.jsx';
import { ManagePortal } from './ManagePortal.jsx';
import { SharedPortal } from './SharedPortal.jsx';

// The portals of a space of file-remote (../../type.yaml: portalList of file-remote.space;
// @react-doc/main/doc_page_impl_portal.md). Each draws the standard switcher in its own bar.

// a folder, open
const FilesPortalIcon = compIconDefine(createElement(Fragment, null,
	createElement('path', { d: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v1H3z' }),
	createElement('path', { d: 'M3 10h18l-1.5 8.2a1 1 0 0 1-1 .8H5.5a1 1 0 0 1-1-.8z' }),
));

// a machine and what it holds
const ManagePortalIcon = compIconDefine(createElement(Fragment, null,
	createElement('rect', { x: 3, y: 4, width: 18, height: 7, rx: 1.5 }),
	createElement('rect', { x: 3, y: 13, width: 18, height: 7, rx: 1.5 }),
	createElement('path', { d: 'M7 7.5h.01M7 16.5h.01' }),
));

// a folder handed on
const SharedPortalIcon = compIconDefine(createElement(Fragment, null,
	createElement('circle', { cx: 6, cy: 12, r: 2.5 }),
	createElement('circle', { cx: 18, cy: 6, r: 2.5 }),
	createElement('circle', { cx: 18, cy: 18, r: 2.5 }),
	createElement('path', { d: 'M8.2 10.9 15.8 7.1M8.2 13.1l7.6 3.8' }),
));

export const FileRemoteFilesPortalDefine = compDefine(FilesPortal, {
	placementList: ['portal'],
	expose: {
		meta: {
			label: 'File Remote: the portal Files',
			description: 'The drives of the account as a file manager, in the whole window: folders in tabs, bookmarks that nest, pictures, films, sound, pdf and text shown in the page, texts edited, copy, move, upload, download, public links of a folder.',
			isNotInDoc: true,
			configPackage: fileRemoteConfigPackage,
		},
		icon: FilesPortalIcon,
		portal: { deviceList: ['browser', 'desktop', 'mobile'], switcherPlace: 'own' },
	},
});

export const FileRemoteManagePortalDefine = compDefine(ManagePortal, {
	placementList: ['portal'],
	expose: {
		meta: {
			label: 'File Remote: the portal Manage',
			description: 'The local agents of the account (their state, the network places each knows), its drives (where each lies, read only or editable, direct mode) and its public links.',
			isNotInDoc: true,
			configPackage: fileRemoteConfigPackage,
		},
		icon: ManagePortalIcon,
		portal: { deviceList: ['browser', 'desktop'], switcherPlace: 'own' },
	},
});

export const FileRemoteSharedPortalDefine = compDefine(SharedPortal, {
	placementList: ['portal'],
	expose: {
		meta: {
			label: 'File Remote: the portal Shared',
			description: 'One folder of a drive as a public link opens it, for whoever holds the link: no account, read only.',
			isNotInDoc: true,
			configPackage: fileRemoteConfigPackage,
		},
		icon: SharedPortalIcon,
		portal: { deviceList: ['browser', 'desktop', 'mobile'], switcherPlace: 'own' },
	},
});
