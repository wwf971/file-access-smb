import { makeAutoObservable, runInAction } from 'mobx'
import {
  requestAuthenticatedBlob,
  requestAuthenticatedFormData,
  requestAuthenticatedJson,
} from '../../apiRequest'
import { fapSmbExternalStore } from './fapSmbExternalStore'
import { taskStore } from './taskStore'

export const STORAGE_LAYOUT_ITEMS = [
  { id: 'year', label: 'Year', example: '2026/file' },
  { id: 'year/month', label: 'Year / month', example: '2026/05/file' },
  { id: 'yearMonth/day', label: 'Year-month / day', example: '202605/05/file' },
] as const

export type FapSmbInternalTimeItem = {
  fileAccessPointId: string
  name: string
  fileAccessPointType: 'smb/internal/time'
  fileAccessPointSmbExternalInfo: {
    id?: string
    name?: string
  }
  pathRoot: string
  metadata: Record<string, unknown>
  fileTableName: string
  sourceType: 'database'
  isDeletable: boolean
  createdAt: string
  updatedAt: string
}

export type FapSmbInternalTimeFileItem = {
  fileId: string
  fileName: string
  timeText: string
  timeAt: string
  timeAtTimezone: number
  nameRest: string
  fileType: string
  sizeBytes: number
  metadata: Record<string, unknown>
  isDeleted: boolean
  createdAt: string
  updatedAt: string
  deletedAt: string
}

export type FapSmbInternalTimeConfigDraft = {
  name: string
  pathRoot: string
  externalRefMode: 'id' | 'name'
  externalRefValue: string
  storageLayout: string
  metadataText: string
}

export type FapSmbInternalTimeMessageState = {
  status: 'idle' | 'loading' | 'success' | 'error'
  messageText: string
}

class FapSmbInternalTimeStore {
  isListLoading = false
  isSaving = false
  isDeleting = false
  isFileListLoading = false
  isFileUpdating = false
  isTaskSubmitting = false
  errorText = ''
  items: FapSmbInternalTimeItem[] = []
  selectedId = ''
  selectedPanel: 'config' | 'explore' = 'config'
  configDraftById: Record<string, FapSmbInternalTimeConfigDraft> = {}
  messageStateById: Record<string, FapSmbInternalTimeMessageState> = {}
  fileItemsById: Record<string, FapSmbInternalTimeFileItem[]> = {}
  fileSelectedIdsById: Record<string, string[]> = {}
  pageIndexById: Record<string, number> = {}
  pageSizeById: Record<string, number> = {}
  totalCountById: Record<string, number> = {}
  timeStartById: Record<string, string> = {}
  timeEndById: Record<string, string> = {}
  nameRestDraftByFileId: Record<string, string> = {}
  deleteConfirmTypeById: Record<string, '' | 'accessPoint' | 'file'> = {}
  uploadFileById: Record<string, File | null> = {}
  replaceFileById: Record<string, File | null> = {}
  nearbyItemsById: Record<string, {
    current: FapSmbInternalTimeFileItem | null
    previousItems: FapSmbInternalTimeFileItem[]
    nextItems: FapSmbInternalTimeFileItem[]
  }> = {}

  constructor() {
    makeAutoObservable(this, {}, { autoBind: true })
  }

  get canWrite() {
    return fapSmbExternalStore.canWrite
  }

  get selectedItem() {
    return this.items.find((item) => item.fileAccessPointId === this.selectedId) || null
  }

  get selectedConfigDraft() {
    return this.selectedItem ? this.getConfigDraft(this.selectedItem.fileAccessPointId) : null
  }

  get selectedMessageState() {
    return this.getMessageState(this.selectedId)
  }

  get selectedFileItems() {
    return this.fileItemsById[this.selectedId] || []
  }

  get selectedFileIds() {
    return this.fileSelectedIdsById[this.selectedId] || []
  }

  get selectedFileItem() {
    const fileId = this.selectedFileIds[0] || ''
    return this.selectedFileItems.find((item) => item.fileId === fileId) || null
  }

