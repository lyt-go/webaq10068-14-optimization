import { bindCrossTabSync, subscribeDesk } from '../storage-audit/desk-db'
import { formatDateTime, type StorageAuditRecord, type ViolationCase } from '../storage-audit/model'
import { groupRecords, sameKeyOtherManuscriptRecords } from '../storage-audit/storage-store'
import { addReview, confirmCase, listCases, VIOLATION_TYPE_OPTIONS, withdrawCase } from '../violation/violation-store'
import { el } from './dom'
import { HASH } from './nav'

const PAGE_SIZE = 20

interface CaseFilter {
  resource: string
  type: string
  time: string
}

export function mountCasesView(root: HTMLElement, initialCaseId: number | null): () => void {
  const state = {
    draft: { resource: '', type: '', time: '' } as CaseFilter,
    applied: { resource: '', type: '', time: '' } as CaseFilter,
    page: 1,
    detailId: initialCaseId,
    reviewEditor: '下一班值班编辑·陈屹',
    reviewNote: '',
    actionMessage: '',
    actionOk: true,
    actionBusy: false,
  }

  const refresh = () => render()
  const unsub = subscribeDesk(refresh)
  const unbind = bindCrossTabSync()

  function cases(): ViolationCase[] {
    return listCases()
  }

  function filtered(): ViolationCase[] {
    const rq = state.applied.resource.trim().toLowerCase()
    const tq = state.applied.type.trim().toLowerCase()
    const tmq = state.applied.time.trim()
    return cases().filter((c) => {
      if (rq && !String(c['受侵资源'] ?? '').toLowerCase().includes(rq)) return false
      if (tq && String(c['违规类型'] ?? '').toLowerCase() !== tq) return false
      if (tmq && !String(c['发生时刻'] ?? '').includes(tmq)) return false
      return true
    })
  }

  function current(): ViolationCase | null {
    if (state.detailId === null) return null
    return cases().find((c) => Number(c.id) === state.detailId) ?? null
  }

  function openCase(id: number) {
    state.detailId = id
    state.actionMessage = ''
    state.reviewNote = ''
    history.replaceState(null, '', HASH.case(id))
    render()
  }

  function closeCase() {
    state.detailId = null
    state.actionMessage = ''
    history.replaceState(null, '', HASH.cases)
    render()
  }

  function applyQuery() {
    state.applied = { ...state.draft }
    state.page = 1
    render()
  }

  function resetFilters() {
    state.draft = { resource: '', type: '', time: '' }
    state.applied = { resource: '', type: '', time: '' }
    state.page = 1
    render()
  }

  function flash(message: string, ok: boolean) {
    state.actionMessage = message
    state.actionOk = ok
    render()
  }

  function submitReview() {
    const id = state.detailId
    if (id === null || state.actionBusy) return
    state.actionBusy = true
    const result = addReview(id, state.reviewEditor, state.reviewNote)
    state.actionBusy = false
    if (result.ok) state.reviewNote = ''
    flash(result.message, result.ok)
  }

  function submitConfirm() {
    const id = state.detailId
    if (id === null || state.actionBusy) return
    state.actionBusy = true
    const result = confirmCase(id)
    state.actionBusy = false
    flash(result.message, result.ok)
  }

  function submitWithdraw() {
    const id = state.detailId
    if (id === null || state.actionBusy) return
    state.actionBusy = true
    const result = withdrawCase(id)
    state.actionBusy = false
    flash(result.message, result.ok)
  }

  function renderDetail(c: ViolationCase): HTMLElement {
    const meets = !!c.evidence && c.evidence.byteLength >= (c.evidence.threshold || 100)
    const traceGroup: StorageAuditRecord[] = c.evidence ? groupRecords(c.evidence.manuscript, c.evidence.key) : []
    const others: StorageAuditRecord[] = c.evidence ? sameKeyOtherManuscriptRecords(c.evidence.manuscript, c.evidence.key) : []
    const locked = c.status === '已确认'
    const terminal = c.status === '已确认' || c.status === '已撤回'

    const reviewItems = c.reviews.length
      ? c.reviews.map((review) =>
          el('article', { class: 'review-item', testid: `review-item-${review.id}` },
            el('div', { class: 'review-head' },
              el('strong', {}, review.editor),
              el('span', { class: 'time-cell' }, formatDateTime(review.at)),
              el('span', { class: `review-verdict ${review.passed ? 'pass' : 'fail'}`, testid: 'review-verdict' },
                `证据 ${review.evidenceBytes}B / 阈值 ${review.threshold}B · ${review.passed ? '达到，可继续办理' : '未达到，不予超限确认'}`),
            ),
            el('p', { class: 'review-note' }, review.note),
          ),
        )
      : [el('div', { class: 'review-empty' }, '尚未登记复查记录。')]

    const traceCards = traceGroup.map((sib) =>
      el('div', { class: 'trace-card', testid: `trace-row-${sib.id}` },
        el('div', { class: 'trace-head' },
          el('strong', {}, sib.recordCode),
          el('span', { class: 'round-tag' }, `第 ${sib.auditRound} 次采样`),
          el('span', { class: `size-value${sib.sample.byteLength >= 100 ? ' ok' : ' bad'}` }, `${sib.sample.byteLength} B`),
          el('span', { class: 'time-cell' }, formatDateTime(sib.sampledAt)),
          c.evidence && sib.id === c.evidence.storageRecordId ? el('span', { class: 'formal-tag', testid: 'formal-linked-tag' }, '★ 正式记录关联') : null,
        ),
        el('pre', { class: 'content-pre compact', testid: `trace-content-${sib.id}` }, sib.sample.content || '（空内容 / 键不存在）'),
        el('p', { class: 'trace-result', testid: `trace-result-${sib.id}` }, sib.auditResult),
      ),
    )

    const otherList = others.length
      ? el('div', { class: 'other-group', testid: 'other-manuscript-records' },
          el('h5', {}, '同名键在其它稿件下的独立记录（不混入本事件）'),
          el('ul', {}, ...others.map((o) =>
            el('li', { testid: `other-record-${o.id}` }, `${o.recordCode} · 稿件「${o['稿件标识']}」· ${o['数据体积']}B · ${formatDateTime(o.sampledAt)}`))),
        )
      : null

    return el(
      'div',
      { class: 'modal-backdrop', testid: 'case-detail-modal', onClick: (e) => { if (e.target === e.currentTarget) closeCase() } },
      el('div', { class: 'modal case-modal', role: 'dialog', attrs: { 'aria-modal': 'true', 'aria-label': `违规事件 ${c.caseCode}` } },
        el('div', { class: 'modal-head' },
          el('h3', {}, c.caseCode, ' ', el('span', { class: 'muted' }, `#${c.id} · ${c.status}`)),
          el('button', { class: 'btn ghost small', type: 'button', testid: 'close-case-detail', onClick: () => closeCase() }, '关闭'),
        ),
        el('dl', { class: 'detail-grid' },
          el('div', {}, el('dt', {}, '受侵资源'), el('dd', { testid: 'case-resource' }, String(c['受侵资源']))),
          el('div', {}, el('dt', {}, '违规类型'), el('dd', {}, el('code', {}, String(c['违规类型'])))),
          el('div', {}, el('dt', {}, '稿件标识'), el('dd', { testid: 'case-manuscript' }, String(c['稿件标识']))),
          el('div', {}, el('dt', {}, '登记编辑 / 日期'), el('dd', {}, `${c['经手编辑']} · ${c['登记日期']}`)),
          el('div', {}, el('dt', {}, '发生时刻'), el('dd', {}, String(c['发生时刻']))),
          el('div', {}, el('dt', {}, '备注'), el('dd', {}, String(c['备注']))),
        ),

        c.evidence
          ? el('section', { class: 'evidence-section', testid: 'case-evidence' },
              el('div', { class: 'section-title-row' },
                el('h4', {}, '正式记录关联采样（证据快照）'),
                el('span', { class: 'lock-badge', testid: 'evidence-lock' }, `🔒 ${c.evidence.locked ? '已锁定' : '快照'} · 阈值 ${c.evidence.threshold} B`),
              ),
              el('div', { class: 'evidence-meta' },
                el('span', {}, '审计记录 ', el('strong', { testid: 'evidence-record-code' }, c.evidence.recordCode)),
                el('span', {}, '稿件 ', el('strong', { testid: 'evidence-manuscript' }, c.evidence.manuscript)),
                el('span', {}, '键 ', el('code', {}, c.evidence.key)),
                el('span', {}, '体积 ', el('strong', { class: meets ? 'ok-text' : 'bad-text', testid: 'evidence-bytes' }, `${c.evidence.byteLength} 字节`)),
                el('span', {}, '时刻 ', el('strong', { testid: 'evidence-time' }, formatDateTime(c.evidence.sampledAt))),
              ),
              el('pre', { class: 'content-pre', testid: 'event-evidence-content' }, c.evidence.content || '（空内容 / 键不存在）'),
              el('p', { class: 'audit-result', testid: 'evidence-audit-result' }, c.evidence.auditResult),
            )
          : null,

        el('section', { class: 'review-section' },
          el('h4', {}, '下一班复查记录'),
          el('div', { class: 'review-list', testid: 'review-list' }, ...reviewItems),
          terminal
            ? null
            : el('div', { class: 'review-form' },
                el('label', { class: 'field' },
                  el('span', {}, '复查值班编辑'),
                  el('input', { testid: 'review-editor', value: state.reviewEditor, onInput: (e) => { state.reviewEditor = (e.target as HTMLInputElement).value } }),
                ),
                el('label', { class: 'field' },
                  el('span', {}, '复查意见'),
                  el('input', {
                    testid: 'review-note',
                    placeholder: '核对正式证据体积、原文与采样时间后填写',
                    value: state.reviewNote,
                    onInput: (e) => { state.reviewNote = (e.target as HTMLInputElement).value },
                  }),
                ),
                el('button', { class: 'btn', type: 'button', testid: 'add-review', disabled: state.actionBusy, onClick: () => submitReview() }, '登记复查记录'),
              ),
        ),

        state.actionMessage
          ? el('p', { class: `action-message ${state.actionOk ? 'ok' : 'error'}`, testid: 'case-action-message' }, state.actionMessage)
          : null,

        c.evidence
          ? el('section', { class: 'trace-section', testid: 'traceback' },
              el('h4', {}, `采样回查：${c.evidence.manuscript} / ${c.evidence.key} 的全部采样`),
              el('p', { class: 'trace-hint' }, '按采样时间排列；事件正式采用的一笔带「正式关联」标记，其余采样仍保留给原值班人查阅。'),
              ...traceCards,
              otherList,
            )
          : null,

        el('div', { class: 'modal-actions' },
          el('button', {
            class: 'btn', type: 'button', testid: 'withdraw-event',
            disabled: state.actionBusy || locked || c.status === '已撤回',
            onClick: () => submitWithdraw(),
          }, '撤回事件'),
          terminal
            ? null
            : el('button', {
                class: 'btn primary', type: 'button', testid: 'confirm-event',
                disabled: state.actionBusy || !meets,
                title: meets ? '正式证据达到 100 字节，确认事件' : `正式证据 ${c.evidence?.byteLength ?? 0} 字节，低于 100 字节阈值，不能按超限事件确认`,
                onClick: () => submitConfirm(),
              }, '确认违规事件'),
          locked ? el('span', { class: 'confirmed-banner', testid: 'confirmed-banner' }, '✓ 事件已确认，证据已锁定；后续审计不会改写') : null,
        ),
      ),
    )
  }

  function render() {
    const all = cases()
    const list = filtered()
    const totalPages = Math.max(1, Math.ceil(list.length / PAGE_SIZE))
    if (state.page > totalPages) state.page = totalPages
    const start = (state.page - 1) * PAGE_SIZE
    const pageRows = list.slice(start, start + PAGE_SIZE)
    const detail = current()

    const stats = [
      { label: '违规事件总数', value: all.length },
      { label: '待确认', value: all.filter((c) => c.status === '待确认').length },
      { label: '已确认', value: all.filter((c) => c.status === '已确认').length },
      { label: '证据不足 100B', value: all.filter((c) => c.evidence && c.evidence.byteLength < 100 && c.status !== '已撤回').length },
    ]

    const rows = pageRows.map((row) =>
      el('tr', { testid: `row-${row.id}`, dataset: { status: String(row.status) } },
        el('td', { class: 'nowrap' },
          el('span', { class: 'case-code' }, row.caseCode),
          el('span', { class: 'row-id' }, `#${row.id}`),
        ),
        el('td', { class: 'resource-cell', title: String(row['受侵资源']) }, String(row['受侵资源'])),
        el('td', {}, el('code', { class: 'type-code' }, String(row['违规类型']))),
        el('td', {}, String(row['稿件标识'] ?? '—')),
        el('td', { class: 'nowrap' },
          row.evidence
            ? el('span', {},
                el('span', { class: `size-value${row.evidence.byteLength >= 100 ? ' ok' : ' bad'}`, testid: 'row-evidence-bytes' }, `${row.evidence.byteLength} B`),
                el('span', { class: 'threshold-tag' }, row.evidence.byteLength >= 100 ? '≥100' : '<100'),
              )
            : el('span', { class: 'muted' }, '无采样证据'),
        ),
        el('td', { class: 'time-cell' }, row.evidence ? formatDateTime(row.evidence.sampledAt) : String(row['发生时刻'])),
        el('td', {}, el('span', { class: 'status-pill', attrs: { 'data-status': String(row.status) } }, String(row.status))),
        el('td', { class: 'row-actions' },
          el('button', { class: 'link', type: 'button', testid: `review-${row.id}`, onClick: () => openCase(row.id) }, '复查 / 详情'),
        ),
      ),
    )
    if (!rows.length) {
      rows.push(el('tr', {}, el('td', { class: 'empty-state', attrs: { colspan: '8' } }, '暂无违规事件；可在存储审计页从一笔采样「登记违规」。')))
    }

    const typeOptions = [el('option', { attrs: { value: '' } }, '全部类型'), ...VIOLATION_TYPE_OPTIONS.map((o) => el('option', { attrs: { value: o.value } }, o.value))]

    root.replaceChildren(
      el('section', { class: 'page violation-case-page', attrs: { 'data-module': 'violation' } },
        el('header', { class: 'page-head' },
          el('div', {},
            el('h2', {}, '违规事件'),
            el('p', { class: 'page-desc' }, '事件与存储采样一一绑定：下一班按正式记录关联的采样复查，证据达到 100 字节方可继续确认；不足 100 字节只保留复查记录，不能按超限事件确认。'),
          ),
          el('div', { class: 'page-actions' },
            el('a', { class: 'btn', testid: 'goto-storage', href: HASH.storage }, '存储审计'),
          ),
        ),
        el('div', { class: 'stat-row' }, ...stats.map((s) =>
          el('article', { class: 'stat-card' }, el('span', { class: 'stat-label' }, s.label), el('strong', { class: 'stat-value' }, String(s.value))))),
        el('form', {
          class: 'filter-bar',
          onSubmit: (e) => { e.preventDefault(); applyQuery() },
        },
          el('label', { class: 'filter-item' },
            el('span', {}, '受侵资源'),
            el('input', { testid: 'filter-受侵资源', placeholder: '按受侵资源检索', value: state.draft.resource, onInput: (e) => { state.draft.resource = (e.target as HTMLInputElement).value } }),
          ),
          el('label', { class: 'filter-item' },
            el('span', {}, '违规类型'),
            el('select', { testid: 'filter-违规类型', value: state.draft.type, onChange: (e) => { state.draft.type = (e.target as HTMLSelectElement).value } }, ...typeOptions),
          ),
          el('label', { class: 'filter-item' },
            el('span', {}, '发生时刻'),
            el('input', { testid: 'filter-发生时刻', placeholder: '如 2026-12-09', value: state.draft.time, onInput: (e) => { state.draft.time = (e.target as HTMLInputElement).value } }),
          ),
          el('button', { class: 'btn primary', type: 'submit', testid: 'query' }, '查询'),
          el('button', { class: 'btn ghost', type: 'button', testid: 'reset', onClick: () => resetFilters() }, '重置条件'),
        ),
        el('div', { class: 'table-scroll' },
          el('table', { class: 'data-table case-table' },
            el('thead', {}, el('tr', {}, ...['事件编号', '受侵资源', '违规类型', '稿件标识', '正式证据', '采样时刻', '状态', '操作'].map((h) => el('th', {}, h)))),
            el('tbody', {}, ...rows),
          ),
        ),
        el('div', { class: 'pagination', testid: 'case-pagination' },
          el('span', { class: 'page-info', testid: 'case-page-info' }, `第 ${state.page} / ${totalPages} 页 · 共 ${list.length} 条事件`),
          el('div', { class: 'page-actions' },
            el('button', { class: 'btn small', type: 'button', testid: 'case-page-prev', disabled: state.page <= 1, onClick: () => { state.page -= 1; render() } }, '上一页'),
            el('button', { class: 'btn small', type: 'button', testid: 'case-page-next', disabled: state.page >= totalPages, onClick: () => { state.page += 1; render() } }, '下一页'),
          ),
        ),
        detail ? renderDetail(detail) : null,
      ),
    )
    document.body.style.overflow = detail ? 'hidden' : ''
  }

  render()

  return () => {
    unsub()
    unbind()
    document.body.style.overflow = ''
    root.replaceChildren()
  }
}
