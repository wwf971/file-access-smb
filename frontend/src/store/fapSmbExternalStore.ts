import { makeAutoObservable, runInAction } from 'mobx'
import { resolveApiUrl, withAuthQuery } from '../../publicPath'
import { requestAuthenticatedJson, requestAuthenticatedBlob } from '../../apiRequest'
import { authStore } from './appStore'
import {
  createSmbFolderExplorerState,
  type SmbFolderExplorerMessageState,
} from '@wwf971/file-access-smb'

export type FapSmbExternalItem = {
  fileAccessPointId: string
  name: string
  sourceType: 'config' | 'database'
  isDeletable: boolean
  isInTrashbin: boolean
  permission: string
  metadata: {
    host: string
    username: string
    password: string
    share: string
    path: string
  }
  isMetadataValid: boolean
  validationErrorTextList: string[]
  connection: {
    isConnected: boolean
    lastCheckUnixMs: number
    lastErrorText: string
  }
}

type ExploreItem = {
  name: string
  isDirectory: boolean
  sizeBytes: number
}

export type ExploreMessageState = {
  status: 'idle' | 'loading' | 'success' | 'error' | 'warning'
  messageText: string
}

type ExploreState = {
  path: string
  items: ExploreItem[]
  rowsSelectedId: string[]
  messageState: ExploreMessageState
  isExploring: boolean
  editingRowId: string | null
  editingName: string
  renamingRowId: string | null
}

export type UploadFileStatus = 'to-upload' | 'uploading' | 'success' | 'error'

export type UploadFileItem = {
  itemId: string
  file: File
  fileName: string
  uploadName: string
  sizeBytes: number
  status: UploadFileStatus
  progressPercent: number
  isBackendProcessing: boolean
  errorText: string
}

export type UploadTaskState = {
  taskId: string
  fileAccessPointId: string
  folderPath: string
  items: UploadFileItem[]
  rowsSelectedId: string[]
  isUploading: boolean
  messageText: string
  errorText: string
}

export const TEXT_EDITOR_WARN_SIZE_BYTES = 512 * 1024
export const TEXT_EDITOR_MAX_SIZE_BYTES = 2 * 1024 * 1024

const UPLOAD_TASK_ID_ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz'

function createUploadTaskId() {
  let value = ''
  for (let index = 0; index < 12; index += 1) {
    value += UPLOAD_TASK_ID_ALPHABET[Math.floor(Math.random() * UPLOAD_TASK_ID_ALPHABET.length)]
  }
  return value
}

function buildParentPath(path: string) {
  const normalized = String(path || '/')
  if (normalized === '/' || normalized === '') {
    return '/'
  }
  const parts = normalized.split('/').filter((item) => item)
  parts.pop()
  if (parts.length === 0) {
    return '/'
  }
  return `/${parts.join('/')}`
}

function getPathName(path: string) {
  return String(path || '').split('/').filter((part) => part).pop() || ''
}

function sortExploreItems(items: ExploreItem[]) {
  items.sort((itemA, itemB) => {
    if (itemA.isDirectory !== itemB.isDirectory) {
      return itemA.isDirectory ? -1 : 1
    }
    return itemA.name.localeCompare(itemB.name)
  })
}

export class FapSmbExternalStore {
  isListLoading = false
  isSaving = false
  isDeleting = false
  isChecking = false
  isRenaming = false
  isZipRunning = false
  isCreatingNewFile = false
  errorText = ''
  items: FapSmbExternalItem[] = []
  selectedId = ''
  selectedPanel: 'config' | 'explore' = 'config'
  renameEditId = ''
  renameSurfaceText = ''
  renameDraftText = ''
  exploreStateByFileAccessPointId: Record<string, ExploreState> = {}
  zipTaskId = ''
  zipLatestLogText = ''
  zipStatusText = ''
  zipWebSocket: null | WebSocket = null
  zipStatusPollingTimer: null | number = null
  currentUploadTaskId = ''
  uploadTaskById: Record<string, UploadTaskState> = {}
  actionButtonGroupScrollLeft = 0
  isTextEditorOpen = false
  isTextEditorLoading = false
  isTextEditorSaving = false
  isMarkdownPreviewVisible = false
  textEditorFileAccessPointId = ''
  textEditorPath = ''
  textEditorContent = ''
  textEditorOriginalContent = ''
  textEditorBackupPath = ''
  textEditorErrorText = ''
  textEditorStatusText = ''
  textEditorSizeBytes = 0
  textEditorMaxSizeBytes = TEXT_EDITOR_MAX_SIZE_BYTES
  isTextEditorDecodeLossy = false

  constructor() {
    makeAutoObservable(this, {}, { autoBind: true })
  }

  get selectedItem() {
    return this.items.find((item) => item.fileAccessPointId === this.selectedId) || null
  }

  get canRead() {
    return String(authStore.permission || '').toUpperCase().includes('R')
  }

  get canWrite() {
    return String(authStore.permission || '').toUpperCase().includes('W')
  }

  get isTextEditorDirty() {
    return this.textEditorContent !== this.textEditorOriginalContent
  }

  get isTextEditorMarkdown() {
    const path = this.textEditorPath.toLowerCase()
    return path.endsWith('.md') || path.endsWith('.markdown')
  }

  get currentUploadTask() {
    if (!this.currentUploadTaskId) {
      return null
    }
    return this.uploadTaskById[this.currentUploadTaskId] || null
  }

  get isUploadPopupOpen() {
    return this.currentUploadTask !== null
  }

  createExploreState(): ExploreState {
    return {
      ...createSmbFolderExplorerState('/'),
      items: [],
      path: '/',
      editingRowId: null,
      editingName: '',
      renamingRowId: null,
    }
  }

