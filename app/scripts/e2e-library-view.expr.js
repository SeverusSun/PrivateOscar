// Open the community sticker library tab and wait for the seeded sticker.
(async () => {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  await sleep(1200)
  const tab = [...document.querySelectorAll('nav button')].find((node) => node.textContent.trim() === '贴纸库')
  if (!tab) return 'FAIL: no stickers tab'
  tab.click()
  await sleep(1800)
  const img = [...document.querySelectorAll('img')].find((node) => node.alt === '肖申克的救赎')
  img?.scrollIntoView({ block: 'center' })
  await sleep(500)
  return 'ok sticker visible: ' + document.body.innerText.includes('肖申克的救赎')
})()
