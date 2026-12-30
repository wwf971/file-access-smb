import React, { useEffect, useRef, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { ButtonWithDropDown, EditIcon, KeyValues, MessageBar, MetadataKeyValues, SpinningCircle } from '@wwf971/react-comp-misc'
import { fapSmbExternalStore } from '../store/fapSmbExternalStore'

type MetadataRow = {
  id: string
  key: string
  value: string
}

type MessageState = {
  status: 'idle' | 'loading' | 'success' | 'error'
  messageText: string
}

const METADATA_KEY_ORDER = ['host', 'username', 'password', 'share', 'path']

const buildMetadataRows = (metadata: Record<string, unknown> = {}) => {
  const orderedKeys = [
    ...METADATA_KEY_ORDER.filter((key) => Object.prototype.hasOwnProperty.call(metadata, key)),
    ...Object.keys(metadata).filter((key) => !METADATA_KEY_ORDER.includes(key)),
  ]
  return orderedKeys.map((key, index) => ({
    id: `${key}_${index}`,
    key: String(key || ''),
    value: String(metadata[key] ?? ''),
  }))
}

const buildMetadataObjectFromRows = (rows: MetadataRow[]) => {
  const metadataObject: Record<string, string> = {}
  rows.forEach((row) => {
    const key = String(row.key || '').trim()
    if (!key) {
      return
    }
    metadataObject[key] = String(row.value || '')
  })
  return metadataObject
}

const FapSmbExternalConfigPanel = observer(() => {
  const item = fapSmbExternalStore.selectedItem
  const titleEditRef = useRef<HTMLDivElement | null>(null)
  const actionGroupRef = useRef<HTMLDivElement | null>(null)
  const actionTrackRef = useRef<HTMLDivElement | null>(null)
  const [metadataRows, setMetadataRows] = useState<MetadataRow[]>([])
  const [selectedMetadataTag, setSelectedMetadataTag] = useState<string | null>(null)
  const [messageState, setMessageState] = useState<MessageState>({
    status: 'idle',
    messageText: '',
  })

  useEffect(() => {
    if (!item) {
      return
    }
    setMetadataRows(buildMetadataRows(item.metadata || {}))
    setSelectedMetadataTag(null)
    setMessageState({
      status: 'idle',
      messageText: '',
    })
  }, [item?.fileAccessPointId])

  useEffect(() => {
    const track = actionTrackRef.current
    if (!track) {
      return
    }
    track.style.transform = `translateX(${-fapSmbExternalStore.actionButtonGroupScrollLeft}px)`
  }, [fapSmbExternalStore.actionButtonGroupScrollLeft])

  const canWrite = fapSmbExternalStore.canWrite
  const isPanelLocked = (
    fapSmbExternalStore.isChecking
    || fapSmbExternalStore.isSaving
    || fapSmbExternalStore.isDeleting
    || fapSmbExternalStore.isRenaming
  )

  const selectedRowIndex = selectedMetadataTag
    ? metadataRows.findIndex((row) => row.id === selectedMetadataTag)
    : -1

  const requestSaveMetadataRows = async (nextRows: MetadataRow[]) => {
    const result = await fapSmbExternalStore.requestUpdateCurrent(item?.name || '', buildMetadataObjectFromRows(nextRows))
    setMessageState({
      status: result?.isSuccess ? 'success' : 'error',
      messageText: result?.messageText || '',
    })
    if (result?.isSuccess) {
      setMetadataRows(nextRows)
      return { code: 0, message: result.messageText || 'saved' }
    }
    return { code: -1, message: result?.messageText || 'save failed' }
  }

  const handleCheckConnection = async (isForceReconnect: boolean) => {
    if (!item) {
      return
    }
    setMessageState({
      status: 'loading',
      messageText: isForceReconnect ? 'Reconnecting SMB connection' : 'Checking SMB connection',
    })
    const result = await fapSmbExternalStore.requestCheckConnection(isForceReconnect, 8000)
    setMessageState({
      status: result?.isSuccess ? 'success' : 'error',
      messageText: result?.messageText || '',
    })
  }

  const handleActionGroupWheel = (event: React.WheelEvent<HTMLDivElement>) => {
    const container = actionGroupRef.current
    const track = actionTrackRef.current
    if (!container || !track) {
      return
    }
    const maxScrollLeft = Math.max(0, track.scrollWidth - container.clientWidth)
    if (maxScrollLeft <= 0) {
      return
    }
    const deltaX = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY
    if (!deltaX) {
      return
    }
    event.preventDefault()
    const nextScrollLeft = Math.max(0, Math.min(maxScrollLeft, fapSmbExternalStore.actionButtonGroupScrollLeft + deltaX))
    fapSmbExternalStore.setActionButtonGroupScrollLeft(nextScrollLeft)
  }

  const isTitleRenaming = (
    Boolean(item)
    && fapSmbExternalStore.renameEditId === item.fileAccessPointId
    && fapSmbExternalStore.renameSurfaceText === 'title'
  )

  useEffect(() => {
    if (!item || !isTitleRenaming) {
      return
    }
    const element = titleEditRef.current
    if (!element) {
      return
    }
    element.textContent = fapSmbExternalStore.renameDraftText
    element.focus()
    const range = document.createRange()
    range.selectNodeContents(element)
    const selection = window.getSelection()
    selection?.removeAllRanges()
    selection?.addRange(range)
  }, [item, isTitleRenaming])

  if (!item) {
    return <div className="panel-title">No FAP SMB external selected</div>
  }

  return (
    <div className={`panel-root ${isPanelLocked ? 'panel-locked' : ''}`}>
      <div className="panel-title-row">
        {isTitleRenaming ? (
          <div className="panel-title-edit-root">
            <div
              ref={titleEditRef}
              className="panel-title panel-title-edit"
              contentEditable={!fapSmbExternalStore.isRenaming}
              suppressContentEditableWarning={true}
              onBlur={(event) => {
                fapSmbExternalStore.submitRename(item.fileAccessPointId, event.currentTarget.textContent || '')
              }}
              onKeyDown={(event: React.KeyboardEvent<HTMLDivElement>) => {
                if (event.key === 'Escape') {
                  event.preventDefault()
                  fapSmbExternalStore.cancelRename()
                }
                if (event.nativeEvent.isComposing) {
                  return
                }
                if (event.key === 'Enter') {
                  event.preventDefault()
                  fapSmbExternalStore.submitRename(item.fileAccessPointId, event.currentTarget.textContent || '')
                }
              }}
            />
            {fapSmbExternalStore.isRenaming ? <SpinningCircle width={14} height={14} /> : null}
          </div>
        ) : (
          <>
            <div className="panel-title">
              SMB Config {item.name} [{item.sourceType}]
            </div>
            {item.sourceType !== 'config' && canWrite ? (
              <button
                type="button"
                className="panel-title-edit-btn"
                onClick={() => fapSmbExternalStore.startRename(item.fileAccessPointId, 'title')}
                disabled={isPanelLocked || item.isInTrashbin}
              >
                <EditIcon width={14} height={14} />
              </button>
            ) : null}
          </>
        )}
      </div>
      <MessageBar
        data={{
          messageState,
          idleText: 'ready',
        }}
        config={{
          heightSize: 'sm',
          isOneLine: false,
        }}
        onEvent={(eventType) => {
          if (eventType === 'dismissMessageRequest') {
            setMessageState({
              status: 'idle',
              messageText: '',
            })
          }
        }}
      />
      <div className="panel-row">
        <div
          className="button-scroll-root"
          ref={actionGroupRef}
          onWheel={handleActionGroupWheel}
        >
          <div
            ref={actionTrackRef}
            className="button-scroll-track"
          >
            <button
              type="button"
              className="main-btn"
              onClick={() => {
                handleCheckConnection(false)
              }}
              disabled={isPanelLocked || item.isInTrashbin}
            >
              check connection
            </button>
            <button
              type="button"
              className="main-btn"
              onClick={() => {
                handleCheckConnection(true)
              }}
              disabled={isPanelLocked || item.isInTrashbin}
            >
              force reconnect
            </button>
            <button
              type="button"
              className="main-btn"
              onClick={() => {
                fapSmbExternalStore.requestLoadList()
              }}
              disabled={isPanelLocked}
            >
              reload list
            </button>
            {item.isDeletable && canWrite ? (
              <ButtonWithDropDown
                data={{
                  label: 'delete',
                  items: [
                    {
                      id: 'delete-to-trashbin',
                      label: 'Delete to Trashbin',
                      isDisabled: item.isInTrashbin === true,
                    },
                    {
                      id: 'restore-from-trashbin',
                      label: 'Restore from Trashbin',
                      isDisabled: item.isInTrashbin !== true,
                    },
                    {
                      id: 'delete-permanently',
                      label: 'Delete Permanently',
                    },
                  ],
                }}
                config={{
                  isDisabled: isPanelLocked,
                  buttonClassName: 'main-btn danger-btn',
                  minWidth: 170,
                }}
                onEvent={async (eventType: string, eventData: any) => {
                  if (eventType !== 'itemClick') {
                    return
                  }
                  let result = { isSuccess: false, messageText: '' }
                  if (eventData?.itemId === 'delete-to-trashbin') {
                    result = await fapSmbExternalStore.requestMoveToTrashbin(item.fileAccessPointId)
                  }
                  if (eventData?.itemId === 'restore-from-trashbin') {
                    result = await fapSmbExternalStore.requestRestoreFromTrashbin(item.fileAccessPointId)
                  }
                  if (eventData?.itemId === 'delete-permanently') {
                    result = await fapSmbExternalStore.requestDeletePermanent(item.fileAccessPointId)
                  }
                  setMessageState({
                    status: result.isSuccess ? 'success' : 'error',
                    messageText: result.messageText,
                  })
                }}
              />
            ) : null}
          </div>
        </div>
      </div>
      <div className="kv-wrap">
        <KeyValues
          data={{
            rows: [
              { key: 'connection', value: item.connection.isConnected ? 'connected' : 'disconnected' },
              { key: 'lastError', value: item.connection.lastErrorText || '-' },
              { key: 'metadataValid', value: item.isMetadataValid ? 'true' : 'false' },
              { key: 'validationErrors', value: item.validationErrorTextList.join(' | ') || '-' },
              { key: 'deletable', value: item.isDeletable ? 'true' : 'false' },
              { key: 'trashbin', value: item.isInTrashbin ? 'true' : 'false' },
            ],
          }}
          config={{ isEditable: false }}
        />
      </div>
      <MetadataKeyValues
        data={{
          titleText: 'Metadata',
          rows: metadataRows,
          selectedRowId: selectedMetadataTag,
          messageState,
        }}
        config={{
          isLocked: isPanelLocked,
          isEditable: item.isDeletable && canWrite && !item.isInTrashbin,
          isMessageVisible: false,
        }}
        onEvent={async (eventType, eventData) => {
          if (eventType === 'selectedRowIdChange') {
            if (eventData.selectedRowId === null) {
              return
            }
            setSelectedMetadataTag(String(eventData.selectedRowId))
            return
          }
          if (eventType === 'cellUpdate') {
            const { rowId, field, nextValue } = eventData
            const normalizedRowId = String(rowId || '')
            const normalizedField = String(field || '')
            const normalizedNextValue = String(nextValue ?? '')
            const nextRows = metadataRows.map((row) => {
              if (row.id !== normalizedRowId) {
                return row
              }
              if (normalizedField === 'key') {
                return { ...row, key: normalizedNextValue }
              }
              return { ...row, value: normalizedNextValue }
            })
            return requestSaveMetadataRows(nextRows)
          }
          if (eventType === 'addAtEnd') {
            const nextId = `meta_${Date.now()}`
            const nextRows = [...metadataRows, { id: nextId, key: 'new_key', value: '' }]
            const result = await requestSaveMetadataRows(nextRows)
            if (result.code === 0) {
              setSelectedMetadataTag(nextId)
            }
            return
          }
          if (eventType === 'addAbove') {
            if (!selectedMetadataTag) {
              return
            }
            const nextId = `meta_${Date.now()}`
            const selectedIndex = metadataRows.findIndex((row) => row.id === selectedMetadataTag)
            if (selectedIndex < 0) {
              return
            }
            const nextRows = [...metadataRows]
            nextRows.splice(selectedIndex, 0, { id: nextId, key: 'new_key', value: '' })
            const result = await requestSaveMetadataRows(nextRows)
            if (result.code === 0) {
              setSelectedMetadataTag(nextId)
            }
            return
          }
          if (eventType === 'addBelow') {
            if (!selectedMetadataTag) {
              return
            }
            const nextId = `meta_${Date.now()}`
            const selectedIndex = metadataRows.findIndex((row) => row.id === selectedMetadataTag)
            if (selectedIndex < 0) {
              return
            }
            const nextRows = [...metadataRows]
            nextRows.splice(selectedIndex + 1, 0, { id: nextId, key: 'new_key', value: '' })
            const result = await requestSaveMetadataRows(nextRows)
            if (result.code === 0) {
              setSelectedMetadataTag(nextId)
            }
            return
          }
          if (eventType === 'moveUp') {
            if (selectedRowIndex <= 0) {
              return
            }
            const nextRows = [...metadataRows]
            const [row] = nextRows.splice(selectedRowIndex, 1)
            nextRows.splice(selectedRowIndex - 1, 0, row)
            await requestSaveMetadataRows(nextRows)
            return
          }
          if (eventType === 'moveDown') {
            if (selectedRowIndex < 0 || selectedRowIndex >= metadataRows.length - 1) {
              return
            }
            const nextRows = [...metadataRows]
            const [row] = nextRows.splice(selectedRowIndex, 1)
            nextRows.splice(selectedRowIndex + 1, 0, row)
            await requestSaveMetadataRows(nextRows)
            return
          }
          if (eventType === 'delete') {
            if (!selectedMetadataTag) {
              return
            }
            const nextRows = metadataRows.filter((row) => row.id !== selectedMetadataTag)
            const result = await requestSaveMetadataRows(nextRows)
            if (result.code === 0) {
              setSelectedMetadataTag(null)
            }
            return
          }
          if (eventType === 'messageStateChange') {
            const nextMessageState = eventData.messageState as MessageState
            setMessageState(nextMessageState)
            return
          }
          if (eventType === 'messageDismiss') {
            setMessageState({
              status: 'idle',
              messageText: '',
            })
          }
        }}
      />
    </div>
  )
})

export default FapSmbExternalConfigPanel
