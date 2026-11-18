// 375px viewport: measure page overflow across every tab.
(async () => {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  await sleep(1500)
  const tabs = ['同步', '影库', '评选', '奥斯卡', 'Top榜', '贴纸墙', '人人奥斯卡', '关于']
  const report = []
  for (const label of tabs) {
    const button = [...document.querySelectorAll('nav button')].find((node) => node.textContent.trim() === label)
    if (!button) {
      report.push(`${label}: missing`)
      continue
    }
    button.click()
    await sleep(900)
    const scrollWidth = document.documentElement.scrollWidth
    report.push(`${label}: ${scrollWidth}`)
  }
  return `innerWidth=${window.innerWidth} max=${Math.max(...report.map((line) => Number(line.slice(line.indexOf(': ') + 2)) || 0))} ${report.join(' | ')}`
})()
