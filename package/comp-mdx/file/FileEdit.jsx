import { observer } from 'mobx-react-lite';
import { PageModeSwitch, editModeListOf } from '@wwf971/react-comp-misc/mui/PageModeSwitch.jsx';

// View | Edit: whether things are read or changed where they are shown, a state with both its sides in
// sight (../../doc/files.md#edit-mode). Edit is greyed out, saying why, where nothing can be changed (a
// drive read only, a public link, Home).
export const EditSwitch = observer(function EditSwitch({ store, isIconOnly = false }) {
	const why = store.editWhy;
	const modeList = editModeListOf('Read: nothing of the access point is changed', 'Change things: make, upload, rename, move, delete, write').map((mode) => (mode.value === 'edit' && why ? { ...mode, disabledWhy: why } : mode));
	return <PageModeSwitch value={store.isEditing && !why ? 'edit' : 'view'} onChange={(next) => store.editingSet(next === 'edit')} label="Whether things are read or changed" modeList={modeList} isIconOnly={isIconOnly} />;
});
