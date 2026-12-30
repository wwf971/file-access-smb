import { useEffect, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { KeyValues, MessageBar, MetadataKeyValues } from '@wwf971/react-comp-misc'
import { fapSmbInternalStore, getFapSmbInternalSourceLabel } from '../store/fapSmbInternalStore'

type MetadataRow = {
  id: string
  key: string
  value: string
}

type MessageState = {
  status: 'idle' | 'loading' | 'success' | 'error'
  messageText: string
}

const buildMetadataObjectFromRows = (rows: MetadataRow[]) => {
  const metadataObject: Record<string, string> = {}
  rows.forEach((row) => {
    const key = String(row.key || '').trim()
    if (key) {
      metadataObject[key] = String(row.value || '')
    }
  })
  return metadataObject
}

const FapSmbInternalConfigPanel = observer(() => {
  const item = fapSmbInternalStore.selectedItem
  const [name, setName] = useState('')
  const [pathRoot, setPathRoot] = useState('/')
  const [fileAccessPointSmbExternalMode, setFileAccessPointSmbExternalMode] = useState<'id' | 'name'>('id')
  const [fileAccessPointSmbExternalValue, setFileAccessPointSmbExternalValue] = useState('')
  const [metadataRows, setMetadataRows] = useState<MetadataRow[]>([])
  const [selectedMetadataTag, setSelectedMetadataTag] = useState<string | null>(null)
  const [messageState, setMessageState] = useState<MessageState>({ status: 'idle', messageText: '' })

  useEffect(() => {
    if (!item) {
      return
    }
    setName(item.name)
    setPathRoot(item.pathRoot || '/')
    if (item.fileAccessPointSmbExternalInfo?.name) {
      setFileAccessPointSmbExternalMode('name')
      setFileAccessPointSmbExternalValue(String(item.fileAccessPointSmbExternalInfo.name || ''))
    } else {
      setFileAccessPointSmbExternalMode('id')
      setFileAccessPointSmbExternalValue(String(item.fileAccessPointSmbExternalInfo?.id || ''))
    }
    setMetadataRows(Object.entries(item.metadata || {}).map(([key, value], index) => ({
      id: `${key}_${index}`,
      key: String(key || ''),
      value: typeof value === 'object' ? JSON.stringify(value) : String(value ?? ''),
    })))
    setSelectedMetadataTag(null)
    setMessageState({ status: 'idle', messageText: '' })
  }, [item?.fileAccessPointId])

  if (!item) {
    return <div className="panel-title">No FAP SMB internal selected</div>
  }

  const isPanelLocked = fapSmbInternalStore.isSaving || fapSmbInternalStore.isDeleting
  const canWrite = fapSmbInternalStore.canWrite
  const isEditable = item.isDeletable && canWrite
  const selectedRowIndex = selectedMetadataTag ? metadataRows.findIndex((row) => row.id === selectedMetadataTag) : -1

  const buildFileAccessPointSmbExternalInfo = () => {
    const value = String(fileAccessPointSmbExternalValue || '').trim()
    return fileAccessPointSmbExternalMode === 'name' ? { name: value } : { id: value }
  }

  const requestSaveMetadataRows = async (nextRows: MetadataRow[]) => {
    const result = await fapSmbInternalStore.requestUpdateCurrent(
      name,
      pathRoot,
      buildFileAccessPointSmbExternalInfo(),
      buildMetadataObjectFromRows(nextRows),
    )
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

  return (
    <div className={`panel-root ${isPanelLocked ? 'panel-locked' : ''}`}>
      <div className="panel-title">
        SMB Internal Config {item.name} [{getFapSmbInternalSourceLabel(item)}]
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
            setMessageState({ status: 'idle', messageText: '' })
          }
        }}
      />
      <div className="kv-wrap">
        <KeyValues
          data={{
            rows: [
              { key: 'fileAccessPointId', value: item.fileAccessPointId },
              { key: 'fileTableName', value: item.fileTableName || '-' },
              { key: 'smbExternalInfo', value: JSON.stringify(item.fileAccessPointSmbExternalInfo || {}) },
              { key: 'deletable', value: item.isDeletable ? 'true' : 'false' },
            ],
          }}
          config={{ isEditable: false }}
        />
      </div>
      <div className="editor-grid">
        <input
          className="text-input"
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="name"
          disabled={isPanelLocked || !isEditable}
        />
        <input
          className="text-input"
          value={pathRoot}
          onChange={(event) => setPathRoot(event.target.value)}
          placeholder="pathRoot"
          disabled={isPanelLocked || !isEditable}
        />
        <div className="panel-row">
          <button
            type="button"
            className={`mini-btn ${fileAccessPointSmbExternalMode === 'id' ? 'mode-btn-active' : ''}`}
            disabled={isPanelLocked || !isEditable}
            onClick={() => setFileAccessPointSmbExternalMode('id')}
          >
            smb/external id
          </button>
          <button
            type="button"
            className={`mini-btn ${fileAccessPointSmbExternalMode === 'name' ? 'mode-btn-active' : ''}`}
            disabled={isPanelLocked || !isEditable}
            onClick={() => setFileAccessPointSmbExternalMode('name')}
          >
            smb/external name
          </button>
        </div>
        <input
          className="text-input"
          value={fileAccessPointSmbExternalValue}
          onChange={(event) => setFileAccessPointSmbExternalValue(event.target.value)}
          placeholder={fileAccessPointSmbExternalMode === 'name' ? 'case-sensitive name' : 'id'}
          disabled={isPanelLocked || !isEditable}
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
          isEditable,
          isMessageVisible: false,
        }}
        onEvent={async (eventType, eventData) => {
          if (eventType === 'selectedRowIdChange') {
            if (eventData.selectedRowId !== null) {
              setSelectedMetadataTag(String(eventData.selectedRowId))
            }
            return
          }
          if (eventType === 'cellUpdate') {
            const { rowId, field, nextValue } = eventData
            const normalizedRowId = String(rowId || '')
            const normalizedField = String(field || '')
            const normalizedNextValue = String(nextValue ?? '')
            const nextRows = metadataRows.map((row) => {
              if (row.id !== normalizedRowId) return row
              return normalizedField === 'key' ? { ...row, key: normalizedNextValue } : { ...row, value: normalizedNextValue }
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
            if (!selectedMetadataTag) return
            const selectedIndex = metadataRows.findIndex((row) => row.id === selectedMetadataTag)
            if (selectedIndex < 0) return
            const nextId = `meta_${Date.now()}`
            const nextRows = [...metadataRows]
            nextRows.splice(selectedIndex, 0, { id: nextId, key: 'new_key', value: '' })
            const result = await requestSaveMetadataRows(nextRows)
            if (result.code === 0) {
              setSelectedMetadataTag(nextId)
            }
            return
          }
          if (eventType === 'addBelow') {
            if (!selectedMetadataTag) return
            const selectedIndex = metadataRows.findIndex((row) => row.id === selectedMetadataTag)
            if (selectedIndex < 0) return
            const nextId = `meta_${Date.now()}`
            const nextRows = [...metadataRows]
            nextRows.splice(selectedIndex + 1, 0, { id: nextId, key: 'new_key', value: '' })
            const result = await requestSaveMetadataRows(nextRows)
            if (result.code === 0) {
              setSelectedMetadataTag(nextId)
            }
            return
          }
          if (eventType === 'moveUp') {
            if (selectedRowIndex <= 0) return
            const nextRows = [...metadataRows]
            const [row] = nextRows.splice(selectedRowIndex, 1)
            nextRows.splice(selectedRowIndex - 1, 0, row)
            await requestSaveMetadataRows(nextRows)
            return
          }
          if (eventType === 'moveDown') {
            if (selectedRowIndex < 0 || selectedRowIndex >= metadataRows.length - 1) return
            const nextRows = [...metadataRows]
            const [row] = nextRows.splice(selectedRowIndex, 1)
            nextRows.splice(selectedRowIndex + 1, 0, row)
            await requestSaveMetadataRows(nextRows)
            return
          }
          if (eventType === 'delete') {
            if (selectedMetadataTag) {
              const nextRows = metadataRows.filter((row) => row.id !== selectedMetadataTag)
              const result = await requestSaveMetadataRows(nextRows)
              if (result.code === 0) {
                setSelectedMetadataTag(null)
              }
            }
            return
          }
          if (eventType === 'messageStateChange') {
            const nextMessageState = eventData.messageState as MessageState
            setMessageState(nextMessageState)
            return
          }
          if (eventType === 'messageDismiss') {
            setMessageState({ status: 'idle', messageText: '' })
          }
        }}
      />
      <div className="panel-row">
        <button
          type="button"
          className="main-btn"
          disabled={!isEditable || isPanelLocked}
          onClick={async () => {
            const result = await fapSmbInternalStore.requestUpdateCurrent(
              name,
              pathRoot,
              buildFileAccessPointSmbExternalInfo(),
              buildMetadataObjectFromRows(metadataRows),
            )
            setMessageState({
              status: result?.isSuccess ? 'success' : 'error',
              messageText: result?.messageText || '',
            })
          }}
        >
          save config
        </button>
        <button
          type="button"
          className="main-btn danger-btn"
          disabled={!isEditable || isPanelLocked}
          onClick={async () => {
            const result = await fapSmbInternalStore.requestDeleteCurrent()
            setMessageState({
              status: result?.isSuccess ? 'success' : 'error',
              messageText: result?.messageText || '',
            })
          }}
        >
          delete
        </button>
      </div>
    </div>
  )
})

export default FapSmbInternalConfigPanel