  get selectedPageIndex() {
    return this.pageIndexById[this.selectedId] || 0
  }

  get selectedPageSize() {
    return this.pageSizeById[this.selectedId] || 50
  }

  get selectedTotalCount() {
    return this.totalCountById[this.selectedId] || 0
  }

  get selectedPageCount() {
    return Math.max(1, Math.ceil(this.selectedTotalCount / this.selectedPageSize))
  }

  get selectedNearbyItems() {
    return this.nearbyItemsById[this.selectedId] || {
      current: null,
      previousItems: [],
      nextItems: [],
    }
  }

  getConfigDraft(fileAccessPointId: string) {
    if (!this.configDraftById[fileAccessPointId]) {
      const item = this.items.find((candidate) => candidate.fileAccessPointId === fileAccessPointId)
      const externalInfo = item?.fileAccessPointSmbExternalInfo || {}
      const metadataEditable = { ...(item?.metadata || {}) }
      delete metadataEditable.fileAccessPointSmbExternalInfo
      delete metadataEditable.pathRoot
      delete metadataEditable.storageLayout
      this.configDraftById[fileAccessPointId] = {
        name: item?.name || '',
        pathRoot: item?.pathRoot || '/',
        externalRefMode: externalInfo.name ? 'name' : 'id',
        externalRefValue: String(externalInfo.name || externalInfo.id || ''),
        storageLayout: String(item?.metadata?.storageLayout || 'year/month'),
        metadataText: JSON.stringify(metadataEditable, null, 2),
      }
    }
    return this.configDraftById[fileAccessPointId]
  }

  getMessageState(fileAccessPointId: string) {
    if (!this.messageStateById[fileAccessPointId]) {
      this.messageStateById[fileAccessPointId] = { status: 'idle', messageText: '' }
    }
    return this.messageStateById[fileAccessPointId]
  }

  setMessageState(fileAccessPointId: string, state: FapSmbInternalTimeMessageState) {
    this.messageStateById[fileAccessPointId] = state
  }

  setSelected(fileAccessPointId: string, panel: 'config' | 'explore') {
    this.selectedId = fileAccessPointId
    this.selectedPanel = panel
    this.deleteConfirmTypeById[fileAccessPointId] = ''
    this.getConfigDraft(fileAccessPointId)
  }

  setConfigField(field: keyof FapSmbInternalTimeConfigDraft, value: string) {
    const draft = this.selectedConfigDraft
    if (draft) {
      draft[field] = value as never
    }
  }

  setSelectedFileIds(fileAccessPointId: string, fileIds: string[]) {
    this.fileSelectedIdsById[fileAccessPointId] = fileIds
    fileIds.forEach((fileId) => {
      const fileItem = (this.fileItemsById[fileAccessPointId] || []).find((item) => item.fileId === fileId)
      if (fileItem && this.nameRestDraftByFileId[fileId] === undefined) {
        this.nameRestDraftByFileId[fileId] = fileItem.nameRest
      }
    })
  }

  setNameRestDraft(fileId: string, value: string) {
    this.nameRestDraftByFileId[fileId] = value
  }

  setUploadFile(file: File | null) {
    if (this.selectedId) {
      this.uploadFileById[this.selectedId] = file
    }
  }

  setReplaceFile(file: File | null) {
    if (this.selectedId) {
      this.replaceFileById[this.selectedId] = file
    }
  }

  setTimeRange(field: 'start' | 'end', value: string) {
    if (field === 'start') {
      this.timeStartById[this.selectedId] = value
    } else {
      this.timeEndById[this.selectedId] = value
    }
  }

  setDeleteConfirmType(type: '' | 'accessPoint' | 'file') {
    if (this.selectedId) {
      this.deleteConfirmTypeById[this.selectedId] = type
    }
  }

