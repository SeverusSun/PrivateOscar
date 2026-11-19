(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const log = []
  const buttons = () => [...document.querySelectorAll('button')]
  const byText = (text) => buttons().find((n) => n.textContent.trim().includes(text))

  // 社区贴纸库：排序切换为使用量
  byText('人人奥斯卡')?.click()
  await sleep(700)
  byText('贴纸库')?.click()
  await sleep(1200)
  const select = document.querySelector('#sticker-sort')
  const hasUsesOption = [...(select?.options ?? [])].some((option) => option.textContent === '使用量')
  log.push('uses option: ' + hasUsesOption)
  if (select) {
    const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set
    setter.call(select, 'uses')
    select.dispatchEvent(new Event('change', { bubbles: true }))
  }
  await sleep(1500)
  const cardText = document.querySelector('article')?.textContent ?? ''
  log.push('card uses text: ' + cardText.includes('用过 1 次'))

  // 私人贴纸墙：排序按钮
  byText('贴纸墙')?.click()
  await sleep(900)
  const usesButton = buttons().find((n) => n.textContent.trim() === '按使用量')
  log.push('wall uses button: ' + Boolean(usesButton))
  usesButton?.click()
  await sleep(1200)
  const titles = [...document.querySelectorAll('button[title]')].map((n) => n.getAttribute('title') || '')
  log.push('wall uses sorted: ' + titles.some((title) => title.includes('用过 1 次')))
  return log.join(' | ')
})()