  getExploreState(fileAccessPointId: string) {
    const normalizedId = String(fileAccessPointId || '')
    if (!normalizedId) {
      return this.createExploreState()
    }
    if (!this.exploreStateByFileAccessPointId[normalizedId]) {
      this.exploreStateByFileAccessPointId[normalizedId] = this.createExploreState()
    }
    return this.exploreStateByFileAccessPointId[normalizedId]
  }

  setExplorePath(fileAccessPointId: string, path: string) {
    const state = this.getExploreState(fileAccessPointId)
    state.path = String(path || '/')
  }

  setExploreSelectedRowIds(fileAccessPointId: string, rowIds: string[]) {
    const state = this.getExploreState(fileAccessPointId)
    state.rowsSelectedId = rowIds
  }

  setExploreMessageState(fileAccessPointId: string, messageState: ExploreMessageState) {
    const state = this.getExploreState(fileAccessPointId)
    state.messageState = messageState
  }

  getSmbFolderExplorerState(fileAccessPointId: string) {
    return this.getExploreState(fileAccessPointId)
  }

  setSmbFolderExplorerPath(fileAccessPointId: string, path: string) {
    this.setExplorePath(fileAccessPointId, path)
  }

  setSmbFolderExplorerSelectedRowIds(fileAccessPointId: string, rowIds: string[]) {
    this.setExploreSelectedRowIds(fileAccessPointId, rowIds)
  }

  setSmbFolderExplorerMessageState(fileAccessPointId: string, messageState: SmbFolderExplorerMessageState) {
    this.setExploreMessageState(fileAccessPointId, messageState as ExploreMessageState)
  }

  async requestSmbFolderExplorerList(fileAccessPointId: string, path: string) {
    return this.requestExplore(fileAccessPointId, path)
  }

  setExploreEditingRow(fileAccessPointId: string, rowId: string | null, editingName = '') {
    const state = this.getExploreState(fileAccessPointId)
    state.editingRowId = rowId
    state.editingName = editingName
  }

  setExploreEditingName(fileAccessPointId: string, editingName: string) {
    const state = this.getExploreState(fileAccessPointId)
    state.editingName = editingName
  }

  addExploreFileItemIfCurrent(fileAccessPointId: string, folderPath: string, name: string, sizeBytes: number) {
    const state = this.getExploreState(fileAccessPointId)
    if (state.path !== folderPath || !name) {
      return
    }
    const existingItem = state.items.find((item) => !item.isDirectory && item.name === name)
    if (existingItem) {
      existingItem.sizeBytes = sizeBytes
      return
    }
    state.items.push({
      name,
      isDirectory: false,
      sizeBytes,
    })
    sortExploreItems(state.items)
  }

  addAndSelectExploreFileItemIfCurrent(fileAccessPointId: string, folderPath: string, name: string, sizeBytes: number) {
    this.addExploreFileItemIfCurrent(fileAccessPointId, folderPath, name, sizeBytes)
    const state = this.getExploreState(fileAccessPointId)
    if (state.path === folderPath && name) {
      state.rowsSelectedId = [`f:${name}`]
    }
  }

  removeExploreFileItemsIfCurrent(fileAccessPointId: string, folderPath: string, nameList: string[]) {
    const state = this.getExploreState(fileAccessPointId)
    if (state.path !== folderPath || nameList.length === 0) {
      return
    }
    const nameSet = new Set(nameList)
    state.items = state.items.filter((item) => item.isDirectory || !nameSet.has(item.name))
    state.rowsSelectedId = state.rowsSelectedId.filter((rowId) => !nameSet.has(rowId.slice(2)))
  }

  openUploadPopup(fileAccessPointId: string, folderPath: string) {
    if (!this.canWrite) {
      return { isSuccess: false, messageText: 'write permission required' }
    }
    const taskId = createUploadTaskId()
    this.uploadTaskById[taskId] = {
      taskId,
      fileAccessPointId,
      folderPath: String(folderPath || '/'),
      items: [],
      rowsSelectedId: [],
      isUploading: false,
      messageText: '',
      errorText: '',
    }
    this.currentUploadTaskId = taskId
    return { isSuccess: true, messageText: 'upload popup opened' }
  }

  closeUploadPopup() {
    const task = this.currentUploadTask
    if (task?.isUploading) {
      return { isSuccess: false, messageText: 'upload is in progress' }
    }
    if (this.currentUploadTaskId) {
      delete this.uploadTaskById[this.currentUploadTaskId]
    }
    this.currentUploadTaskId = ''
    return { isSuccess: true, messageText: 'upload popup closed' }
  }

  addUploadFiles(fileList: File[] | FileList) {
    const task = this.currentUploadTask
    if (!task || task.isUploading) {
      return
    }
    Array.from(fileList).forEach((file) => {
      const itemId = createUploadTaskId()
      task.items.push({
        itemId,
        file,
        fileName: file.name,
        uploadName: file.name,
        sizeBytes: file.size,
        status: 'to-upload',
        progressPercent: 0,
        isBackendProcessing: false,
        errorText: '',
      })
    })
    task.messageText = task.items.length > 0 ? `${task.items.length} file item(s) ready` : ''
    task.errorText = ''
  }

  setUploadSelectedRowIds(rowIds: string[]) {
    const task = this.currentUploadTask
    if (!task) {
      return
    }
    task.rowsSelectedId = rowIds
  }

  setUploadItemName(itemId: string, uploadName: string) {
    const task = this.currentUploadTask
    const item = task?.items.find((entry) => entry.itemId === itemId)
    if (!item || item.status === 'uploading' || item.status === 'success') {
      return
    }
    item.uploadName = String(uploadName || '').trim()
    item.errorText = ''
    if (item.status === 'error') {
      item.status = 'to-upload'
    }
  }

