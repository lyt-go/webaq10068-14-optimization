import {
  DEMO_CONTENT_120,
  DEMO_CONTENT_40,
  DEMO_CONTENT_SMALL,
  DEMO_KEY_SAME_NAME,
  DEMO_MANUSCRIPT_A,
  STORAGE_TYPES,
  byteLengthOf,
  fnv1aHex,
  formatDateTime,
  type StorageAuditRecord,
} from '../storage-audit/model'
import { subscribeDesk, bindCrossTabSync } from '../storage-audit/desk-db'
import {
  distinctManuscripts,
  groupRecords,
  listRecords,
  sampleAndAudit,
  sameKeyOtherManuscriptRecords,
  writeStorageValue,
} from '../storage-audit/storage-store'
import { el, qs } from './dom'
import { HASH, goHash } from './nav'

const PAGE_SIZE = 50

interface ConsoleState {
  storageType: string
  manuscript: string
  key: string
  content: string
  message: string
  messageError: boolean
  busy: boolean
}

interface FilterState {
  key: string
  manuscript: string
  record: string
}

export function mountStorageView(root: HTMLElement): () => void {
  const state = {
    console: {
      storageType: STORAGE_TYPES[0],
      manuscript: DEMO_MANUSCRIPT_A,
      key: DEMO_KEY_SAME_NAME,
      content: '',
      message: '',
      messageError: false,
      busy: false,
    } as ConsoleState,
    draft: { key: '', manuscript: '', record: '' } as FilterState,
    applied: { key: '', manuscript: '', record: '' } as FilterState,
    page: 1,
    detailId: null as number | null,
    error: '',
  }

  const refresh = () => render()
  const unsub = subscribeDesk(refresh)
  const unbind = bindCrossTabSync()

  function records(): StorageAuditRecord[] {
    return listRecords().slice().sort((a, b) => Number(b.id) - Number(a.id))
  }

  function filtered(): StorageAuditRecord[] {
    const keyQ = state.applied.key.trim().toLowerCase()
    const msQ = state.applied.manuscript.trim()
    const recQ = state.applied.record.trim().toLowerCase()
    return records().filter((row) => {
      if (keyQ && !String(row['键名列表'] ?? '').toLowerCase().includes(keyQ)) return false
      if (msQ && !String(row['稿件标识'] ?? '').includes(msQ)) return false
      if (recQ) {
        const hay = `${row.recordCode} ${row.id} SA-${String(row.id).padStart(4, '0')}`.toLowerCase()
        if (!hay.includes(recQ)) return false
      }
      return true
    })
  }

  function fillDemo(n: 120 | 40 | 48) {
    state.console.content = n === 120 ? DEMO_CONTENT_120 : n === 40 ? DEMO_CONTENT_40 : DEMO_CONTENT_SMALL
    state.console.message = `已填入 ${n} 字节精确 ASCII 样例（当前文本实测 ${byteLengthOf(state.console.content)} 字节），请执行「写入存储」或「写入并采样审计」`
    state.console.messageError = false
    render()
  }

  function doWrite() {
    const result = writeStorageValue(state.console.storageType, state.console.key.trim(), state.console.content)
    state.console.message = result.message
    state.console.messageError = !result.ok
    render()
    return result
  }

  async function doAudit() {
    state.console.busy = true
    render()
    try {
      const result = await sampleAndAudit({
        manuscript: state.console.manuscript,
        key: state.console.key,
        storageType: state.console.storageType,
        editor: '值班编辑·周岚',
      })
      state.console.busy = false
      if (!result.ok) {
        state.console.message = result.message
        state.console.messageError = true
        state.error = result.message
      } else {
        state.console.message = result.message
        state.console.messageError = false
        state.error = ''
        state.page = 1
      }
    } catch (error) {
      state.console.busy = false
      const text = error instanceof Error ? error.message : '采样审计失败'
      state.console.message = text
      state.console.messageError = true
      state.error = text
    }
    render()
  }

  async function doWriteAndAudit() {
    const write = doWrite()
    if (!write.ok) {
      state.console.message = `${write.message}；继续按存储实际内容采样…`
      state.console.messageError = true
      render()
    }
    await doAudit()
  }

  function applyQuery() {
    state.applied = { ...state.draft }
    state.page = 1
    render()
  }

  function resetFilters() {
    state.draft = { key: '', manuscript: '', record: '' }
    state.applied = { key: '', manuscript: '', record: '' }
    state.page = 1
    render()
  }

  function openDetail(id: number) {
    state.detailId = id
    render()
  }
  function closeDetail() {
    state.detailId = null
    render()
  }
  function registerFrom(id: number) {
    goHash(HASH.register(id))
  }

  function statusPill(status: string) {
    return el('span', { class: 'status-pill', attrs: { 'data-status': status } }, status)
  }

  function renderConsole(): HTMLElement {
    const c = state.console
    const byteMeter = el('span', { class: 'byte-meter', testid: 'console-bytes' }, `当前文本 ${byteLengthOf(c.content)} 字节`)
    const contentArea = el('textarea', {
      testid: 'console-content',
      rows: 3,
      placeholder: '输入要写入该存储键的内容；可使用下方精确字节样例',
      value: c.content,
      onInput: (e) => {
        c.content = (e.target as HTMLTextAreaElement).value
        byteMeter.textContent = `当前文本 ${byteLengthOf(c.content)} 字节`
      },
    })
    return el(
      'section',
      { class: 'console-card', testid: 'sampling-console', attrs: { 'aria-label': '本机存储采样台' } },
      el('div', { class: 'console-head' },
        el('h3', {}, '本机存储采样台'),
        el('span', { class: 'console-hint' }, '体积由实际读取的内容按 UTF-8 计算（ASCII 即字符数）'),
      ),
      el('div', { class: 'console-grid' },
        el('label', { class: 'field' },
          el('span', {}, '存储类型'),
          el('select', {
            testid: 'console-storage-type',
            value: c.storageType,
            onChange: (e) => { c.storageType = (e.target as HTMLSelectElement).value },
          }, ...STORAGE_TYPES.map((t) => el('option', { attrs: { value: t } }, t))),
        ),
        el('label', { class: 'field' },
          el('span', {}, '稿件标识'),
          el('input', {
            testid: 'console-manuscript',
            list: 'manuscript-options',
            placeholder: '例如：北岭步道图文稿',
            value: c.manuscript,
            onInput: (e) => { c.manuscript = (e.target as HTMLInputElement).value },
          }),
        ),
        el('label', { class: 'field' },
          el('span', {}, '存储键名'),
          el('input', {
            testid: 'console-key',
            placeholder: '例如：manuscript.body.draft',
            value: c.key,
            onInput: (e) => { c.key = (e.target as HTMLInputElement).value },
          }),
        ),
        el('label', { class: 'field field-content' },
          el('span', {}, '待写入内容（采样以存储实际值为准）'),
          contentArea,
          byteMeter,
        ),
      ),
      el('div', { class: 'console-toolbar' },
        el('div', { class: 'fill-group' },
          el('button', { class: 'btn small', type: 'button', testid: 'fill-120', onClick: () => fillDemo(120) }, '填入 120 字节 ASCII'),
          el('button', { class: 'btn small', type: 'button', testid: 'fill-40', onClick: () => fillDemo(40) }, '填入 40 字节 ASCII'),
          el('button', { class: 'btn small', type: 'button', testid: 'fill-small', onClick: () => fillDemo(48) }, '填入 48 字节（小清单）'),
        ),
        el('div', { class: 'action-group' },
          el('button', { class: 'btn', type: 'button', testid: 'write-content', disabled: c.busy, onClick: () => doWrite() }, '写入存储'),
          el('button', { class: 'btn', type: 'button', testid: 'run-audit', disabled: c.busy, onClick: () => void doAudit() }, '采样并审计'),
          el('button', { class: 'btn primary', type: 'button', testid: 'write-and-audit', disabled: c.busy, onClick: () => void doWriteAndAudit() }, '写入并采样审计'),
        ),
      ),
      c.message ? el('p', { class: `console-message${c.messageError ? ' error' : ''}`, testid: 'console-message' }, c.message) : null,
    )
  }

  function renderFilterBar(all: StorageAuditRecord[], manuscripts: string[]): HTMLElement {
    const d = state.draft
    const recordList = el('datalist', { id: 'record-options' },
      ...all.map((r) => el('option', { attrs: { value: r.recordCode } }, `${r.recordCode} #${r.id}｜${r['稿件标识']}｜${r['键名列表']}｜${r['数据体积']}B`)),
    )
    const msList = el('datalist', { id: 'manuscript-options' }, ...manuscripts.map((name) => el('option', { attrs: { value: name } })))
    return el(
      'form',
      {
        class: 'filter-bar',
        testid: 'locate-form',
        onSubmit: (e) => { e.preventDefault(); applyQuery() },
      },
      el('label', { class: 'filter-item' },
        el('span', {}, '键名包含'),
        el('input', {
          testid: 'filter-键名列表',
          placeholder: '按键名包含检索',
          value: d.key,
          onInput: (e) => { d.key = (e.target as HTMLInputElement).value },
        }),
      ),
      el('label', { class: 'filter-item' },
        el('span', {}, '稿件'),
        el('input', {
          testid: 'filter-稿件标识',
          list: 'manuscript-options',
          placeholder: '按稿件标识定位',
          value: d.manuscript,
          onInput: (e) => { d.manuscript = (e.target as HTMLInputElement).value },
        }),
        msList,
      ),
      el('label', { class: 'filter-item' },
        el('span', {}, '审计记录'),
        el('input', {
          testid: 'filter-审计记录',
          list: 'record-options',
          placeholder: '记录号 SA-xxxx 或编号',
          value: d.record,
          onInput: (e) => { d.record = (e.target as HTMLInputElement).value },
        }),
        recordList,
      ),
      el('button', { class: 'btn primary', type: 'submit', testid: 'query' }, '查询'),
      el('button', { class: 'btn ghost', type: 'button', testid: 'reset', onClick: () => resetFilters() }, '重置条件'),
    )
  }

  function renderDetail(): HTMLElement | null {
    if (state.detailId === null) return null
    const detail = records().find((r) => Number(r.id) === state.detailId)
    if (!detail) return null
    const siblings = groupRecords(String(detail['稿件标识'] ?? ''), String(detail['键名列表'] ?? ''))
    const others = sameKeyOtherManuscriptRecords(String(detail['稿件标识'] ?? ''), String(detail['键名列表'] ?? ''))

    const siblingCards = siblings.map((sib) =>
      el('div', { class: 'sibling-card', testid: `group-sampling-${sib.id}` },
        el('div', { class: 'sibling-head' },
          el('strong', {}, sib.recordCode),
          el('span', { class: 'round-tag' }, `第 ${sib.auditRound} 次采样`),
          el('span', { class: `size-value${sib.sample.byteLength >= 100 ? ' over' : ''}` }, `${sib.sample.byteLength} 字节`),
          el('span', { class: 'time-cell' }, formatDateTime(sib.sampledAt)),
          sib.id === detail.id ? el('span', { class: 'current-tag' }, '当前查看') : null,
          sib.linkedViolationId
            ? el('a', { class: 'link', testid: `open-linked-violation-${sib.id}`, href: HASH.case(Number(sib.linkedViolationId)) },
                `关联事件 VF-${String(sib.linkedViolationId).padStart(4, '0')}`)
            : null,
        ),
        el('pre', { class: 'content-pre compact', testid: `trace-content-${sib.id}` }, sib.sample.content || '（空内容 / 键不存在）'),
        el('p', { class: 'sibling-result' }, sib.auditResult),
      ),
    )

    return el(
      'div',
      { class: 'modal-backdrop', testid: 'sampling-detail-modal', onClick: (e) => { if (e.target === e.currentTarget) closeDetail() } },
      el('div', { class: 'modal', role: 'dialog', attrs: { 'aria-modal': 'true', 'aria-label': `采样详情 ${detail.recordCode}` } },
        el('div', { class: 'modal-head' },
          el('h3', {}, '采样详情 · ', detail.recordCode, ' ', el('span', { class: 'muted' }, `#${detail.id}`)),
          el('button', { class: 'btn ghost small', type: 'button', testid: 'close-sampling-detail', onClick: () => closeDetail() }, '关闭'),
        ),
        el('dl', { class: 'detail-grid' },
          el('div', {}, el('dt', {}, '稿件标识'), el('dd', { testid: 'detail-manuscript' }, String(detail['稿件标识']))),
          el('div', {}, el('dt', {}, '存储键名'), el('dd', { testid: 'detail-key' }, String(detail['键名列表']))),
          el('div', {}, el('dt', {}, '存储类型'), el('dd', {}, String(detail['存储类型']))),
          el('div', {}, el('dt', {}, '实际体积'), el('dd', {}, el('strong', { testid: 'detail-bytes' }, `${detail.sample.byteLength} 字节`), `（${detail.sample.charLength} 字符${detail.sample.asciiOnly ? '，纯 ASCII' : ''}）`)),
          el('div', {}, el('dt', {}, '采样时间'), el('dd', { testid: 'detail-time', title: detail.sampledAt }, `${formatDateTime(detail.sampledAt)}（${detail.sampledAt}）`)),
          el('div', {}, el('dt', {}, '经手编辑'), el('dd', {}, String(detail['经手编辑']))),
        ),
        el('div', { class: 'content-block' },
          el('span', { class: 'block-label' }, '实际读取内容（逐字留档）'),
          el('pre', { class: 'content-pre', testid: 'sampling-content' }, detail.sample.content || '（空内容 / 键不存在）'),
          el('p', { class: 'fingerprint' }, `指纹 ${detail.sample.contentSha256 || '—'}（本地摘要 ${fnv1aHex(detail.sample.content)}）`),
        ),
        el('div', { class: 'result-block' },
          el('span', { class: 'block-label' }, '本次审计结果'),
          el('p', { testid: 'sampling-audit-result' }, detail.auditResult),
        ),
        el('div', { class: 'group-block' },
          el('h4', {}, `同一稿件、同一键的全部采样（${siblings.length} 笔，各自保留时间与结果）`),
          ...siblingCards,
        ),
        others.length
          ? el('p', { class: 'isolation-note', testid: 'other-manuscript-note' },
              `同名键在其它稿件下另有 ${others.length} 条独立审计记录（${others.map((r) => String(r['稿件标识'])).join('、')}），不属于本稿件采样组，不会混入事件回查。`)
          : null,
        el('div', { class: 'modal-actions' },
          el('button', { class: 'btn', type: 'button', onClick: () => closeDetail() }, '关闭'),
          el('button', { class: 'btn primary', type: 'button', testid: 'register-violation-detail', onClick: () => registerFrom(detail.id) }, '从这笔采样登记违规'),
        ),
      ),
    )
  }

  function render() {
    const all = records()
    const manuscripts = distinctManuscripts()
    const list = filtered()
    const totalPages = Math.max(1, Math.ceil(list.length / PAGE_SIZE))
    if (state.page > totalPages) state.page = totalPages
    const start = (state.page - 1) * PAGE_SIZE
    const pageRows = list.slice(start, start + PAGE_SIZE)

    const msCount = new Set(all.map((r) => String(r['稿件标识'] ?? '').trim()).filter(Boolean)).size
    const groupCount = new Set(all.map((r) => r.groupKey).filter(Boolean)).size
    const stats = [
      { label: '审计记录总数', value: all.length },
      { label: '待办理采样', value: all.filter((r) => r.status === '待确认').length },
      { label: '涉及稿件', value: msCount },
      { label: '稿件-键名采样组', value: groupCount },
    ]

    const summaryParts: string[] = []
    if (state.applied.key) summaryParts.push(`键名包含「${state.applied.key}」`)
    if (state.applied.manuscript) summaryParts.push(`稿件「${state.applied.manuscript}」`)
    if (state.applied.record) summaryParts.push(`审计记录「${state.applied.record}」`)

    const rows = pageRows.map((row) =>
      el('tr', {
        testid: `row-${row.id}`,
        dataset: { recordId: String(row.id), status: String(row.status) },
      },
        el('td', { class: 'nowrap' },
          el('span', { class: 'record-code' }, row.recordCode),
          el('span', { class: 'row-id' }, `#${row.id}`),
          row.auditRound > 1 ? el('em', { class: 'round-tag' }, `第${row.auditRound}采`) : null,
        ),
        el('td', {}, String(row['稿件标识'] ?? '—')),
        el('td', {}, String(row['存储类型'] ?? '—')),
        el('td', { class: 'key-cell', title: String(row['键名列表']) }, String(row['键名列表'] ?? '—')),
        el('td', { class: 'nowrap' }, el('span', { class: `size-value${Number(row['数据体积']) >= 100 ? ' over' : ''}` }, `${row['数据体积']} B`)),
        el('td', { class: 'time-cell', title: row.sampledAt }, formatDateTime(row.sampledAt)),
        el('td', {}, statusPill(String(row.status))),
        el('td', { class: 'row-actions' },
          el('button', { class: 'link', type: 'button', testid: `view-sampling-${row.id}`, onClick: () => openDetail(row.id) }, '查看采样'),
          el('button', { class: 'link primary-link', type: 'button', testid: `register-violation-${row.id}`, onClick: () => registerFrom(row.id) }, '登记违规'),
        ),
      ),
    )
    if (!rows.length) {
      rows.push(el('tr', {}, el('td', { class: 'empty-state', attrs: { colspan: '8' } }, '没有符合定位条件的采样；可在上方采样台写入内容并执行采样审计。')))
    }

    root.replaceChildren(
      el('section', { class: 'page storage-audit-page', attrs: { 'data-module': 'storage' } },
        el('header', { class: 'page-head' },
          el('div', {},
            el('h2', {}, '存储审计'),
            el('p', { class: 'page-desc' }, '按键名包含检索，并按稿件与审计记录定位到一次真实采样；每笔采样保留实际读取体积、原文与采样时间，可直接发起违规事件登记。'),
          ),
          el('div', { class: 'page-actions' },
            el('a', { class: 'btn', testid: 'goto-violation-list', href: HASH.cases }, '违规事件列表'),
          ),
        ),
        el('div', { class: 'stat-row' }, ...stats.map((s) =>
          el('article', { class: 'stat-card' }, el('span', { class: 'stat-label' }, s.label), el('strong', { class: 'stat-value' }, String(s.value))))),
        renderConsole(),
        renderFilterBar(all, manuscripts),
        el('p', { class: 'locate-summary', testid: 'locate-summary' },
          '命中 ', el('strong', {}, String(list.length)), ' 笔采样',
          summaryParts.length ? `；${summaryParts.join('；')}` : '',
        ),
        el('div', { class: 'table-scroll' },
          el('table', { class: 'data-table sampling-table' },
            el('thead', {}, el('tr', {}, ...['审计记录', '稿件标识', '存储类型', '键名', '实际体积', '采样时间', '状态', '操作'].map((h) => el('th', {}, h)))),
            el('tbody', {}, ...rows),
          ),
        ),
        el('div', { class: 'pagination', testid: 'pagination' },
          el('span', { class: 'page-info', testid: 'page-info' }, `第 ${state.page} / ${totalPages} 页 · 共 ${list.length} 条`),
          el('div', { class: 'page-actions' },
            el('button', { class: 'btn small', type: 'button', testid: 'page-prev', disabled: state.page <= 1, onClick: () => { state.page -= 1; render() } }, '上一页'),
            el('button', { class: 'btn small', type: 'button', testid: 'page-next', disabled: state.page >= totalPages, onClick: () => { state.page += 1; render() } }, '下一页'),
          ),
        ),
        el('footer', { class: 'page-foot' },
          el('span', {}, '数据保存在本机浏览器 localStorage（script-guard-desk:entries），跨标签采样实时可见'),
          state.error ? el('span', { class: 'error-text', testid: 'storage-error' }, state.error) : null,
        ),
        renderDetail(),
      ),
    )
    // 弹窗打开时锁定背景滚动（轻量处理）。
    document.body.style.overflow = state.detailId !== null ? 'hidden' : ''
  }

  render()

  return () => {
    unsub()
    unbind()
    document.body.style.overflow = ''
    root.replaceChildren()
  }
}

/** 供 main.ts 挂自动化钩子使用的当前视图操作（通过事件总线简化）。 */
export function storageViewQuickActions() {
  return { qs }
}