  async requestLoadList() {
    if (this.isListLoading) return { code: -1, message: 'list loading' }
    this.isListLoading = true
    this.errorText = ''
    try {
      const data = await requestAuthenticatedJson('/fap-smb-internal-time/list', {
        method: 'POST',
        body: JSON.stringify({}),
      })
      const items = Array.isArray(data.items) ? data.items as FapSmbInternalTimeItem[] : []
      runInAction(() => {
        this.items = items
        items.forEach((item) => {
          delete this.configDraftById[item.fileAccessPointId]
          this.getConfigDraft(item.fileAccessPointId)
        })
        if (!items.some((item) => item.fileAccessPointId === this.selectedId)) {
          this.selectedId = items[0]?.fileAccessPointId || ''
          this.selectedPanel = 'config'
        }
      })
      return { code: 0, message: 'loaded' }
    } catch (error: unknown) {
      runInAction(() => {
        this.errorText = String(error)
      })
      return { code: -1, message: String(error) }
    } finally {
      runInAction(() => {
        this.isListLoading = false
      })
    }
  }

  async requestCreateOne() {
    const externalItem = fapSmbExternalStore.items[0]
    if (!this.canWrite || !externalItem) {
      return { code: -1, message: externalItem ? 'write permission required' : 'create SMB external access point first' }
    }
    this.isSaving = true
    this.errorText = ''
    try {
      const data = await requestAuthenticatedJson('/fap-smb-internal-time/create', {
        method: 'POST',
        body: JSON.stringify({
          name: `smb_internal_time_${Date.now()}`,
          pathRoot: '/',
          fileAccessPointSmbExternalInfo: { id: externalItem.fileAccessPointId },
          storageLayout: 'year/month',
          metadata: {},
        }),
      })
      await this.requestLoadList()
      const createdId = String(data.fileAccessPointId || '')
      if (createdId) this.setSelected(createdId, 'config')
      return { code: 0, message: 'created' }
    } catch (error: unknown) {
      runInAction(() => {
        this.errorText = String(error)
      })
      return { code: -1, message: String(error) }
    } finally {
      runInAction(() => {
        this.isSaving = false
      })
    }
  }

  async requestSaveCurrent() {
    const item = this.selectedItem
    const draft = this.selectedConfigDraft
    if (!item || !draft || !this.canWrite) return { code: -1, message: 'cannot save' }
    this.isSaving = true
    try {
      const metadataParsed = draft.metadataText.trim() ? JSON.parse(draft.metadataText) : {}
      if (!metadataParsed || typeof metadataParsed !== 'object' || Array.isArray(metadataParsed)) {
        throw new Error('metadata should be a JSON object')
      }
      await requestAuthenticatedJson('/fap-smb-internal-time/update', {
        method: 'POST',
        body: JSON.stringify({
          fileAccessPointId: item.fileAccessPointId,
          name: draft.name,
          pathRoot: draft.pathRoot,
          storageLayout: draft.storageLayout,
          fileAccessPointSmbExternalInfo: {
            [draft.externalRefMode]: draft.externalRefValue,
          },
          metadata: metadataParsed,
        }),
      })
      await this.requestLoadList()
      return { code: 0, message: 'saved' }
    } catch (error: unknown) {
      return { code: -1, message: String(error) }
    } finally {
      runInAction(() => {
        this.isSaving = false
      })
    }
  }

  async requestDeleteCurrent() {
    const item = this.selectedItem
    if (!item || !this.canWrite) return { code: -1, message: 'cannot delete' }
    this.isDeleting = true
    try {
      await requestAuthenticatedJson('/fap-smb-internal-time/delete', {
        method: 'POST',
        body: JSON.stringify({ fileAccessPointId: item.fileAccessPointId }),
      })
      await this.requestLoadList()
      return { code: 0, message: 'deleted' }
    } catch (error: unknown) {
      return { code: -1, message: String(error) }
    } finally {
      runInAction(() => {
        this.isDeleting = false
      })
    }
  }

