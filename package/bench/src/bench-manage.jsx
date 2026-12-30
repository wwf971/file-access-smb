import { useEffect, useState } from 'react';
import { fileApiBuild } from '@file-remote/comp-mdx/file/file-api.js';
import { transportMemoryBuild } from '@file-remote/comp-mdx/file/file-api-memory.js';
import { ManageStore } from '@file-remote/comp-mdx/manage/ManageStore.js';
import { ManageView } from '@file-remote/comp-mdx/manage/ManageView.jsx';

// The portal Manage drawn alone over the world kept in the memory of the page (?manage=1): what its looks
// are checked on. The panel of the public links of a folder is the package public-link's own, which only a
// doc page draws: a stand-in says so in its place (manage-standin/). The place of the portal is the hash.
const atGet = () => decodeURIComponent(window.location.hash.replace(/^#/, ''));

export function BenchManage({ world }) {
	const [store, storeSet] = useState(null);
	useEffect(() => {
		const made = new ManageStore({ api: fileApiBuild(transportMemoryBuild(world)) });
		window.benchManage = made;
		made.goSet((at) => { if (atGet() !== at) window.location.hash = at ? encodeURIComponent(at).replace(/%2F/g, '/').replace(/%3A/g, ':') : ''; else made.placeApply(at); });
		made.placeApply(atGet());
		void made.load();
		const onHash = () => made.placeApply(atGet());
		window.addEventListener('hashchange', onHash);
		storeSet(made);
		return () => window.removeEventListener('hashchange', onHash);
	}, [world]);
	if (!store) return null;
	return <ManageView store={store} />;
}
