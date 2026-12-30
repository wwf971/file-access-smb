import { useEffect, useMemo, useRef, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { MenuComp, SpinningCircle, TreeView } from '@wwf971/react-comp-misc'
import { appStore, PAGE_KEY } from './store/appStore'
import { fapSmbExternalStore } from './store/fapSmbExternalStore'
import { fapSmbInternalStore, getFapSmbInternalSourceLabel } from './store/fapSmbInternalStore'
import { fapSmbInternalTimeStore } from './store/fapSmbInternalTimeStore'
import { taskStore } from './store/taskStore'

type ContextMenuState = {
  fileAccessPointId: string
  position: {
    x: number
    y: number
  }
} | null

const ResourceTree = observer(() => {
  const TreeViewComp = TreeView as any
  const [expandedById, setExpandedById] = useState<Record<string, boolean>>({
    service: true,
    fapSmbExternal: true,
    fapSmbInternal: true,
    fapSmbInternalTime: true,
  })
  const [contextMenuState, setContextMenuState] = useState<ContextMenuState>(null)

  const treeData = useMemo(() => {
    const itemDataById: Record<string, any> = {
      service: {
        id: 'service',
        text: 'Service',
        isLeaf: false,
        isExpanded: expandedById.service === true,
        childrenIds: ['service:metadata', 'service:basic-info', 'service:task'],
        childrenLoadState: 'loaded',
      },
      'service:metadata': {
        id: 'service:metadata',
        text: 'metadata',
        isLeaf: true,
        isExpanded: false,
        childrenIds: [],
        childrenLoadState: 'loaded',
      },
      'service:basic-info': {
        id: 'service:basic-info',
        text: 'Basic Info',
        isLeaf: true,
        isExpanded: false,
        childrenIds: [],
        childrenLoadState: 'loaded',
      },
      'service:task': {
        id: 'service:task',
        text: `tasks (${taskStore.taskItems.length})`,
        isLeaf: true,
        isExpanded: false,
        childrenIds: [],
        childrenLoadState: taskStore.isListLoading ? 'loading' : 'loaded',
      },
      fapSmbExternal: {
        id: 'fapSmbExternal',
        text: `FAP SMB External (${fapSmbExternalStore.items.length})`,
        isLeaf: false,
        isExpanded: expandedById.fapSmbExternal === true,
        childrenIds: [
          'fapSmbExternal:overview',
          ...fapSmbExternalStore.items.map((item) => `fapSmbExternal:${item.fileAccessPointId}`),
        ],
        childrenLoadState: fapSmbExternalStore.isListLoading ? 'loading' : 'loaded',
      },
      fapSmbInternal: {
        id: 'fapSmbInternal',
        text: `FAP SMB Internal (${fapSmbInternalStore.items.length})`,
        isLeaf: false,
        isExpanded: expandedById.fapSmbInternal === true,
        childrenIds: [
          'fapSmbInternal:overview',
          ...fapSmbInternalStore.items.map((item) => `fapSmbInternal:${item.fileAccessPointId}`),
        ],
        childrenLoadState: fapSmbInternalStore.isListLoading ? 'loading' : 'loaded',
      },
      fapSmbInternalTime: {
        id: 'fapSmbInternalTime',
        text: `FAP SMB Internal Time (${fapSmbInternalTimeStore.items.length})`,
        isLeaf: false,
        isExpanded: expandedById.fapSmbInternalTime === true,
        childrenIds: [
          'fapSmbInternalTime:overview',
          ...fapSmbInternalTimeStore.items.map((item) => `fapSmbInternalTime:${item.fileAccessPointId}`),
        ],
        childrenLoadState: fapSmbInternalTimeStore.isListLoading ? 'loading' : 'loaded',
      },
      'fapSmbInternalTime:overview': {
        id: 'fapSmbInternalTime:overview',
        text: 'Overview',
        isLeaf: true,
        isExpanded: false,
        childrenIds: [],
        childrenLoadState: 'loaded',
      },
      'fapSmbInternal:overview': {
        id: 'fapSmbInternal:overview',
        text: 'OverView',
        isLeaf: true,
        isExpanded: false,
        childrenIds: [],
        childrenLoadState: 'loaded',
      },
      'fapSmbExternal:overview': {
        id: 'fapSmbExternal:overview',
        text: 'OverView',
        isLeaf: true,
        isExpanded: false,
        childrenIds: [],
        childrenLoadState: 'loaded',
      },
    }
    fapSmbExternalStore.items.forEach((item) => {
      const sourceText = item.sourceType === 'config' ? 'CONFIG' : 'DB'
      const trashText = item.isInTrashbin ? ' [trashbin]' : ''
      itemDataById[`fapSmbExternal:${item.fileAccessPointId}`] = {
        id: `fapSmbExternal:${item.fileAccessPointId}`,
        text: `${item.name} [${sourceText}]${trashText}`,
        isLeaf: false,
        isExpanded: expandedById[`fapSmbExternal:${item.fileAccessPointId}`] === true,
        childrenIds: [`fapSmbExternal:${item.fileAccessPointId}:config`, `fapSmbExternal:${item.fileAccessPointId}:explore`],
        childrenLoadState: 'loaded',
        fileAccessPointId: item.fileAccessPointId,
        sourceType: item.sourceType,
        isInTrashbin: item.isInTrashbin,
        isFapSmbExternalItem: true,
      }
      itemDataById[`fapSmbExternal:${item.fileAccessPointId}:config`] = {
        id: `fapSmbExternal:${item.fileAccessPointId}:config`,
        text: 'config',
        isLeaf: true,
        isExpanded: false,
        childrenIds: [],
        childrenLoadState: 'loaded',
        fileAccessPointId: item.fileAccessPointId,
        panel: 'config',
      }
      itemDataById[`fapSmbExternal:${item.fileAccessPointId}:explore`] = {
        id: `fapSmbExternal:${item.fileAccessPointId}:explore`,
        text: 'explore',
        isLeaf: true,
        isExpanded: false,
        childrenIds: [],
        childrenLoadState: 'loaded',
        fileAccessPointId: item.fileAccessPointId,
        panel: 'explore',
      }
    })
    fapSmbInternalStore.items.forEach((item) => {
      const sourceText = getFapSmbInternalSourceLabel(item)
      itemDataById[`fapSmbInternal:${item.fileAccessPointId}`] = {
        id: `fapSmbInternal:${item.fileAccessPointId}`,
        text: `${item.name} [${sourceText}]`,
        isLeaf: false,
        isExpanded: expandedById[`fapSmbInternal:${item.fileAccessPointId}`] === true,
        childrenIds: [
          `fapSmbInternal:${item.fileAccessPointId}:config`,
          `fapSmbInternal:${item.fileAccessPointId}:explore`,
        ],
        childrenLoadState: 'loaded',
        fapSmbInternalId: item.fileAccessPointId,
      }
      itemDataById[`fapSmbInternal:${item.fileAccessPointId}:config`] = {
        id: `fapSmbInternal:${item.fileAccessPointId}:config`,
        text: 'config',
        isLeaf: true,
        isExpanded: false,
        childrenIds: [],
        childrenLoadState: 'loaded',
        fapSmbInternalId: item.fileAccessPointId,
        panel: 'config',
      }
      itemDataById[`fapSmbInternal:${item.fileAccessPointId}:explore`] = {
        id: `fapSmbInternal:${item.fileAccessPointId}:explore`,
        text: 'explore',
        isLeaf: true,
        isExpanded: false,
        childrenIds: [],
        childrenLoadState: 'loaded',
        fapSmbInternalId: item.fileAccessPointId,
        panel: 'explore',
      }
    })
    fapSmbInternalTimeStore.items.forEach((item) => {
      const itemId = `fapSmbInternalTime:${item.fileAccessPointId}`
      itemDataById[itemId] = {
        id: itemId,
        text: `${item.name} [DB]`,
        isLeaf: false,
        isExpanded: expandedById[itemId] === true,
        childrenIds: [`${itemId}:config`, `${itemId}:explore`],
        childrenLoadState: 'loaded',
        fapSmbInternalTimeId: item.fileAccessPointId,
      }
      itemDataById[`${itemId}:config`] = {
        id: `${itemId}:config`,
        text: 'config',
        isLeaf: true,
        isExpanded: false,
        childrenIds: [],
        childrenLoadState: 'loaded',
        fapSmbInternalTimeId: item.fileAccessPointId,
        panel: 'config',
      }
      itemDataById[`${itemId}:explore`] = {
        id: `${itemId}:explore`,
        text: 'explore',
        isLeaf: true,
        isExpanded: false,
        childrenIds: [],
        childrenLoadState: 'loaded',
        fapSmbInternalTimeId: item.fileAccessPointId,
        panel: 'explore',
      }
    })
    return {
      rootItemIds: ['service', 'fapSmbExternal', 'fapSmbInternal', 'fapSmbInternalTime'],
      itemDataById,
    }
  }, [
    expandedById,
    fapSmbExternalStore.items,
    fapSmbExternalStore.isListLoading,
    fapSmbInternalStore.items,
    fapSmbInternalStore.isListLoading,
    fapSmbInternalTimeStore.items,
    fapSmbInternalTimeStore.isListLoading,
    taskStore.taskItems.length,
    taskStore.isListLoading,
  ])

  return (
    <>
    <TreeViewComp
      data={{
        itemRootIds: treeData.rootItemIds,
        itemDataById: treeData.itemDataById,
        itemSelectedId: appStore.currentPageKey === PAGE_KEY.serviceMetadata
          ? 'service:metadata'
          : appStore.currentPageKey === PAGE_KEY.serviceBasicInfo
            ? 'service:basic-info'
          : appStore.currentPageKey === PAGE_KEY.serviceTask
            ? 'service:task'
          : appStore.currentPageKey === PAGE_KEY.fapSmbExternalOverview
            ? 'fapSmbExternal:overview'
          : appStore.currentPageKey === PAGE_KEY.fapSmbInternalOverview
            ? 'fapSmbInternal:overview'
          : appStore.currentPageKey === PAGE_KEY.fapSmbInternalTimeOverview
            ? 'fapSmbInternalTime:overview'
          : fapSmbInternalTimeStore.selectedId
            && (
              appStore.currentPageKey === PAGE_KEY.fapSmbInternalTimeConfig
              || appStore.currentPageKey === PAGE_KEY.fapSmbInternalTimeExplore
            )
            ? `fapSmbInternalTime:${fapSmbInternalTimeStore.selectedId}:${fapSmbInternalTimeStore.selectedPanel}`
          : fapSmbInternalStore.selectedId
            && (
              appStore.currentPageKey === PAGE_KEY.fapSmbInternalConfig
              || appStore.currentPageKey === PAGE_KEY.fapSmbInternalExplore
            )
            ? `fapSmbInternal:${fapSmbInternalStore.selectedId}:${fapSmbInternalStore.selectedPanel}`
          : fapSmbExternalStore.selectedId
            ? `fapSmbExternal:${fapSmbExternalStore.selectedId}:${fapSmbExternalStore.selectedPanel}`
            : 'fapSmbExternal',
      }}
      config={{
        getItemComp: (itemData: any) => {
          if (itemData?.isFapSmbExternalItem) {
            return FapSmbExternalTreeItem
          }
          return null
        },
      }}
      onEvent={async (eventType: string, eventData: any) => {
        if (eventType === 'toggleExpand') {
          const itemId = String(eventData?.itemId || '')
          const nextIsExpanded = eventData?.nextIsExpanded === true
          setExpandedById((prev) => ({
            ...prev,
            [itemId]: nextIsExpanded,
          }))
          return { code: 0 }
        }
        if (eventType === 'itemContextMenu') {
          const itemData = eventData?.itemData
          const event = eventData?.event as MouseEvent
          if (!itemData?.isFapSmbExternalItem || !event) {
            setContextMenuState(null)
            return { code: 0 }
          }
          const fileAccessPointId = String(itemData.fileAccessPointId || '')
          if (!fileAccessPointId) {
            setContextMenuState(null)
            return { code: 0 }
          }
          appStore.selectFapSmbExternal(fileAccessPointId, 'config')
          setContextMenuState({
            fileAccessPointId,
            position: {
              x: event.clientX,
              y: event.clientY,
            },
          })
          return { code: 0 }
        }
        if (eventType !== 'itemClick') return { code: 0 }
        setContextMenuState(null)
        const itemId = String(eventData?.itemId || '')
        const itemData = eventData?.itemData
        if (itemId === 'service' || itemId === 'service:metadata') {
          appStore.selectServicePage(PAGE_KEY.serviceMetadata)
          return { code: 0 }
        }
        if (itemId === 'service:basic-info') {
          appStore.selectServicePage(PAGE_KEY.serviceBasicInfo)
          return { code: 0 }
        }
        if (itemId === 'service:task') {
          appStore.selectServicePage(PAGE_KEY.serviceTask)
          taskStore.requestLoadList()
          return { code: 0 }
        }
        if (itemId === 'fapSmbExternal:overview' || itemId === 'fapSmbExternal') {
          appStore.selectFapSmbExternalOverview()
          return { code: 0 }
        }
        if (itemId === 'fapSmbInternal:overview' || itemId === 'fapSmbInternal') {
          appStore.selectFapSmbInternalOverview()
          return { code: 0 }
        }
        if (itemId === 'fapSmbInternalTime:overview' || itemId === 'fapSmbInternalTime') {
          appStore.selectFapSmbInternalTimeOverview()
          return { code: 0 }
        }
        if (itemData?.fapSmbInternalTimeId && itemData?.panel) {
          appStore.selectFapSmbInternalTime(String(itemData.fapSmbInternalTimeId), itemData.panel)
          return { code: 0 }
        }
        if (itemData?.fapSmbInternalTimeId) {
          appStore.selectFapSmbInternalTime(String(itemData.fapSmbInternalTimeId), 'config')
          return { code: 0 }
        }
        if (itemData?.fapSmbInternalId && itemData?.panel) {
          appStore.selectFapSmbInternal(String(itemData.fapSmbInternalId), itemData.panel)
          return { code: 0 }
        }
        if (itemData?.fapSmbInternalId) {
          appStore.selectFapSmbInternal(String(itemData.fapSmbInternalId), 'config')
          return { code: 0 }
        }
        if (itemData?.fileAccessPointId && itemData?.panel) {
          appStore.selectFapSmbExternal(String(itemData.fileAccessPointId), itemData.panel)
          return { code: 0 }
        }
        if (itemData?.fileAccessPointId) {
          appStore.selectFapSmbExternal(String(itemData.fileAccessPointId), 'config')
        }
        return { code: 0 }
      }}
    />
    {contextMenuState ? (
      <MenuComp
        data={{
          items: [
            {
              id: 'rename',
              label: 'Rename',
              isDisabled: (
                !fapSmbExternalStore.canWrite
                || fapSmbExternalStore.isRenaming
                || fapSmbExternalStore.items.find((item) => item.fileAccessPointId === contextMenuState.fileAccessPointId)?.sourceType === 'config'
                || fapSmbExternalStore.items.find((item) => item.fileAccessPointId === contextMenuState.fileAccessPointId)?.isInTrashbin === true
              ),
            },
            {
              id: 'delete-to-trashbin',
              label: 'Delete to Trashbin',
              isDisabled: (
                !fapSmbExternalStore.canWrite
                || fapSmbExternalStore.isDeleting
                || fapSmbExternalStore.items.find((item) => item.fileAccessPointId === contextMenuState.fileAccessPointId)?.sourceType === 'config'
                || fapSmbExternalStore.items.find((item) => item.fileAccessPointId === contextMenuState.fileAccessPointId)?.isInTrashbin === true
              ),
            },
            {
              id: 'restore-from-trashbin',
              label: 'Restore from Trashbin',
              isDisabled: (
                !fapSmbExternalStore.canWrite
                || fapSmbExternalStore.isDeleting
                || fapSmbExternalStore.items.find((item) => item.fileAccessPointId === contextMenuState.fileAccessPointId)?.sourceType === 'config'
                || fapSmbExternalStore.items.find((item) => item.fileAccessPointId === contextMenuState.fileAccessPointId)?.isInTrashbin !== true
              ),
            },
            {
              id: 'delete-permanently',
              label: 'Delete Permanently',
              isDisabled: (
                !fapSmbExternalStore.canWrite
                || fapSmbExternalStore.isDeleting
                || fapSmbExternalStore.items.find((item) => item.fileAccessPointId === contextMenuState.fileAccessPointId)?.sourceType === 'config'
              ),
            },
          ],
        }}
        config={{
          posOpen: contextMenuState.position,
          minWidth: 120,
        }}
        onEvent={(eventType: string, eventData: any) => {
          if (eventType === 'closeRequest' || eventType === 'backdropClick') {
            setContextMenuState(null)
            return
          }
          if (eventType === 'itemClick') {
            const fileAccessPointId = contextMenuState.fileAccessPointId
            setContextMenuState(null)
            if (eventData?.itemId === 'rename') {
              fapSmbExternalStore.startRename(fileAccessPointId, 'tree')
            }
            if (eventData?.itemId === 'delete-to-trashbin') {
              fapSmbExternalStore.requestMoveToTrashbin(fileAccessPointId)
            }
            if (eventData?.itemId === 'restore-from-trashbin') {
              fapSmbExternalStore.requestRestoreFromTrashbin(fileAccessPointId)
            }
            if (eventData?.itemId === 'delete-permanently') {
              fapSmbExternalStore.requestDeletePermanent(fileAccessPointId)
            }
          }
        }}
      />
    ) : null}
    </>
  )
})

const FapSmbExternalTreeItem = observer(({ itemData }: { itemData: any }) => {
  const editRef = useRef<HTMLSpanElement | null>(null)
  const fileAccessPointId = String(itemData?.fileAccessPointId || '')
  const sourceType = String(itemData?.sourceType || '')
  const isInTrashbin = itemData?.isInTrashbin === true
  const item = fapSmbExternalStore.items.find((entry) => entry.fileAccessPointId === fileAccessPointId)
  const isEditing = (
    fapSmbExternalStore.renameEditId === fileAccessPointId
    && fapSmbExternalStore.renameSurfaceText === 'tree'
  )

  useEffect(() => {
    if (!isEditing) {
      return
    }
    const element = editRef.current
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
  }, [isEditing])

  if (!isEditing) {
    return <span className="tree-view-text-item">{String(itemData?.text || '')}</span>
  }

  return (
    <span className="tree-rename-root" onClick={(event) => event.stopPropagation()}>
      <span
        ref={editRef}
        className="tree-rename-text"
        contentEditable={!fapSmbExternalStore.isRenaming}
        suppressContentEditableWarning={true}
        onBlur={(event) => fapSmbExternalStore.submitRename(fileAccessPointId, event.currentTarget.textContent || '')}
        onKeyDown={(event: React.KeyboardEvent<HTMLSpanElement>) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            fapSmbExternalStore.cancelRename()
          }
          if (event.nativeEvent.isComposing) {
            return
          }
          if (event.key === 'Enter') {
            event.preventDefault()
            fapSmbExternalStore.submitRename(fileAccessPointId, event.currentTarget.textContent || '')
          }
        }}
      />
      <span className="tree-rename-source">[{sourceType === 'config' ? 'CONFIG' : 'DB'}]{isInTrashbin ? ' [trashbin]' : ''}</span>
      {fapSmbExternalStore.isRenaming && item ? <SpinningCircle width={12} height={12} /> : null}
    </span>
  )
})

export default ResourceTree