  deleteSelectedUploadItems() {
    const task = this.currentUploadTask
    if (!task || task.rowsSelectedId.length === 0) {
      return
    }
    const selectedSet = new Set(task.rowsSelectedId)
    task.items = task.items.filter((item) => item.status === 'uploading' || !selectedSet.has(item.itemId))
    task.rowsSelectedId = task.rowsSelectedId.filter((rowId) => task.items.some((item) => item.itemId === rowId))
    task.messageText = `${task.items.length} file item(s) ready`
  }

  async requestUploadItems(mode: 'selected' | 'all') {
    const task = this.currentUploadTask
    if (!this.canWrite) {
      return { isSuccess: false, messageText: 'write permission required' }
    }
    if (!task) {
      return { isSuccess: false, messageText: 'no upload task' }
    }
    if (task.isUploading) {
      return { isSuccess: false, messageText: 'upload is in progress' }
    }
    const selectedSet = new Set(task.rowsSelectedId)
    const itemList = task.items.filter((item) => {
      if (item.status === 'success' || item.status === 'uploading') {
        return false
      }
      if (mode === 'selected') {
        return selectedSet.has(item.itemId)
      }
      return true
    })
    if (itemList.length === 0) {
      return { isSuccess: false, messageText: 'no file items to upload' }
    }
    runInAction(() => {
      task.isUploading = true
      task.messageText = `uploading ${itemList.length} file item(s)`
      task.errorText = ''
    })
    let successCount = 0
    for (const uploadItem of itemList) {
      await this.requestUploadOneItem(task, uploadItem)
      if (uploadItem.status === 'success') {
        successCount += 1
      }
    }
    runInAction(() => {
      task.isUploading = false
      task.messageText = `upload finished: ${successCount}/${itemList.length} success`
    })
    return {
      isSuccess: successCount === itemList.length,
      messageText: `upload finished: ${successCount}/${itemList.length} success`,
    }
  }

  async requestUploadOneItem(task: UploadTaskState, uploadItem: UploadFileItem) {
    const uploadName = String(uploadItem.uploadName || '').trim()
    if (!uploadName) {
      runInAction(() => {
        uploadItem.status = 'error'
        uploadItem.errorText = 'upload file name is required'
        uploadItem.progressPercent = 0
        uploadItem.isBackendProcessing = false
      })
      return
    }
    runInAction(() => {
      uploadItem.status = 'uploading'
      uploadItem.progressPercent = 0
      uploadItem.isBackendProcessing = false
      uploadItem.errorText = ''
    })
    try {
      const data = await this.requestUploadOneFile(task, uploadItem, uploadName)
      runInAction(() => {
        uploadItem.status = 'success'
        uploadItem.progressPercent = 100
        uploadItem.isBackendProcessing = false
        uploadItem.errorText = ''
        this.addExploreFileItemIfCurrent(
          task.fileAccessPointId,
          String(data.folderPath || task.folderPath),
          String(data.name || uploadName),
          Number(data.sizeBytes || uploadItem.sizeBytes),
        )
      })
    } catch (error: unknown) {
      runInAction(() => {
        uploadItem.status = 'error'
        uploadItem.isBackendProcessing = false
        uploadItem.errorText = String(error)
        task.errorText = String(error)
      })
    }
  }

  async requestUploadOneFile(task: UploadTaskState, uploadItem: UploadFileItem, uploadName: string) {
    const formData = new FormData()
    formData.append('fileAccessPointId', task.fileAccessPointId)
    formData.append('path', task.folderPath)
    formData.append('uploadName', uploadName)
    formData.append('file', uploadItem.file, uploadItem.fileName)
    const authToken = String(await authStore.getServiceToken() || '')
    if (authToken) {
      formData.append('authToken', authToken)
    }
    const url = resolveApiUrl('/fap-smb-external/explore/upload')
    runInAction(() => {
      uploadItem.progressPercent = 100
      uploadItem.isBackendProcessing = true
    })
    const response = await fetch(url, {
      method: 'POST',
      body: formData,
      credentials: 'omit',
      cache: 'no-store',
    })
    const responseText = await response.text()
    let responseBody: { code?: number, data?: Record<string, unknown>, message?: string }
    try {
      responseBody = JSON.parse(responseText || '{}')
    } catch (error: unknown) {
      const previewText = responseText.slice(0, 120).replace(/\s+/g, ' ')
      throw Object.assign(
        new Error(`backend response is not JSON (status ${response.status}): ${previewText || String(error)}`),
        { cause: error },
      )
    }
    if (response.status === 401) {
      authStore.clearSessionOnUnauthorized()
      throw new Error(responseBody.message || 'unauthorized')
    }
    if (!response.ok || Number(responseBody.code || 0) < 0) {
      throw new Error(responseBody.message || `request failed: ${response.status}`)
    }
    return responseBody.data || {}
  }

  setTextEditorContent(content: string) {
    this.textEditorContent = content
  }

  closeTextEditor() {
    this.isTextEditorOpen = false
    this.isMarkdownPreviewVisible = false
    this.textEditorPath = ''
    this.textEditorContent = ''
    this.textEditorOriginalContent = ''
    this.textEditorBackupPath = ''
    this.textEditorErrorText = ''
    this.textEditorStatusText = ''
    this.textEditorSizeBytes = 0
    this.isTextEditorDecodeLossy = false
  }

  dismissTextEditorMessage() {
    this.textEditorErrorText = ''
    this.textEditorStatusText = ''
  }

  toggleMarkdownPreview() {
    this.isMarkdownPreviewVisible = !this.isMarkdownPreviewVisible
  }

  setSelected(id: string, panel: 'config' | 'explore') {
    this.selectedId = id
    this.selectedPanel = panel
  }

  setActionButtonGroupScrollLeft(scrollLeft: number) {
    this.actionButtonGroupScrollLeft = Math.max(0, scrollLeft)
  }

