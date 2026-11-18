// Headless e2e for the community sticker library and wall gallery.
(async () => {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  const text = () => document.body.innerText
  const waitFor = async (needle, timeout = 30000) => {
    const started = Date.now()
    while (Date.now() - started < timeout) {
      if (text().includes(needle)) return true
      await sleep(400)
    }
    return false
  }
  const log = []

  await sleep(1500)
  const stickerTab = [...document.querySelectorAll('nav button')].find((node) => node.textContent.trim() === '贴纸库')
  if (!stickerTab) return 'FAIL: no stickers tab'
  stickerTab.click()
  const hasSticker = await waitFor('肖申克的救赎', 20000)
  log.push('library shows sticker: ' + hasSticker)
  log.push('filters: ' + text().includes('关联电影'))

  const stickerImg = [...document.querySelectorAll('img')].find((node) => node.alt === '肖申克的救赎')
  if (!stickerImg) return 'FAIL: no sticker img; text=' + text().slice(0, 800)
  stickerImg.closest('button').click()
  const opened = await waitFor('图片 UUID', 10000)
  log.push('sticker dialog: ' + opened)
  log.push('dialog tags: ' + text().includes('蒂姆·罗宾斯'))
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  await sleep(600)

  const postersTab = [...document.querySelectorAll('nav button')].find((node) => node.textContent.trim() === '海报展示')
  if (!postersTab) return 'FAIL: no posters tab'
  postersTab.click()
  await sleep(600)
  const select = document.querySelector('#community-poster-type')
  if (!select) return 'FAIL: no poster type select'
  const setValue = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set
  setValue.call(select, 'wall')
  select.dispatchEvent(new Event('change', { bubbles: true }))
  const hasWall = await waitFor('贴纸画 · 1 张贴纸', 20000)
  log.push('wall gallery shows wall: ' + hasWall)

  return log.join('\n') + '\n---TEXT---\n' + text().slice(0, 1500)
})()