  async requestLoadFiles(pageIndex = this.selectedPageIndex) {
    if (!this.selectedId || this.isFileListLoading) return { code: -1, message: 'cannot load' }
    const fileAccessPointId = this.selectedId
    this.isFileListLoading = true
    try {
      const data = await requestAuthenticatedJson('/fap-smb-internal-time/file/list', {
        method: 'POST',
        body: JSON.stringify({
          fileAccessPointId,
          pageIndex,
          pageSize: this.selectedPageSize,
          timeStart: this.timeStartById[fileAccessPointId] || '',
          timeEnd: this.timeEndById[fileAccessPointId] || '',
        }),
      })
      const items = Array.isArray(data.items) ? data.items as FapSmbInternalTimeFileItem[] : []
      runInAction(() => {
        this.fileItemsById[fileAccessPointId] = items
        this.pageIndexById[fileAccessPointId] = Number(data.pageIndex || 0)
        this.totalCountById[fileAccessPointId] = Number(data.totalCount || 0)
        this.fileSelectedIdsById[fileAccessPointId] = (this.fileSelectedIdsById[fileAccessPointId] || [])
          .filter((fileId) => items.some((item) => item.fileId === fileId))
        this.nearbyItemsById[fileAccessPointId] = {
          current: null,
          previousItems: [],
          nextItems: [],
        }
      })
      return { code: 0, message: 'loaded' }
    } catch (error: unknown) {
      return { code: -1, message: String(error) }
    } finally {
      runInAction(() => {
        this.isFileListLoading = false
      })
    }
  }

  async requestNearby(fileId = this.selectedFileItem?.fileId || '') {
    if (!this.selectedId || !fileId) return { code: -1, message: 'select one file' }
    const fileAccessPointId = this.selectedId
    try {
      const data = await requestAuthenticatedJson('/fap-smb-internal-time/file/nearby', {
        method: 'POST',
        body: JSON.stringify({
          fileAccessPointId,
          fileId,
          previousCount: 10,
          nextCount: 10,
        }),
      })
      runInAction(() => {
        this.nearbyItemsById[fileAccessPointId] = {
          current: data.current as FapSmbInternalTimeFileItem,
          previousItems: Array.isArray(data.previousItems) ? data.previousItems as FapSmbInternalTimeFileItem[] : [],
          nextItems: Array.isArray(data.nextItems) ? data.nextItems as FapSmbInternalTimeFileItem[] : [],
        }
      })
      return { code: 0, message: 'nearby files loaded' }
    } catch (error: unknown) {
      return { code: -1, message: String(error) }
    }
  }

  async requestUpdateNameRest(nameRest = this.selectedFileItem
    ? this.nameRestDraftByFileId[this.selectedFileItem.fileId] ?? this.selectedFileItem.nameRest
    : '') {
    const fileItem = this.selectedFileItem
    if (!fileItem || !this.canWrite) return { code: -1, message: 'select one file' }
    this.isFileUpdating = true
    try {
      await requestAuthenticatedJson('/fap-smb-internal-time/file/name-rest/update', {
        method: 'POST',
        body: JSON.stringify({
          fileAccessPointId: this.selectedId,
          fileId: fileItem.fileId,
          nameRest,
        }),
      })
      await this.requestLoadFiles()
      runInAction(() => {
        this.nameRestDraftByFileId[fileItem.fileId] = nameRest
      })
      return { code: 0, message: 'name updated' }
    } catch (error: unknown) {
      return { code: -1, message: String(error) }
    } finally {
      runInAction(() => {
        this.isFileUpdating = false
      })
    }
  }

  async requestDeleteSelectedFile() {
    const fileItem = this.selectedFileItem
    if (!fileItem || !this.canWrite) return { code: -1, message: 'select one file' }
    this.isFileUpdating = true
    try {
      await requestAuthenticatedJson('/fap-smb-internal-time/file/delete', {
        method: 'POST',
        body: JSON.stringify({
          fileAccessPointId: this.selectedId,
          fileId: fileItem.fileId,
        }),
      })
      await this.requestLoadFiles()
      this.setDeleteConfirmType('')
      return { code: 0, message: 'file deleted' }
    } catch (error: unknown) {
      return { code: -1, message: String(error) }
    } finally {
      runInAction(() => {
        this.isFileUpdating = false
      })
    }
  }