  upsertItem(item: FapSmbExternalItem) {
    const itemId = String(item.fileAccessPointId || '')
    if (!itemId) {
      return
    }
    const existingIndex = this.items.findIndex((entry) => entry.fileAccessPointId === itemId)
    if (existingIndex >= 0) {
      Object.assign(this.items[existingIndex], item)
      return
    }
    this.items.push(item)
  }

  removeItem(fileAccessPointId: string) {
    const normalizedId = String(fileAccessPointId || '')
    this.items = this.items.filter((item) => item.fileAccessPointId !== normalizedId)
    delete this.exploreStateByFileAccessPointId[normalizedId]
    if (this.selectedId === normalizedId) {
      this.selectedId = this.items[0]?.fileAccessPointId || ''
      this.selectedPanel = 'config'
    }
  }

  async requestLoadList() {
    if (this.isListLoading) {
      return
    }
    runInAction(() => {
      this.isListLoading = true
      this.errorText = ''
    })
    try {
      const data = await requestAuthenticatedJson('/fap-smb-external/list', { method: 'POST', body: JSON.stringify({}) })
      const items = Array.isArray(data.items) ? (data.items as FapSmbExternalItem[]) : []
      runInAction(() => {
        this.items = items
        const nextIdSet = new Set(items.map((item) => item.fileAccessPointId))
        items.forEach((item) => {
          this.getExploreState(item.fileAccessPointId)
        })
        Object.keys(this.exploreStateByFileAccessPointId).forEach((fileAccessPointId) => {
          if (!nextIdSet.has(fileAccessPointId)) {
            delete this.exploreStateByFileAccessPointId[fileAccessPointId]
          }
        })
        if (!this.selectedId || !items.find((item) => item.fileAccessPointId === this.selectedId)) {
          this.selectedId = items[0]?.fileAccessPointId || ''
          this.selectedPanel = 'config'
        }
      })
      return { isSuccess: true, messageText: 'loaded' }
    } catch (error: unknown) {
      runInAction(() => {
        this.errorText = String(error)
      })
      return { isSuccess: false, messageText: String(error) }
    } finally {
      runInAction(() => {
        this.isListLoading = false
      })
    }
  }

  async requestCreateOne() {
    if (!this.canWrite) {
      return { isSuccess: false, messageText: 'write permission required' }
    }
    if (this.isSaving) {
      return { isSuccess: false, messageText: 'busy' }
    }
    runInAction(() => {
      this.isSaving = true
    })
    try {
      const data = await requestAuthenticatedJson('/fap-smb-external/create', {
        method: 'POST',
        body: JSON.stringify({
          name: `smb_${Date.now()}`,
          metadata: {
            host: '',
            username: '',
            password: '',
            share: '',
            path: '/',
          },
        }),
      })
      const createdItem = data.item as FapSmbExternalItem | undefined
      const createdId = String(data.fileAccessPointId || createdItem?.fileAccessPointId || '')
      if (createdItem) {
        runInAction(() => {
          this.upsertItem(createdItem)
          this.getExploreState(createdItem.fileAccessPointId)
        })
      } else {
        await this.requestLoadList()
      }
      const created = this.items.find((item) => item.fileAccessPointId === createdId) || this.items[this.items.length - 1]
      if (created) {
        this.setSelected(created.fileAccessPointId, 'config')
      }
      return { isSuccess: true, messageText: 'created', fileAccessPointId: created?.fileAccessPointId || createdId }
    } catch (error: unknown) {
      runInAction(() => {
        this.errorText = String(error)
      })
      return { isSuccess: false, messageText: String(error) }
    } finally {
      runInAction(() => {
        this.isSaving = false
      })
    }
  }

  async requestUpdateCurrent(name: string, metadata: Record<string, string>) {
    if (!this.canWrite) {
      return { isSuccess: false, messageText: 'write permission required' }
    }
    if (this.isSaving || !this.selectedItem) {
      return { isSuccess: false, messageText: 'busy or no selection' }
    }
    runInAction(() => {
      this.isSaving = true
    })
    try {
      const data = await requestAuthenticatedJson('/fap-smb-external/update', {
        method: 'POST',
        body: JSON.stringify({
          fileAccessPointId: this.selectedItem.fileAccessPointId,
          name,
          metadata,
        }),
      })
      if (data.item) {
        runInAction(() => {
          this.upsertItem(data.item as FapSmbExternalItem)
        })
      }
      return { isSuccess: true, messageText: 'saved' }
    } catch (error: unknown) {
      runInAction(() => {
        this.errorText = String(error)
      })
      return { isSuccess: false, messageText: String(error) }
    } finally {
      runInAction(() => {
        this.isSaving = false
      })
    }
  }

  startRename(fileAccessPointId: string, surfaceText = 'title') {
    const item = this.items.find((entry) => entry.fileAccessPointId === fileAccessPointId)
    if (!item || item.sourceType === 'config' || item.isInTrashbin) {
      return
    }
    this.renameEditId = item.fileAccessPointId
    this.renameSurfaceText = surfaceText
    this.renameDraftText = item.name
  }

  cancelRename() {
    this.renameEditId = ''
    this.renameSurfaceText = ''
    this.renameDraftText = ''
  }

