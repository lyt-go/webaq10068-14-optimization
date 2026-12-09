/* 验证 Vue 工作台内的存储审计 → 违规登记 → 复查确认 全链路
 * （从 `/` 侧边栏进入 /storage 的客户端路由，不走 preview 的 /storage 重写）。 */
const { chromium } = require('/usr/local/lib/node_modules/playwright')
const BASE = process.env.BASE_URL || 'http://127.0.0.1:4173'
const MS_A = '北岭步道图文稿'
const MS_B = '城南巡线稿'
const KEY = 'manuscript.body.draft'
const failures = []
const check = (n, c, d = '') => { console.log(`${c ? '✅' : '❌'} ${n}${d ? ' — ' + d : ''}`); if (!c) failures.push(n) }

async function openVueStorage(page) {
  await page.goto(`${BASE}/`, { waitUntil: 'networkidle' })
  await page.waitForSelector('a.nav-item[href="/storage"]')
  await page.click('a.nav-item[href="/storage"]')
  await page.waitForSelector('[data-testid=sampling-console]', { timeout: 15000 })
}

;(async () => {
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  const pageA = await ctx.newPage()
  await openVueStorage(pageA)

  await pageA.click('[data-testid=fill-120]')
  await pageA.click('[data-testid=write-content]')
  const w120 = await pageA.evaluate((k) => ({ v: localStorage.getItem(k), b: new TextEncoder().encode(localStorage.getItem(k)).length }), KEY)
  check('Vue: 实际写入 120B', w120.b === 120, String(w120.b))
  await pageA.click('[data-testid=run-audit]')
  await pageA.waitForFunction(() => (document.querySelector('[data-testid=console-message]')?.textContent || '').includes('120 字节'))
  const s1 = await pageA.evaluate(({ ms, k }) => {
    const all = JSON.parse(localStorage.getItem('script-guard-desk:entries')).storage
    return all.filter((r) => r['稿件标识'] === ms && r['键名列表'] === k).sort((a, b) => a.id - b.id).at(-1)
  }, { ms: MS_A, k: KEY })
  check('Vue: 首采记录 120B', s1.sample.byteLength === 120 && s1.sample.content === w120.v, s1.recordCode)

  await pageA.click(`[data-testid=register-violation-${s1.id}]`)
  await pageA.waitForURL(/\/violation\/new\?sampling=\d+/)
  await pageA.waitForSelector('[data-testid=register-bound-sampling]')
  check('Vue: 登记页锁定 120B', (await pageA.textContent('[data-testid=bound-bytes]')).includes('120 字节'))

  const pageB = await ctx.newPage()
  await openVueStorage(pageB)
  await pageB.click('[data-testid=fill-40]')
  await pageB.click('[data-testid=write-content]')
  const w40 = await pageB.evaluate((k) => ({ v: localStorage.getItem(k), b: new TextEncoder().encode(localStorage.getItem(k)).length }), KEY)
  await pageB.click('[data-testid=run-audit]')
  await pageB.waitForFunction(() => (document.querySelector('[data-testid=console-message]')?.textContent || '').includes('40 字节'))
  const s2 = await pageB.evaluate(({ ms, k }) => {
    const all = JSON.parse(localStorage.getItem('script-guard-desk:entries')).storage
    return all.filter((r) => r['稿件标识'] === ms && r['键名列表'] === k).sort((a, b) => a.id - b.id).at(-1)
  }, { ms: MS_A, k: KEY })
  check('Vue: 重采记录 40B', s2.sample.byteLength === 40 && s2.id !== s1.id, s2.recordCode)

  await pageB.fill('[data-testid=console-manuscript]', MS_B)
  await pageB.click('[data-testid=fill-small]')
  await pageB.click('[data-testid=write-and-audit]')
  await pageB.waitForFunction(() => (document.querySelector('[data-testid=console-message]')?.textContent || '').includes('48 字节'))

  await pageA.bringToFront()
  await new Promise((r) => setTimeout(r, 400))
  check('Vue: 登记页保持 120B 未被改写', (await pageA.textContent('[data-testid=bound-bytes]')).includes('120 字节'))
  await pageA.click('[data-testid=submit-violation]')
  await pageA.waitForURL(/\/violation\?case=\d+/)
  await pageA.waitForSelector('[data-testid=case-detail-modal]')
  const caseId = Number(pageA.url().match(/case=(\d+)/)[1])
  const evBytes = await pageA.textContent('[data-testid=evidence-bytes]')
  check('Vue: 事件绑定首采 120B', evBytes.includes('120 字节'), evBytes)

  await pageA.fill('[data-testid=review-note]', 'Vue 链路复查：120B 达标')
  await pageA.click('[data-testid=add-review]')
  await pageA.waitForSelector('[data-testid=review-verdict]')
  check('Vue: 复查达标结论', (await pageA.textContent('[data-testid=review-verdict]')).includes('达到'))
  await pageA.click('[data-testid=confirm-event]')
  await pageA.waitForSelector('[data-testid=confirmed-banner]')
  check('Vue: 确认成功并锁定', (await pageA.textContent('[data-testid=confirmed-banner]')).includes('证据已锁定'))

  await pageA.waitForSelector(`[data-testid=trace-row-${s1.id}]`)
  await pageA.waitForSelector(`[data-testid=trace-row-${s2.id}]`)
  const c1 = await pageA.textContent(`[data-testid=trace-content-${s1.id}]`)
  const c2 = await pageA.textContent(`[data-testid=trace-content-${s2.id}]`)
  check('Vue: 回查 S1=120 原文', c1 === w120.v, `len=${c1.length}`)
  check('Vue: 回查 S2=40 原文', c2 === w40.v, `len=${c2.length}`)
  const otherCount = await pageA.locator('[data-testid^=other-record-]').count()
  check('Vue: 另一稿件同名记录隔离列出', otherCount >= 1, `${otherCount} 条`)

  // 小清单 <100 分支（Vue）
  const pageC = await ctx.newPage()
  await openVueStorage(pageC)
  await pageC.fill('[data-testid=console-manuscript]', 'Vue小清单稿')
  await pageC.fill('[data-testid=console-key]', 'vue.small.key')
  await pageC.click('[data-testid=fill-small]')
  await pageC.click('[data-testid=write-and-audit]')
  await pageC.waitForFunction(() => (document.querySelector('[data-testid=console-message]')?.textContent || '').includes('48 字节'))
  const sSmall = await pageC.evaluate(() => {
    const all = JSON.parse(localStorage.getItem('script-guard-desk:entries')).storage
    return all.filter((r) => r['稿件标识'] === 'Vue小清单稿').at(-1)
  })
  await pageC.click(`[data-testid=register-violation-${sSmall.id}]`)
  await pageC.waitForURL(/\/violation\/new\?sampling=\d+/)
  await pageC.waitForSelector('[data-testid=register-bound-sampling]')
  await pageC.click('[data-testid=submit-violation]')
  await pageC.waitForSelector('[data-testid=case-detail-modal]')
  await pageC.fill('[data-testid=review-note]', '48B 不足阈值')
  await pageC.click('[data-testid=add-review]')
  await pageC.waitForSelector('[data-testid=review-verdict]')
  const disabled = await pageC.locator('[data-testid=confirm-event]').isDisabled()
  check('Vue: <100B 复查留痕且确认禁用', (await pageC.textContent('[data-testid=review-verdict]')).includes('未达到') && disabled)

  await browser.close()
  console.log(`\nVue 链路失败项: ${failures.length}`)
  process.exit(failures.length ? 1 : 0)
})().catch((e) => { console.error(e); process.exit(1) })
