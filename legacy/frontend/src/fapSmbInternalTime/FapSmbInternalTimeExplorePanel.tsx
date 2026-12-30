import { useEffect } from 'react'
import { observer } from 'mobx-react-lite'
import { FolderView, KeyValues, MessageBar, SpinningCircle } from '@wwf971/react-comp-misc'
import {
  fapSmbInternalTimeStore,
  type FapSmbInternalTimeFileItem,
} from '../store/fapSmbInternalTimeStore'

const FILE_COLUMNS = {
  time: { data: 'time', align: 'left' },
  nameRest: { data: 'name rest', align: 'left' },
  size: { data: 'size', align: 'right' },
  updated: { data: 'updated', align: 'left' },
}

const FILE_COLUMN_ORDER = ['time', 'nameRest', 'size', 'updated']

const FILE_COLUMN_SIZE = {
  time: { width: 190, minWidth: 160, resizable: true },
  nameRest: { width: 310, minWidth: 150, resizable: true },
  size: { width: 110, minWidth: 80, resizable: true },
  updated: { width: 210, minWidth: 130, resizable: true },
}

const FapSmbInternalTimeExplorePanel = observer(() => {
  const item = fapSmbInternalTimeStore.selectedItem
  const fileSelected = fapSmbInternalTimeStore.selectedFileItem
  const messageState = fapSmbInternalTimeStore.selectedMessageState
  const fileAccessPointId = item?.fileAccessPointId || ''
  useEffect(() => {
    if (fileAccessPointId) {
      void fapSmbInternalTimeStore.requestLoadFiles(0)
    }
  }, [fileAccessPointId])
  if (!item) {
    return <div className="panel-title">No FAP SMB internal time selected</div>
  }
  const isDeleteConfirmVisible = fapSmbInternalTimeStore.deleteConfirmTypeById[item.fileAccessPointId] === 'file'

  const setResultMessage = (result: { code: number, message: string }) => {
    fapSmbInternalTimeStore.setMessageState(item.fileAccessPointId, {
      status: result.code === 0 ? 'success' : 'error',
      messageText: result.message,
    })
  }

  const rows = fapSmbInternalTimeStore.selectedFileItems.map((fileItem) => ({
    id: fileItem.fileId,
    data: {
      time: <div className="internal-time-cell" title={fileItem.timeAt}>{fileItem.timeText}</div>,
      nameRest: <div className="internal-time-cell" title={fileItem.nameRest}>{fileItem.nameRest || '(empty)'}</div>,
      size: <div className="internal-time-cell internal-time-cell-number">{formatSize(fileItem.sizeBytes)}</div>,
      updated: <div className="internal-time-cell" title={fileItem.updatedAt}>{fileItem.updatedAt}</div>,
    },
  }))

  return (
    <div className="panel-root internal-time-panel-root">
      <div className="panel-title">SMB Internal Time Explore {item.name}</div>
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
      <div className="internal-time-filter-row">
        <label className="internal-time-field">
          <span className="internal-time-field-label">From time prefix</span>
          <input
            className="text-input"
            value={fapSmbInternalTimeStore.timeStartById[item.fileAccessPointId] || ''}
            placeholder="20260101_00000000+09"
            onChange={(event) => fapSmbInternalTimeStore.setTimeRange('start', event.target.value)}
          />
        </label>
        <label className="internal-time-field">
          <span className="internal-time-field-label">To time prefix</span>
          <input
            className="text-input"
            value={fapSmbInternalTimeStore.timeEndById[item.fileAccessPointId] || ''}
            placeholder="20261231_23595999+09"
            onChange={(event) => fapSmbInternalTimeStore.setTimeRange('end', event.target.value)}
          />
        </label>
      </div>
      <div className="internal-time-upload-row">
        <label className="internal-time-file-picker">
          <span className="internal-time-field-label">New time-prefixed file</span>
          <input
            className="internal-time-file-input"
            type="file"
            disabled={!fapSmbInternalTimeStore.canWrite || fapSmbInternalTimeStore.isFileUpdating}
            onChange={(event) => fapSmbInternalTimeStore.setUploadFile(event.target.files?.[0] || null)}
          />
        </label>
        <div className="internal-time-picked-file">
          {fapSmbInternalTimeStore.uploadFileById[item.fileAccessPointId]?.name || 'no file chosen'}
        </div>
        <button
          type="button"
          className="main-btn"
          disabled={
            !fapSmbInternalTimeStore.uploadFileById[item.fileAccessPointId]
            || !fapSmbInternalTimeStore.canWrite
            || fapSmbInternalTimeStore.isFileUpdating
          }
          onClick={async () => setResultMessage(await fapSmbInternalTimeStore.requestUploadFile())}
        >
          upload
        </button>
      </div>
      <div className="panel-row">
        <button
          type="button"
          className="main-btn"
          disabled={fapSmbInternalTimeStore.isFileListLoading}
          onClick={async () => setResultMessage(await fapSmbInternalTimeStore.requestLoadFiles(0))}
        >
          {fapSmbInternalTimeStore.isFileListLoading ? <SpinningCircle width={12} height={12} /> : null}
          query
        </button>
        <button
          type="button"
          className="main-btn"
          disabled={fapSmbInternalTimeStore.isFileListLoading || fapSmbInternalTimeStore.selectedPageIndex <= 0}
          onClick={async () => setResultMessage(
            await fapSmbInternalTimeStore.requestLoadFiles(fapSmbInternalTimeStore.selectedPageIndex - 1),
          )}
        >
          previous page
        </button>
        <button
          type="button"
          className="main-btn"
          disabled={
            fapSmbInternalTimeStore.isFileListLoading
            || fapSmbInternalTimeStore.selectedPageIndex >= fapSmbInternalTimeStore.selectedPageCount - 1
          }
          onClick={async () => setResultMessage(
            await fapSmbInternalTimeStore.requestLoadFiles(fapSmbInternalTimeStore.selectedPageIndex + 1),
          )}
        >
          next page
        </button>
        <button
          type="button"
          className="main-btn"
          disabled={!fileSelected}
          onClick={async () => setResultMessage(await fapSmbInternalTimeStore.requestNearby())}
        >
          nearby 10 + 10
        </button>
        <button
          type="button"
          className="main-btn"
          disabled={!fileSelected}
          onClick={async () => setResultMessage(await fapSmbInternalTimeStore.requestDownloadSelectedFile())}
        >
          download
        </button>
      </div>
      <div className="internal-time-list-status">
        page {fapSmbInternalTimeStore.selectedPageIndex + 1} / {fapSmbInternalTimeStore.selectedPageCount}
        , files {fapSmbInternalTimeStore.selectedTotalCount}
      </div>
      <FolderView
        data={{
          columns: FILE_COLUMNS,
          colsOrder: FILE_COLUMN_ORDER,
          rows,
          rowIdsSelected: fapSmbInternalTimeStore.selectedFileIds,
        }}
        config={{
          colSizeById: FILE_COLUMN_SIZE,
          bodyHeight: 330,
          isListOnly: true,
          isStatusBarVisible: false,
          selectionMode: 'single',
          isLocked: fapSmbInternalTimeStore.isFileListLoading,
        }}
        onEvent={async (eventType, eventData) => {
          if (eventType === 'rowIdsSelectedChange') {
            fapSmbInternalTimeStore.setSelectedFileIds(
              item.fileAccessPointId,
              eventData.rowIdsSelected as string[],
            )
          }
          if (eventType === 'rowDoubleClick') {
            fapSmbInternalTimeStore.setSelectedFileIds(item.fileAccessPointId, [String(eventData.rowId || '')])
            setResultMessage(await fapSmbInternalTimeStore.requestNearby(String(eventData.rowId || '')))
          }
          return { code: 0 }
        }}
      />
      {fileSelected ? (
        <div className="internal-time-section">
          <div className="internal-time-section-title">Selected file</div>
          <KeyValues
            data={{
              rows: [
                { key: 'fileId', value: fileSelected.fileId },
                { key: 'time', value: fileSelected.timeText },
                { key: 'physical path', value: 'managed internally' },
              ],
            }}
            config={{ isEditable: false }}
          />
          <label className="internal-time-field">
            <span className="internal-time-field-label">Name part after time</span>
            <input
              className="text-input"
              value={
                fapSmbInternalTimeStore.nameRestDraftByFileId[fileSelected.fileId]
                ?? fileSelected.nameRest
              }
              disabled={fapSmbInternalTimeStore.isFileUpdating}
              onChange={(event) => {
                fapSmbInternalTimeStore.setNameRestDraft(fileSelected.fileId, event.target.value)
              }}
            />
          </label>
          <div className="panel-row">
            <button
              type="button"
              className="main-btn"
              disabled={!fapSmbInternalTimeStore.canWrite || fapSmbInternalTimeStore.isFileUpdating}
              onClick={async () => setResultMessage(await fapSmbInternalTimeStore.requestUpdateNameRest())}
            >
              save name part
            </button>
            <button
              type="button"
              className="main-btn danger-btn"
              disabled={!fapSmbInternalTimeStore.canWrite || fapSmbInternalTimeStore.isFileUpdating}
              onClick={() => fapSmbInternalTimeStore.setDeleteConfirmType('file')}
            >
              delete file
            </button>
          </div>
          <div className="internal-time-upload-row">
            <label className="internal-time-file-picker">
              <span className="internal-time-field-label">Replacement bytes</span>
              <input
                className="internal-time-file-input"
                type="file"
                disabled={!fapSmbInternalTimeStore.canWrite || fapSmbInternalTimeStore.isFileUpdating}
                onChange={(event) => fapSmbInternalTimeStore.setReplaceFile(event.target.files?.[0] || null)}
              />
            </label>
            <div className="internal-time-picked-file">
              {fapSmbInternalTimeStore.replaceFileById[item.fileAccessPointId]?.name || 'no file chosen'}
            </div>
            <button
              type="button"
              className="main-btn"
              disabled={
                !fapSmbInternalTimeStore.replaceFileById[item.fileAccessPointId]
                || !fapSmbInternalTimeStore.canWrite
                || fapSmbInternalTimeStore.isFileUpdating
              }
              onClick={async () => setResultMessage(
                await fapSmbInternalTimeStore.requestReplaceSelectedFile(),
              )}
            >
              replace bytes
            </button>
          </div>
          {isDeleteConfirmVisible ? (
            <div className="internal-time-delete-confirm">
              <div className="internal-time-delete-confirm-text">
                Delete this database record and its SMB file bytes?
              </div>
              <div className="panel-row">
                <button
                  type="button"
                  className="main-btn danger-btn"
                  disabled={fapSmbInternalTimeStore.isFileUpdating}
                  onClick={async () => setResultMessage(
                    await fapSmbInternalTimeStore.requestDeleteSelectedFile(),
                  )}
                >
                  confirm delete
                </button>
                <button
                  type="button"
                  className="main-btn"
                  disabled={fapSmbInternalTimeStore.isFileUpdating}
                  onClick={() => fapSmbInternalTimeStore.setDeleteConfirmType('')}
                >
                  cancel
                </button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
      <NearbyFileSection />
      <div className="internal-time-section">
        <div className="internal-time-section-title">Maintenance tasks</div>
        <div className="internal-time-summary">
          Initialize records files already present under this SMB root. Normalize moves managed files into the configured folder layout.
        </div>
        <div className="panel-row">
          <button
            type="button"
            className="main-btn"
            disabled={fapSmbInternalTimeStore.isTaskSubmitting || !fapSmbInternalTimeStore.canWrite}
            onClick={async () => setResultMessage(
              await fapSmbInternalTimeStore.requestSubmitMaintenance('initialize', true),
            )}
          >
            initialize dry run
          </button>
          <button
            type="button"
            className="main-btn"
            disabled={fapSmbInternalTimeStore.isTaskSubmitting || !fapSmbInternalTimeStore.canWrite}
            onClick={async () => setResultMessage(
              await fapSmbInternalTimeStore.requestSubmitMaintenance('initialize', false),
            )}
          >
            initialize
          </button>
          <button
            type="button"
            className="main-btn"
            disabled={fapSmbInternalTimeStore.isTaskSubmitting || !fapSmbInternalTimeStore.canWrite}
            onClick={async () => setResultMessage(
              await fapSmbInternalTimeStore.requestSubmitMaintenance('normalize', true),
            )}
          >
            normalize dry run
          </button>
          <button
            type="button"
            className="main-btn"
            disabled={fapSmbInternalTimeStore.isTaskSubmitting || !fapSmbInternalTimeStore.canWrite}
            onClick={async () => setResultMessage(
              await fapSmbInternalTimeStore.requestSubmitMaintenance('normalize', false),
            )}
          >
            normalize
          </button>
        </div>
      </div>
    </div>
  )
})

const NearbyFileSection = observer(() => {
  const nearby = fapSmbInternalTimeStore.selectedNearbyItems
  if (!nearby.current) return null
  return (
    <div className="internal-time-section">
      <div className="internal-time-section-title">Nearby in time</div>
      <div className="internal-time-nearby-grid">
        <NearbyColumn title="Previous" items={nearby.previousItems} />
        <NearbyColumn title="Current" items={[nearby.current]} />
        <NearbyColumn title="Next" items={nearby.nextItems} />
      </div>
    </div>
  )
})

const NearbyColumn = ({ title, items }: { title: string, items: FapSmbInternalTimeFileItem[] }) => (
  <div className="internal-time-nearby-column">
    <div className="internal-time-nearby-title">{title}</div>
    {items.length === 0 ? <div className="internal-time-nearby-empty">none</div> : null}
    {items.map((item) => (
      <div key={item.fileId} className="internal-time-nearby-item" title={item.fileName}>
        <span className="internal-time-nearby-time">{item.timeText}</span>
        <span className="internal-time-nearby-name">{item.nameRest || '(empty)'}</span>
      </div>
    ))}
  </div>
)

const formatSize = (sizeBytes: number) => {
  if (sizeBytes < 1024) return `${sizeBytes} B`
  if (sizeBytes < 1024 * 1024) return `${(sizeBytes / 1024).toFixed(1)} KiB`
  return `${(sizeBytes / (1024 * 1024)).toFixed(1)} MiB`
}

export default FapSmbInternalTimeExplorePanel