  async submitRename(fileAccessPointId: string, nextNameRaw?: string) {
    const item = this.items.find((entry) => entry.fileAccessPointId === fileAccessPointId)
    if (!this.canWrite || !item || item.sourceType === 'config' || item.isInTrashbin) {
      this.cancelRename()
      return { isSuccess: false, messageText: 'rename is not allowed' }
    }
    if (this.isRenaming) {
      return { isSuccess: false, messageText: 'rename is in progress' }
    }
    const nextName = String(nextNameRaw ?? this.renameDraftText).trim()
    if (!nextName || nextName === item.name) {
      this.cancelRename()
      return { isSuccess: true, messageText: 'rename cancelled' }
    }
    runInAction(() => {
      this.isRenaming = true
      this.errorText = ''
    })
    try {
      const data = await requestAuthenticatedJson('/fap-smb-external/update', {
        method: 'POST',
        body: JSON.stringify({
          fileAccessPointId: item.fileAccessPointId,
          name: nextName,
          metadata: item.metadata,
        }),
      })
      runInAction(() => {
        if (data.item) {
          this.upsertItem(data.item as FapSmbExternalItem)
        }
        this.cancelRename()
      })
      return { isSuccess: true, messageText: 'renamed' }
    } catch (error: unknown) {
      runInAction(() => {
        this.errorText = String(error)
      })
      return { isSuccess: false, messageText: String(error) }
    } finally {
      runInAction(() => {
        this.isRenaming = false
      })
    }
  }

  async requestDeleteCurrent() {
    return this.requestDeletePermanent(this.selectedItem?.fileAccessPointId || '')
  }

  async requestMoveToTrashbin(fileAccessPointId: string) {
    if (!this.canWrite) {
      return { isSuccess: false, messageText: 'write permission required' }
    }
    const normalizedId = String(fileAccessPointId || '')
    const item = this.items.find((entry) => entry.fileAccessPointId === normalizedId)
    if (this.isDeleting || !item) {
      return { isSuccess: false, messageText: 'busy or no selection' }
    }
    if (item.sourceType === 'config') {
      return { isSuccess: false, messageText: 'config file access point cannot be moved to trashbin' }
    }
    runInAction(() => {
      this.isDeleting = true
    })
    try {
      const data = await requestAuthenticatedJson('/fap-smb-external/trashbin/update', {
        method: 'POST',
        body: JSON.stringify({
          fileAccessPointId: normalizedId,
          isInTrashbin: true,
        }),
      })
      if (data.item) {
        runInAction(() => {
          this.upsertItem(data.item as FapSmbExternalItem)
        })
      }
      return { isSuccess: true, messageText: 'moved to trashbin' }
    } catch (error: unknown) {
      runInAction(() => {
        this.errorText = String(error)
      })
      return { isSuccess: false, messageText: String(error) }
    } finally {
      runInAction(() => {
        this.isDeleting = false
      })
    }
  }

  async requestRestoreFromTrashbin(fileAccessPointId: string) {
    if (!this.canWrite) {
      return { isSuccess: false, messageText: 'write permission required' }
    }
    const normalizedId = String(fileAccessPointId || '')
    const item = this.items.find((entry) => entry.fileAccessPointId === normalizedId)
    if (this.isDeleting || !item) {
      return { isSuccess: false, messageText: 'busy or no selection' }
    }
    if (item.sourceType === 'config') {
      return { isSuccess: false, messageText: 'config file access point cannot be restored' }
    }
    runInAction(() => {
      this.isDeleting = true
    })
    try {
      const data = await requestAuthenticatedJson('/fap-smb-external/trashbin/update', {
        method: 'POST',
        body: JSON.stringify({
          fileAccessPointId: normalizedId,
          isInTrashbin: false,
        }),
      })
      if (data.item) {
        runInAction(() => {
          this.upsertItem(data.item as FapSmbExternalItem)
        })
      }
      return { isSuccess: true, messageText: 'restored' }
    } catch (error: unknown) {
      runInAction(() => {
        this.errorText = String(error)
      })
      return { isSuccess: false, messageText: String(error) }
    } finally {
      runInAction(() => {
        this.isDeleting = false
      })
    }
  }

  async requestDeletePermanent(fileAccessPointId: string) {
    if (!this.canWrite) {
      return { isSuccess: false, messageText: 'write permission required' }
    }
    const normalizedId = String(fileAccessPointId || '')
    const item = this.items.find((entry) => entry.fileAccessPointId === normalizedId)
    if (this.isDeleting || !item) {
      return { isSuccess: false, messageText: 'busy or no selection' }
    }
    if (item.sourceType === 'config') {
      return { isSuccess: false, messageText: 'config file access point cannot be deleted' }
    }
    runInAction(() => {
      this.isDeleting = true
    })
    try {
      await requestAuthenticatedJson('/fap-smb-external/delete', {
        method: 'POST',
        body: JSON.stringify({
          fileAccessPointId: normalizedId,
        }),
      })
      runInAction(() => {
        this.removeItem(normalizedId)
      })
      return { isSuccess: true, messageText: 'deleted' }
    } catch (error: unknown) {
      runInAction(() => {
        this.errorText = String(error)
      })
      return { isSuccess: false, messageText: String(error) }
    } finally {
      runInAction(() => {
        this.isDeleting = false
      })
    }
  }

  async requestCheckConnection(isForceReconnect: boolean, timeoutMs = 8000) {
    if (this.isChecking || !this.selectedItem) {
      return { isSuccess: false, messageText: 'busy or no selection' }
    }
    runInAction(() => {
      this.isChecking = true
    })
    const normalizedTimeoutMs = Number.isFinite(timeoutMs)
      ? Math.max(1000, Math.min(30000, Math.floor(timeoutMs)))
      : 8000
    const abortController = new AbortController()
    const timeoutHandle = window.setTimeout(() => {
      abortController.abort()
    }, normalizedTimeoutMs)
    try {
      const url = isForceReconnect
        ? '/fap-smb-external/connection/reconnect'
        : '/fap-smb-external/connection/check'
      await requestAuthenticatedJson(url, {
        method: 'POST',
        body: JSON.stringify({
          fileAccessPointId: this.selectedItem.fileAccessPointId,
        }),
        signal: abortController.signal,
      })
      await this.requestLoadList()
      return { isSuccess: true, messageText: isForceReconnect ? 'reconnected' : 'checked' }
    } catch (error: unknown) {
      const isTimeoutError = error instanceof DOMException && error.name === 'AbortError'
      runInAction(() => {
        this.errorText = isTimeoutError ? `connection test timeout (${normalizedTimeoutMs}ms)` : String(error)
      })
      return {
        isSuccess: false,
        messageText: isTimeoutError ? `connection test timeout (${normalizedTimeoutMs}ms)` : String(error),
      }
    } finally {
      window.clearTimeout(timeoutHandle)
      runInAction(() => {
        this.isChecking = false
      })
    }
  }

