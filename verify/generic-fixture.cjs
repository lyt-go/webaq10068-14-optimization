/* 兼容外部播种的「通用形状」720 条 storage 记录（只有中文字段、无 sample 扩展）。 */
const { chromium } = require('/usr/local/lib/node_modules/playwright')
const BASE = 'http://127.0.0.1:4173'
;(async () => {
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] })
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  await ctx.addInitScript(() => {
    const rows = []
    for (let i = 1; i <= 720; i++) {
      rows.push({
        id: i, status: i % 2 ? '待确认' : '草稿', pending: true, abnormal: false,
        存储类型: 'localStorage', 键名列表: `generic-key-${i % 90}`, 数据体积: `体积样例${i}`,
        稿件标识: `通用稿件-${i % 15}`, 经手编辑: '种子编辑', 登记日期: '2026-09-01', 备注: `generic ${i}`,
      })
    }
    localStorage.setItem('script-guard-desk:entries', JSON.stringify({ storage: rows }))
  })
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))
  await page.goto(`${BASE}/storage`, { waitUntil: 'networkidle' })
  await page.waitForSelector('[data-testid=sampling-console]')
  await page.waitForSelector('[data-testid=row-720]')
  await page.fill('[data-testid=filter-键名列表]', 'generic-key-1')
  await page.click('[data-testid=query]')
  await page.waitForFunction(() => {
    const s = document.querySelector('[data-testid=locate-summary]')?.textContent || ''
    return /命中 \d+ 笔采样/.test(s)
  })
  const summary = await page.textContent('[data-testid=locate-summary]')
  const rowCount = await page.locator('tbody tr[data-testid^="row-"]').count()
  // 重置后打开首屏第一条（最新 id=720）的详情，归一化路径不应崩溃
  await page.click('[data-testid=reset]')
  await page.waitForSelector('[data-testid=row-720]')
  await page.click('[data-testid=view-sampling-720]')
  await page.waitForSelector('[data-testid=sampling-detail-modal]')
  const detailCode = await page.textContent('[data-testid=detail-manuscript]')
  console.log('summary:', summary.trim())
  console.log('first page rows:', rowCount)
  console.log('detail manuscript:', detailCode)
  console.log('page errors:', errors.length ? errors : 'none')
  const ok = /命中 \d+ 笔采样/.test(summary) && rowCount > 0 && detailCode.includes('通用稿件') && errors.length === 0
  console.log(ok ? 'GENERIC FIXTURE OK ✅' : 'GENERIC FIXTURE FAIL ❌')
  await browser.close()
  process.exit(ok ? 0 : 1)
})().catch((e) => { console.error(e); process.exit(1) })
