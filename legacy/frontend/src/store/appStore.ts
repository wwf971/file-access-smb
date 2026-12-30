import { makeAutoObservable } from 'mobx'
import { createAuthStore } from '@wwf971/react-comp-misc'
import { requestAuthenticatedJson } from '../../apiRequest'
import { resolveApiUrl } from '../../publicPath'
import { fapSmbExternalStore } from './fapSmbExternalStore'
import { fapSmbInternalStore } from './fapSmbInternalStore'
import { fapSmbInternalTimeStore } from './fapSmbInternalTimeStore'
import { serviceStore } from './serviceStore'

type ApiResponse<T = Record<string, unknown>> = {
  code: number
  data?: T
  message?: string
}

async function requestJsonData(url: string, options: RequestInit = {}) {
  const response = await fetch(resolveApiUrl(url), {
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
    },
    ...options,
  })
  const body = (await response.json()) as ApiResponse
  if (!response.ok || body.code < 0) {
    throw new Error(body.message || `request failed: ${response.status}`)
  }
  return body.data || {}
}

export const authStore = createAuthStore({
  storageKey: 'file-access-smb-auth-token',
  autoLoginStorageKey: 'file-access-smb-auto-login-enabled',
  requestJsonData,
  loginSuccessMessage: 'Login success',
  logoutSuccessMessage: 'Logged out',
})

export const PAGE_KEY = {
  serviceMetadata: 'service-metadata',
  serviceBasicInfo: 'service-basic-info',
  serviceTask: 'service-task',
  fapSmbExternalOverview: 'fap-smb-external-overview',
  fapSmbExternalConfig: 'fap-smb-external-config',
  fapSmbExternalExplore: 'fap-smb-external-explore',
  fapSmbInternalOverview: 'fap-smb-internal-overview',
  fapSmbInternalConfig: 'fap-smb-internal-config',
  fapSmbInternalExplore: 'fap-smb-internal-explore',
  fapSmbInternalTimeOverview: 'fap-smb-internal-time-overview',
  fapSmbInternalTimeConfig: 'fap-smb-internal-time-config',
  fapSmbInternalTimeExplore: 'fap-smb-internal-time-explore',
} as const

class AppStore {
  currentPageKey: string = PAGE_KEY.serviceMetadata

  constructor() {
    makeAutoObservable(this, {}, { autoBind: true })
  }

  get errorText() {
    return fapSmbExternalStore.errorText
      || fapSmbInternalStore.errorText
      || fapSmbInternalTimeStore.errorText
      || serviceStore.errorText
  }

  async bootstrap() {
    await requestAuthenticatedJson('/login/check', { method: 'POST', body: JSON.stringify({}) })
    await Promise.all([serviceStore.requestPing(), serviceStore.requestDatabaseInfo()])
    await Promise.all([
      fapSmbExternalStore.requestLoadList(),
      fapSmbInternalStore.requestLoadList(),
      fapSmbInternalTimeStore.requestLoadList(),
    ])
  }

  selectServicePage(pageKey: string) {
    if (
      pageKey !== PAGE_KEY.serviceMetadata
      && pageKey !== PAGE_KEY.serviceBasicInfo
      && pageKey !== PAGE_KEY.serviceTask
    ) {
      this.currentPageKey = PAGE_KEY.serviceMetadata
      return
    }
    this.currentPageKey = pageKey
  }

  selectFapSmbExternalOverview() {
    this.currentPageKey = PAGE_KEY.fapSmbExternalOverview
  }

  selectFapSmbExternal(fileAccessPointId: string, panel: 'config' | 'explore') {
    fapSmbExternalStore.setSelected(fileAccessPointId, panel)
    this.currentPageKey = panel === 'config' ? PAGE_KEY.fapSmbExternalConfig : PAGE_KEY.fapSmbExternalExplore
  }

  selectFapSmbInternalOverview() {
    this.currentPageKey = PAGE_KEY.fapSmbInternalOverview
  }

  selectFapSmbInternal(fileAccessPointId: string, panel: 'config' | 'explore') {
    fapSmbInternalStore.setSelected(fileAccessPointId, panel)
    this.currentPageKey = panel === 'config'
      ? PAGE_KEY.fapSmbInternalConfig
      : PAGE_KEY.fapSmbInternalExplore
  }

  selectFapSmbInternalTimeOverview() {
    this.currentPageKey = PAGE_KEY.fapSmbInternalTimeOverview
  }

  selectFapSmbInternalTime(fileAccessPointId: string, panel: 'config' | 'explore') {
    fapSmbInternalTimeStore.setSelected(fileAccessPointId, panel)
    this.currentPageKey = panel === 'config'
      ? PAGE_KEY.fapSmbInternalTimeConfig
      : PAGE_KEY.fapSmbInternalTimeExplore
  }
}

export const appStore = new AppStore()