  async requestExplore(fileAccessPointId: string, path: string) {
    const normalizedFileAccessPointId = String(fileAccessPointId || '')
    if (!normalizedFileAccessPointId) {
      return { isSuccess: false, messageText: 'busy or no selection' }
    }
    const state = this.getExploreState(normalizedFileAccessPointId)
    if (state.isExploring) {
      return { isSuccess: false, messageText: 'busy or no selection' }
    }
    runInAction(() => {
      state.isExploring = true
    })
    try {
      const data = await requestAuthenticatedJson('/fap-smb-external/explore/list', {
        method: 'POST',
        body: JSON.stringify({
          fileAccessPointId: normalizedFileAccessPointId,
          path,
        }),
      })
      const items = Array.isArray(data.items) ? (data.items as ExploreItem[]) : []
      runInAction(() => {
        const exploreState = this.getExploreState(normalizedFileAccessPointId)
        exploreState.path = path
        exploreState.items = items
        const existingRowIdSet = new Set(items.map((exploreItem) => `${exploreItem.isDirectory ? 'd' : 'f'}:${exploreItem.name}`))
        exploreState.rowsSelectedId = exploreState.rowsSelectedId.filter((rowId) => existingRowIdSet.has(rowId))
        if (exploreState.editingRowId && !existingRowIdSet.has(exploreState.editingRowId)) {
          exploreState.editingRowId = null
          exploreState.editingName = ''
        }
        if (exploreState.renamingRowId && !existingRowIdSet.has(exploreState.renamingRowId)) {
          exploreState.renamingRowId = null
        }
      })
      return { isSuccess: true, messageText: 'loaded' }
    } catch (error: unknown) {
      runInAction(() => {
        this.errorText = String(error)
      })
      return { isSuccess: false, messageText: String(error) }
    } finally {
      runInAction(() => {
        this.getExploreState(normalizedFileAccessPointId).isExploring = false
      })
    }
  }

  async requestRenameExploreItem(fileAccessPointId: string, targetPath: string, nextName: string, rowId: string) {
    if (!this.canWrite) {
      return { isSuccess: false, messageText: 'write permission required' }
    }
    const state = this.getExploreState(fileAccessPointId)
    if (state.renamingRowId) {
      return { isSuccess: false, messageText: 'rename is in progress' }
    }
    const normalizedNextName = String(nextName || '').trim()
    if (!normalizedNextName) {
      return { isSuccess: false, messageText: 'name is required' }
    }
    runInAction(() => {
      state.renamingRowId = rowId
    })
    try {
      await requestAuthenticatedJson('/fap-smb-external/explore/rename', {
        method: 'POST',
        body: JSON.stringify({
          fileAccessPointId,
          path: targetPath,
          nextName: normalizedNextName,
        }),
      })
      await this.requestExplore(fileAccessPointId, state.path)
      runInAction(() => {
        state.editingRowId = null
        state.editingName = ''
      })
      return { isSuccess: true, messageText: `renamed to ${normalizedNextName}` }
    } catch (error: unknown) {
      runInAction(() => {
        this.errorText = String(error)
      })
      return { isSuccess: false, messageText: String(error) }
    } finally {
      runInAction(() => {
        state.renamingRowId = null
      })
    }
  }

  async requestCreateEmptyExploreFile(fileAccessPointId: string, folderPath: string, suffix: string): Promise<{ isSuccess: boolean, messageText: string, rowId: string }> {
    if (!this.canWrite) {
      return { isSuccess: false, messageText: 'write permission required', rowId: '' }
    }
    if (this.isCreatingNewFile) {
      return { isSuccess: false, messageText: 'new file creation is in progress', rowId: '' }
    }
    const normalizedSuffix = String(suffix || '').trim()
    if (!normalizedSuffix) {
      return { isSuccess: false, messageText: 'suffix is required', rowId: '' }
    }
    runInAction(() => {
      this.isCreatingNewFile = true
      this.errorText = ''
    })
    try {
      const data = await requestAuthenticatedJson('/fap-smb-external/explore/new-file', {
        method: 'POST',
        body: JSON.stringify({
          fileAccessPointId,
          path: folderPath,
          suffix: normalizedSuffix,
        }),
      })
      const name = String(data.name || '')
      const sizeBytes = Number(data.sizeBytes || 0)
      runInAction(() => {
        this.addAndSelectExploreFileItemIfCurrent(fileAccessPointId, folderPath, name, sizeBytes)
      })
      return {
        isSuccess: true,
        messageText: `created ${name || 'new file'}`,
        rowId: name ? `f:${name}` : '',
      }
    } catch (error: unknown) {
      runInAction(() => {
        this.errorText = String(error)
      })
      return { isSuccess: false, messageText: String(error), rowId: '' }
    } finally {
      runInAction(() => {
        this.isCreatingNewFile = false
      })
    }
  }

  async requestDownloadExploreFile(fileAccessPointId: string, targetPath: string) {
    const result = await this.requestExploreFileBlob(fileAccessPointId, targetPath)
    if (!result.isSuccess || !result.blob) {
      return { isSuccess: false, messageText: result.messageText }
    }
    const downloadUrl = URL.createObjectURL(result.blob)
    const anchor = document.createElement('a')
    anchor.href = downloadUrl
    anchor.download = getPathName(targetPath) || 'download.bin'
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    URL.revokeObjectURL(downloadUrl)
    return { isSuccess: true, messageText: `Downloaded: ${targetPath}` }
  }

