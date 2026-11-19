// Headless e2e for the sticker wall editing features (P6).
(async () => {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  const text = () => document.body.innerText
  const waitFor = async (needle, timeout = 180000) => {
    const started = Date.now()
    while (Date.now() - started < timeout) {
      if (text().includes(needle)) return true
      await sleep(400)
    }
    return false
  }
  const waitUntil = async (fn, timeout = 30000) => {
    const started = Date.now()
    while (Date.now() - started < timeout) {
      const value = fn()
      if (value) return value
      await sleep(300)
    }
    return null
  }
  const toasts = () => [...document.querySelectorAll('[data-sonner-toast]')].map((node) => node.textContent).join(' | ')
  const buttonByText = (needle) => [...document.querySelectorAll('button')].find((node) => node.textContent.trim() === needle)
  const log = []

  const trigger = [...document.querySelectorAll('button')].find((node) => node.textContent.includes('贴纸生成'))
  if (!trigger) return 'FAIL: no generate trigger'
  trigger.click()
  await sleep(800)

  const canvas = document.createElement('canvas')
  canvas.width = 1024
  canvas.height = 1024
  const context = canvas.getContext('2d')
  const gradient = context.createLinearGradient(0, 0, 1024, 1024)
  gradient.addColorStop(0, '#7c3aed')
  gradient.addColorStop(1, '#0ea5e9')
  context.fillStyle = gradient
  context.fillRect(0, 0, 1024, 1024)
  context.fillStyle = '#f97316'
  context.beginPath()
  context.arc(512, 512, 300, 0, Math.PI * 2)
  context.fill()
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'))
  const transfer = new DataTransfer()
  transfer.items.add(new File([blob], 'e2e-edit.png', { type: 'image/png' }))
  const input = document.querySelector('input[type=file]')
  if (!input) return 'FAIL: no file input'
  input.files = transfer.files
  input.dispatchEvent(new Event('change', { bubbles: true }))

  if (!(await waitFor('已编码 1/1', 240000))) return 'FAIL: encode timeout; text=' + text().slice(0, 600)
  const previews = [...document.querySelectorAll('img[alt="e2e-edit.png"]')]
  const preview = previews.find((node) => node.parentElement?.querySelector('canvas'))
  if (!preview) return 'FAIL: no preview image'
  const layerCanvas = preview.parentElement.querySelector('canvas')
  const rect = layerCanvas.getBoundingClientRect()
  layerCanvas.dispatchEvent(new PointerEvent('pointerdown', {
    bubbles: true,
    clientX: rect.left + rect.width / 2,
    clientY: rect.top + rect.height / 2,
  }))
  if (!(await waitFor('最佳分数', 120000))) return 'FAIL: segment timeout'
  const generate = buttonByText('生成当前贴纸')
  if (!generate) return 'FAIL: no generate button'
  generate.click()
  if (!(await waitFor('下载 PNG', 30000))) return 'FAIL: generate timeout'

  const wallTrigger = [...document.querySelectorAll('button')].find((node) => node.textContent.includes('私人贴纸墙'))
  if (!wallTrigger) return 'FAIL: no wall trigger'
  wallTrigger.click()
  await sleep(800)

  const addLocal = async () => {
    const label = [...document.querySelectorAll('p')].find((node) => node.textContent.includes('刚生成的贴纸'))
    const button = label?.parentElement?.querySelector('button[title]')
    if (!button) return false
    button.click()
    return true
  }

  log.push('add first: ' + (await addLocal()) + ' -> ' + (await waitFor('贴纸 1 张', 30000)))
  const handles = Boolean(document.querySelector('button[aria-label="旋转贴纸"]')) && Boolean(document.querySelector('button[aria-label="缩放贴纸"]'))
  log.push('handles: ' + handles + ' reset size: ' + Boolean(document.querySelector('button[aria-label="恢复默认大小"]')) + ' reset rotate: ' + Boolean(document.querySelector('button[aria-label="恢复默认旋转"]')))

  // 已贴贴纸 tab
  buttonByText('已贴贴纸 1')?.click()
  await sleep(300)
  log.push('placed rows: ' + document.querySelectorAll('button[aria-label="选中画布上的贴纸"]').length)

  // 重复添加：第一次提示，第二次确认
  buttonByText('贴纸库')?.click()
  await sleep(300)
  await addLocal()
  await sleep(600)
  log.push('duplicate first click toast: ' + toasts())
  const stillOne = text().includes('贴纸 1 张')
  await addLocal()
  const two = await waitFor('贴纸 2 张', 20000)
  log.push('duplicate second click -> two: ' + two + ' (first stayed one: ' + stillOne + ')')

  // 底色
  document.querySelector('button[aria-label="使用底色 #1b4332"]')?.click()
  await sleep(400)
  const board = [...document.querySelectorAll('div')].find((node) => node.querySelector('img[alt=""]') && getComputedStyle(node).backgroundColor === 'rgb(27, 67, 50)')
  log.push('background applied: ' + Boolean(board))

  // 恢复默认
  buttonByText('已贴贴纸 2')?.click()
  await sleep(300)
  document.querySelector('button[aria-label="恢复默认大小"]')?.click()
  await sleep(400)
  document.querySelector('button[aria-label="恢复默认旋转"]')?.click()
  await sleep(500)
  log.push('reset toast: ' + toasts())

  // 导出浮窗
  buttonByText('导出贴纸墙')?.click()
  if (!(await waitFor('贴纸画已生成', 60000))) return 'FAIL: export dialog timeout'
  const dialog = document.querySelector('[role=dialog]')
  const dialogButtons = dialog ? [...dialog.querySelectorAll('button')].map((node) => node.textContent.trim()) : []
  log.push('dialog buttons: ' + dialogButtons.join(' / '))
  const closeButton = dialog ? [...dialog.querySelectorAll('button')].find((node) => node.textContent.trim() === 'Close') : null
  closeButton?.click()
  await sleep(500)
  log.push('dialog closed via x: ' + !document.querySelector('[role=dialog]'))

  // 改比例：两次点击
  const landscape = document.querySelector('button[data-preset="landscape"]')
  landscape?.click()
  await sleep(500)
  const warned = toasts()
  const kept = text().includes('贴纸 2 张')
  landscape?.click()
  const cleared = await waitFor('贴纸 0 张', 20000)
  log.push('preset first click warned: ' + warned + ' kept: ' + kept + ' second cleared: ' + cleared)

  return log.join('\n') + '\n---TEXT---\n' + text().slice(0, 1200)
})()
