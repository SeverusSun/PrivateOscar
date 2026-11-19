(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const log = []
  const buttons = () => [...document.querySelectorAll('button')]
  const byText = (text) => buttons().find((n) => n.textContent.trim().includes(text))

  // 打开贴纸墙
  const nav = buttons().find((n) => n.textContent.trim() === '贴纸墙')
  nav?.click()
  await sleep(600)

  // 清空画布（两次点击确认）
  for (let i = 0; i < 3; i += 1) {
    const clear = byText('清空画布')
    if (!clear) break
    clear.click()
    await sleep(300)
  }
  await sleep(300)
  log.push('canvas cleared: ' + document.body.textContent.includes('贴纸 0 张'))

  // 从贴纸库加入一张
  const before = [...document.querySelectorAll('button[title]')].map((n) => n.getAttribute('title'))
  const libraryButton = [...document.querySelectorAll('button[title]')].find((n) => (n.getAttribute('title') || '').includes('用过'))
  log.push('library button: ' + Boolean(libraryButton) + ' title=' + (libraryButton?.getAttribute('title') || ''))
  libraryButton?.click()
  await sleep(800)
  log.push('canvas has one: ' + document.body.textContent.includes('贴纸 1 张'))

  // 导出贴纸墙
  const exportButton = byText('导出贴纸墙')
  exportButton?.click()
  for (let i = 0; i < 40; i += 1) {
    await sleep(300)
    if (document.body.textContent.includes('贴纸画已生成')) break
  }
  log.push('export dialog: ' + document.body.textContent.includes('贴纸画已生成'))
  const close = document.querySelector('button[aria-label="Close"]')
  close?.click()
  await sleep(500)
  return log.join(' | ')
})()