  async requestExploreFileBlob(fileAccessPointId: string, targetPath: string): Promise<{ isSuccess: boolean, messageText: string, blob?: Blob }> {
    const response = await requestAuthenticatedBlob('/fap-smb-external/explore/download', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        fileAccessPointId,
        path: targetPath,
      }),
    })
    const blob = await response.blob()
    return { isSuccess: true, messageText: 'loaded', blob }
  }

  async requestOpenTextEditor(fileAccessPointId: string, targetPath: string) {
    if (!this.canWrite) {
      return { isSuccess: false, messageText: 'write permission required' }
    }
    if (this.isTextEditorLoading || this.isTextEditorSaving) {
      return { isSuccess: false, messageText: 'text editor is busy' }
    }
    runInAction(() => {
      this.isTextEditorLoading = true
      this.textEditorErrorText = ''
      this.textEditorStatusText = 'creating backup'
    })
    try {
      const data = await requestAuthenticatedJson('/fap-smb-external/explore/text/open', {
        method: 'POST',
        body: JSON.stringify({
          fileAccessPointId,
          path: targetPath,
        }),
      })
      const content = String(data.content || '')
      const path = String(data.path || targetPath)
      runInAction(() => {
        const backupName = String(data.backupName || getPathName(String(data.backupPath || '')))
        const backupSizeBytes = Number(data.backupSizeBytes || data.sizeBytes || 0)
        this.addExploreFileItemIfCurrent(fileAccessPointId, buildParentPath(path), backupName, backupSizeBytes)
        this.isTextEditorOpen = true
        this.textEditorFileAccessPointId = fileAccessPointId
        this.textEditorPath = path
        this.textEditorContent = content
        this.textEditorOriginalContent = content
        this.textEditorBackupPath = String(data.backupPath || '')
        this.textEditorSizeBytes = Number(data.sizeBytes || 0)
        this.textEditorMaxSizeBytes = Number(data.maxSizeBytes || TEXT_EDITOR_MAX_SIZE_BYTES)
        this.isTextEditorDecodeLossy = data.isDecodeLossy === true
        this.isMarkdownPreviewVisible = path.toLowerCase().endsWith('.md') || path.toLowerCase().endsWith('.markdown')
        this.textEditorStatusText = this.textEditorBackupPath ? `backup created: ${this.textEditorBackupPath}` : 'loaded'
      })
      return { isSuccess: true, messageText: 'opened' }
    } catch (error: unknown) {
      const messageText = String(error)
      runInAction(() => {
        this.textEditorErrorText = messageText
        this.textEditorStatusText = ''
      })
      return { isSuccess: false, messageText }
    } finally {
      runInAction(() => {
        this.isTextEditorLoading = false
      })
    }
  }

  async requestSaveTextEditor() {
    if (!this.canWrite) {
      return { isSuccess: false, messageText: 'write permission required' }
    }
    if (this.isTextEditorSaving || this.isTextEditorLoading) {
      return { isSuccess: false, messageText: 'text editor is busy' }
    }
    if (!this.textEditorFileAccessPointId || !this.textEditorPath) {
      return { isSuccess: false, messageText: 'no text file is open' }
    }
    runInAction(() => {
      this.isTextEditorSaving = true
      this.textEditorErrorText = ''
      this.textEditorStatusText = 'saving'
    })
    try {
      const data = await requestAuthenticatedJson('/fap-smb-external/explore/text/save', {
        method: 'POST',
        body: JSON.stringify({
          fileAccessPointId: this.textEditorFileAccessPointId,
          path: this.textEditorPath,
          content: this.textEditorContent,
        }),
      })
      const content = String(data.content || '')
      runInAction(() => {
        this.textEditorContent = content
        this.textEditorOriginalContent = content
        this.textEditorSizeBytes = Number(data.sizeBytes || 0)
        this.textEditorStatusText = 'saved'
      })
      return { isSuccess: true, messageText: 'saved' }
    } catch (error: unknown) {
      const messageText = String(error)
      runInAction(() => {
        this.textEditorErrorText = messageText
        this.textEditorStatusText = ''
      })
      return { isSuccess: false, messageText }
    } finally {
      runInAction(() => {
        this.isTextEditorSaving = false
      })
    }
  }

  async requestCleanTextBackups(folderPath: string) {
    if (!this.canWrite) {
      return { isSuccess: false, messageText: 'write permission required' }
    }
    if (!this.selectedItem) {
      return { isSuccess: false, messageText: 'busy or no selection' }
    }
    const fileAccessPointId = this.selectedItem.fileAccessPointId
    try {
      const data = await requestAuthenticatedJson('/fap-smb-external/explore/text/clean-bak', {
        method: 'POST',
        body: JSON.stringify({
          fileAccessPointId,
          path: folderPath,
        }),
      })
      const removedNames = Array.isArray(data.removedNames)
        ? data.removedNames.map((name) => String(name || '')).filter((name) => name)
        : []
      runInAction(() => {
        this.removeExploreFileItemsIfCurrent(fileAccessPointId, String(data.path || folderPath), removedNames)
      })
      return {
        isSuccess: true,
        messageText: `removed ${Number(data.removedCount || 0)} backup files`,
      }
    } catch (error: unknown) {
      return { isSuccess: false, messageText: String(error) }
    }
  }

  closeZipWebSocket() {
    if (this.zipWebSocket) {
      this.zipWebSocket.close()
      this.zipWebSocket = null
    }
  }

  stopZipStatusPolling() {
    if (this.zipStatusPollingTimer !== null) {
      window.clearInterval(this.zipStatusPollingTimer)
      this.zipStatusPollingTimer = null
    }
  }

  async requestZipStatus(taskId: string) {
    const params = new URLSearchParams({ taskId })
    const data = await requestAuthenticatedJson(`/fap-smb-external/zip/status?${params.toString()}`)
    return {
      status: String(data.status || ''),
      statusMessage: String(data.statusMessage || ''),
      errorText: String(data.errorText || ''),
    }
  }

  startZipStatusPolling(taskId: string) {
    if (this.zipStatusPollingTimer !== null) {
      return
    }
    const checkStatus = async () => {
      try {
        const status = await this.requestZipStatus(taskId)
        if (status.status === 'success') {
          this.stopZipStatusPolling()
          await this.requestDownloadZip(taskId)
          runInAction(() => {
            this.isZipRunning = false
            this.zipLatestLogText = status.statusMessage || 'zip build completed'
          })
          return
        }
        if (status.status === 'failed' || status.status === 'aborted') {
          this.stopZipStatusPolling()
          runInAction(() => {
            this.isZipRunning = false
            this.zipLatestLogText = status.errorText || status.statusMessage || status.status
            if (status.status === 'failed') {
              this.errorText = this.zipLatestLogText
            }
          })
        }
      } catch (error: unknown) {
        runInAction(() => {
          this.errorText = String(error)
        })
      }
    }
    this.zipStatusPollingTimer = window.setInterval(() => {
      checkStatus()
    }, 1000)
    checkStatus()
  }

  async requestDownloadZip(taskId: string) {
    const params = new URLSearchParams({ taskId })
    const response = await requestAuthenticatedBlob(`/fap-smb-external/zip/download?${params.toString()}`)
    const blob = await response.blob()
    const downloadUrl = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = downloadUrl
    anchor.download = `${taskId}.zip`
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    URL.revokeObjectURL(downloadUrl)
  }

  async connectZipWebSocket(taskId: string) {
    this.closeZipWebSocket()
    this.stopZipStatusPolling()
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
    const authToken = String(await authStore.getServiceToken() || '')
    const wsUrl = `${protocol}//${window.location.host}${withAuthQuery(
      resolveApiUrl(`/fap-smb-external/zip/ws/${encodeURIComponent(taskId)}`),
      authToken,
    )}`
    const ws = new WebSocket(wsUrl)
    this.zipWebSocket = ws
    ws.onmessage = (event) => {
      try {
        const body = JSON.parse(String(event.data || '{}')) as {
          type?: string
          status?: string
          messageText?: string
        }
        if (body.type === 'log') {
          runInAction(() => {
            this.zipLatestLogText = String(body.messageText || '')
          })
          return
        }
        if (body.type === 'status') {
          const statusText = String(body.status || '')
          const messageText = String(body.messageText || '')
          runInAction(() => {
            this.zipStatusText = messageText
            this.zipLatestLogText = messageText || this.zipLatestLogText
          })
          if (statusText === 'success') {
            this.requestDownloadZip(taskId)
              .catch((error: unknown) => {
                runInAction(() => {
                  this.errorText = String(error)
                })
              })
              .finally(() => {
                runInAction(() => {
                  this.isZipRunning = false
                })
                this.stopZipStatusPolling()
                this.closeZipWebSocket()
              })
            return
          }
          if (statusText === 'failed' || statusText === 'aborted') {
            runInAction(() => {
              this.isZipRunning = false
              if (statusText === 'failed') {
                this.errorText = messageText || 'zip process failed'
              }
            })
            this.stopZipStatusPolling()
            this.closeZipWebSocket()
          }
        }
      } catch (error: unknown) {
        runInAction(() => {
          this.errorText = String(error)
          this.zipLatestLogText = 'zip websocket parse error, fallback to status polling'
        })
        this.startZipStatusPolling(taskId)
        this.closeZipWebSocket()
      }
    }
    ws.onerror = () => {
      runInAction(() => {
        this.zipLatestLogText = 'zip websocket disconnected, checking status'
      })
      this.startZipStatusPolling(taskId)
      this.closeZipWebSocket()
    }
    ws.onclose = () => {
      if (this.isZipRunning) {
        this.startZipStatusPolling(taskId)
      }
    }
  }

  async requestStartZip(path: string, isDirectory = true) {
    if (this.isZipRunning || !this.selectedItem) {
      return { isSuccess: false, messageText: 'busy or no selection' }
    }
    runInAction(() => {
      this.isZipRunning = true
      this.zipTaskId = ''
      this.zipLatestLogText = 'starting zip process'
      this.zipStatusText = ''
    })
    try {
      const data = await requestAuthenticatedJson('/fap-smb-external/zip/start', {
        method: 'POST',
        body: JSON.stringify({
          fileAccessPointId: this.selectedItem.fileAccessPointId,
          path,
          isDirectory,
        }),
      })
      const taskId = String(data.taskId || '')
      runInAction(() => {
        this.zipTaskId = taskId
      })
      await this.connectZipWebSocket(taskId)
      return { isSuccess: true, messageText: 'zip started' }
    } catch (error: unknown) {
      runInAction(() => {
        this.isZipRunning = false
        this.errorText = String(error)
      })
      this.stopZipStatusPolling()
      return { isSuccess: false, messageText: String(error) }
    }
  }

  async requestAbortZip() {
    if (!this.zipTaskId) {
      return { isSuccess: false, messageText: 'no zip task' }
    }
    try {
      await requestAuthenticatedJson('/fap-smb-external/zip/abort', {
        method: 'POST',
        body: JSON.stringify({
          taskId: this.zipTaskId,
        }),
      })
      runInAction(() => {
        this.zipLatestLogText = 'aborting zip process'
      })
      return { isSuccess: true, messageText: 'aborting' }
    } catch (error: unknown) {
      runInAction(() => {
        this.errorText = String(error)
      })
      return { isSuccess: false, messageText: String(error) }
    }
  }
}

export const fapSmbExternalStore = new FapSmbExternalStore()
