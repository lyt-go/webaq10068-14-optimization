import '../styles/global.css'
import './standalone.css'

import { el } from './dom'
import { parseHash, type Route } from './nav'
import { mountStorageView } from './storage-view'
import { mountRegisterView } from './register-view'
import { mountCasesView } from './cases-view'
import { bindCrossTabSync } from '../storage-audit/desk-db'
import { listRecords, sampleAndAudit, writeStorageValue, distinctManuscripts } from '../storage-audit/storage-store'
import {
  addReview,
  confirmCase,
  createViolationFromSampling,
  listCases,
  withdrawCase,
} from '../violation/violation-store'

const root = document.querySelector<HTMLElement>('#storage-desk')
if (!root) throw new Error('缺少 #storage-desk 挂载点')

bindCrossTabSync()

const topNav = el('nav', { class: 'top-nav', ariaLabel: '存储审计台导航' },
  el('a', { href: '#/', dataset: { nav: 'storage' } }, '存储审计'),
  el('a', { href: '#/cases', dataset: { nav: 'cases' } }, '违规事件'),
)

const topbar = el('header', { class: 'storage-topbar' },
  el('a', { class: 'brand', href: '#/' }, '脚本拦截看板 · 存储审计台'),
  topNav,
  el('span', { class: 'top-spacer' }),
  el('a', { class: 'top-link', href: '/' }, '返回完整工作台'),
  el('a', { class: 'top-link', href: '/desk.html' }, '现场简报台'),
)

const viewRoot = el('main', { class: 'storage-main', id: 'view-root' })
root.append(topbar, viewRoot)

let cleanup: (() => void) | null = null

function highlightNav(route: Route) {
  const active = route.name === 'cases' || route.name === 'case' ? 'cases' : 'storage'
  topNav.querySelectorAll('a').forEach((a) => {
    a.classList.toggle('active', a.getAttribute('data-nav') === active)
  })
}

function renderRoute() {
  cleanup?.()
  cleanup = null
  const route = parseHash()
  highlightNav(route)
  viewRoot.replaceChildren()
  if (route.name === 'register') {
    cleanup = mountRegisterView(viewRoot, route.id)
  } else if (route.name === 'cases') {
    cleanup = mountCasesView(viewRoot, null)
  } else if (route.name === 'case') {
    cleanup = mountCasesView(viewRoot, route.id)
  } else {
    cleanup = mountStorageView(viewRoot)
  }
  window.scrollTo({ top: 0 })
}

window.addEventListener('hashchange', renderRoute)
renderRoute()

/** 自动化 / 自检钩子：与 Vue 版视图暴露的 API 对齐。 */
const automation = {
  version: 2,
  storage: {
    list: () => listRecords(),
    manuscripts: () => distinctManuscripts(),
    write: (storageType: string, key: string, content: string) => writeStorageValue(storageType, key, content),
    audit: (payload: { manuscript: string; key: string; storageType?: string; editor?: string }) =>
      sampleAndAudit({ storageType: 'localStorage', editor: '自动化值班编辑', ...payload }),
  },
  violation: {
    list: () => listCases(),
    get: (id: number) => listCases().find((c) => Number(c.id) === id),
    createFromSampling: (storageRecordId: number, extra: Record<string, string> = {}) =>
      createViolationFromSampling({ storageRecordId, violationType: 'storage-oversize', ...extra }),
    addReview: (id: number, note = '自动化复查', editor = '下一班值班编辑·陈屹') => addReview(id, editor, note),
    confirm: (id: number) => confirmCase(id),
    withdraw: (id: number) => withdrawCase(id),
  },
}
;(window as unknown as { __STORAGE_DESK__?: typeof automation }).__STORAGE_DESK__ = automation
;(window as unknown as { __STORAGE_AUDIT__?: unknown }).__STORAGE_AUDIT__ = automation.storage
;(window as unknown as { __VIOLATION_DESK__?: unknown }).__VIOLATION_DESK__ = automation.violation
