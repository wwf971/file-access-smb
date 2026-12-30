import { observer } from 'mobx-react-lite'
import { KeyValues, MessageBar, SpinningCircle } from '@wwf971/react-comp-misc'
import {
  fapSmbInternalTimeStore,
  STORAGE_LAYOUT_ITEMS,
} from '../store/fapSmbInternalTimeStore'

const FapSmbInternalTimeConfigPanel = observer(() => {
  const item = fapSmbInternalTimeStore.selectedItem
  const draft = fapSmbInternalTimeStore.selectedConfigDraft
  const messageState = fapSmbInternalTimeStore.selectedMessageState
  if (!item || !draft) {
    return <div className="panel-title">No FAP SMB internal time selected</div>
  }
  const isLocked = fapSmbInternalTimeStore.isSaving || fapSmbInternalTimeStore.isDeleting
  const isDeleteConfirmVisible = fapSmbInternalTimeStore.deleteConfirmTypeById[item.fileAccessPointId] === 'accessPoint'

  const runRequest = async (requestAction: () => Promise<{ code: number, message: string }>) => {
    fapSmbInternalTimeStore.setMessageState(item.fileAccessPointId, {
      status: 'loading',
      messageText: 'working',
    })
    const result = await requestAction()
    fapSmbInternalTimeStore.setMessageState(item.fileAccessPointId, {
      status: result.code === 0 ? 'success' : 'error',
      messageText: result.message,
    })
  }

  return (
    <div className={`panel-root internal-time-panel-root ${isLocked ? 'panel-locked' : ''}`}>
      <div className="panel-title">SMB Internal Time Config</div>
      <MessageBar
        data={{ messageState, idleText: 'ready' }}
        config={{ heightSize: 'sm', isOneLine: false }}
        onEvent={(eventType) => {
          if (eventType === 'dismissMessageRequest') {
            fapSmbInternalTimeStore.setMessageState(item.fileAccessPointId, {
              status: 'idle',
              messageText: '',
            })
          }
        }}
      />
      <div className="internal-time-section">
        <div className="internal-time-section-title">Identity</div>
        <KeyValues
          data={{
            rows: [
              { key: 'fileAccessPointId', value: item.fileAccessPointId },
              { key: 'fileAccessPointType', value: item.fileAccessPointType },
              { key: 'fileTableName', value: item.fileTableName },
            ],
          }}
          config={{ isEditable: false }}
        />
        <div className="internal-time-field-grid">
          <label className="internal-time-field">
            <span className="internal-time-field-label">Name</span>
            <input
              className="text-input"
              value={draft.name}
              disabled={isLocked}
              onChange={(event) => fapSmbInternalTimeStore.setConfigField('name', event.target.value)}
            />
          </label>
          <label className="internal-time-field">
            <span className="internal-time-field-label">SMB root folder</span>
            <input
              className="text-input"
              value={draft.pathRoot}
              disabled={isLocked}
              onChange={(event) => fapSmbInternalTimeStore.setConfigField('pathRoot', event.target.value)}
            />
          </label>
        </div>
      </div>
      <div className="internal-time-section">
        <div className="internal-time-section-title">Storage target</div>
        <div className="panel-row">
          <button
            type="button"
            className={`mini-btn ${draft.externalRefMode === 'id' ? 'mode-btn-active' : ''}`}
            disabled={isLocked}
            onClick={() => fapSmbInternalTimeStore.setConfigField('externalRefMode', 'id')}
          >
            SMB external id
          </button>
          <button
            type="button"
            className={`mini-btn ${draft.externalRefMode === 'name' ? 'mode-btn-active' : ''}`}
            disabled={isLocked}
            onClick={() => fapSmbInternalTimeStore.setConfigField('externalRefMode', 'name')}
          >
            SMB external name
          </button>
        </div>
        <input
          className="text-input"
          value={draft.externalRefValue}
          disabled={isLocked}
          onChange={(event) => fapSmbInternalTimeStore.setConfigField('externalRefValue', event.target.value)}
        />
      </div>
      <div className="internal-time-section">
        <div className="internal-time-section-title">Folder layout for new files</div>
        <div className="internal-time-layout-list">
          {STORAGE_LAYOUT_ITEMS.map((layout) => (
            <button
              key={layout.id}
              type="button"
              className={`internal-time-layout-item ${draft.storageLayout === layout.id ? 'is-selected' : ''}`}
              disabled={isLocked}
              onClick={() => fapSmbInternalTimeStore.setConfigField('storageLayout', layout.id)}
            >
              <span className="internal-time-layout-label">{layout.label}</span>
              <span className="internal-time-layout-example">{layout.example}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="internal-time-section">
        <div className="internal-time-section-title">Additional metadata JSON</div>
        <textarea
          className="internal-time-metadata-editor"
          value={draft.metadataText}
          disabled={isLocked}
          spellCheck={false}
          onChange={(event) => fapSmbInternalTimeStore.setConfigField('metadataText', event.target.value)}
        />
      </div>
      <div className="panel-row">
        <button
          type="button"
          className="main-btn"
          disabled={isLocked || !fapSmbInternalTimeStore.canWrite}
          onClick={() => {
            void runRequest(fapSmbInternalTimeStore.requestSaveCurrent)
          }}
        >
          {fapSmbInternalTimeStore.isSaving ? <SpinningCircle width={12} height={12} /> : null}
          save
        </button>
        <button
          type="button"
          className="main-btn danger-btn"
          disabled={isLocked || !fapSmbInternalTimeStore.canWrite || !item.isDeletable}
          onClick={() => fapSmbInternalTimeStore.setDeleteConfirmType('accessPoint')}
        >
          delete access point
        </button>
      </div>
      {isDeleteConfirmVisible ? (
        <div className="internal-time-delete-confirm">
          <div className="internal-time-delete-confirm-text">
            Delete database metadata and the managed file table? SMB files will remain.
          </div>
          <div className="panel-row">
            <button
              type="button"
              className="main-btn danger-btn"
              disabled={isLocked}
              onClick={() => {
                void runRequest(fapSmbInternalTimeStore.requestDeleteCurrent)
              }}
            >
              confirm delete
            </button>
            <button
              type="button"
              className="main-btn"
              disabled={isLocked}
              onClick={() => fapSmbInternalTimeStore.setDeleteConfirmType('')}
            >
              cancel
            </button>
          </div>
        </div>
      ) : null}
    </div>
  )
})

export default FapSmbInternalTimeConfigPanel