  async requestUploadFile() {
    const fileAccessPointId = this.selectedId
    const file = this.uploadFileById[fileAccessPointId]
    if (!file || !this.canWrite) return { code: -1, message: 'choose a time-prefixed file' }
    this.isFileUpdating = true
    try {
      const formData = new FormData()
      formData.set('fileAccessPointId', fileAccessPointId)
      formData.set('fileName', file.name)
      formData.set('file', file, file.name)
      await requestAuthenticatedFormData('/fap-smb-internal-time/file/upload', formData)
      runInAction(() => {
        this.uploadFileById[fileAccessPointId] = null
      })
      if (this.selectedId === fileAccessPointId) {
        await this.requestLoadFiles(0)
      }
      return { code: 0, message: `uploaded ${file.name}` }
    } catch (error: unknown) {
      return { code: -1, message: String(error) }
    } finally {
      runInAction(() => {
        this.isFileUpdating = false
      })
    }
  }

  async requestReplaceSelectedFile() {
    const fileAccessPointId = this.selectedId
    const fileItem = this.selectedFileItem
    const file = this.replaceFileById[fileAccessPointId]
    if (!fileItem || !file || !this.canWrite) return { code: -1, message: 'select a managed file and replacement file' }
    this.isFileUpdating = true
    try {
      const formData = new FormData()
      formData.set('fileAccessPointId', fileAccessPointId)
      formData.set('fileId', fileItem.fileId)
      formData.set('file', file, file.name)
      await requestAuthenticatedFormData('/fap-smb-internal-time/file/replace', formData)
      runInAction(() => {
        this.replaceFileById[fileAccessPointId] = null
      })
      if (this.selectedId === fileAccessPointId) {
        await this.requestLoadFiles()
      }
      return { code: 0, message: `replaced bytes for ${fileItem.fileName}` }
    } catch (error: unknown) {
      return { code: -1, message: String(error) }
    } finally {
      runInAction(() => {
        this.isFileUpdating = false
      })
    }
  }

  async requestDownloadSelectedFile() {
    const fileItem = this.selectedFileItem
    if (!fileItem) return { code: -1, message: 'select one file' }
    try {
      const response = await requestAuthenticatedBlob('/fap-smb-internal-time/file/download', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileAccessPointId: this.selectedId,
          fileId: fileItem.fileId,
        }),
      })
      const url = URL.createObjectURL(await response.blob())
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = fileItem.fileName
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      URL.revokeObjectURL(url)
      return { code: 0, message: 'download started' }
    } catch (error: unknown) {
      return { code: -1, message: String(error) }
    }
  }

  async requestSubmitMaintenance(taskKind: 'initialize' | 'normalize', isDryRun: boolean) {
    if (!this.selectedItem || !this.canWrite) return { code: -1, message: 'cannot submit task' }
    this.isTaskSubmitting = true
    try {
      const draft = this.selectedConfigDraft
      const storageLayoutSaved = String(this.selectedItem.metadata.storageLayout || 'year/month')
      const path = taskKind === 'initialize'
        ? '/fap-smb-internal-time/file/initialize'
        : '/fap-smb-internal-time/file/storage/normalize'
      const data = await requestAuthenticatedJson(path, {
        method: 'POST',
        body: JSON.stringify({
          fileAccessPointId: this.selectedId,
          storageLayout: taskKind === 'normalize' ? storageLayoutSaved : draft?.storageLayout || storageLayoutSaved,
          isDryRun,
        }),
      })
      await taskStore.requestLoadList()
      return { code: 0, message: `task submitted: ${String(data.taskId || '')}` }
    } catch (error: unknown) {
      return { code: -1, message: String(error) }
    } finally {
      runInAction(() => {
        this.isTaskSubmitting = false
      })
    }
  }
}

export const fapSmbInternalTimeStore = new FapSmbInternalTimeStore()
