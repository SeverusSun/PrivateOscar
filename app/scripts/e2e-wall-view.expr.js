// Headless view for the wall canvas: generate one sticker, add it, scroll the board into view.
(async () => {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  const text = () => document.body.innerText
  const waitFor = async (needle, timeout = 180000) => {
    const started = Date.now()
    while (Date.now() - started < timeout) {
      if (text().includes(needle)) return true
      await sleep(500)
    }
    return false
  }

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
  transfer.items.add(new File([blob], 'e2e-shot.png', { type: 'image/png' }))
  const input = document.querySelector('input[type=file]')
  if (!input) return 'FAIL: no file input'
  input.files = transfer.files
  input.dispatchEvent(new Event('change', { bubbles: true }))

  if (!(await waitFor('已编码 1/1', 240000))) return 'FAIL: encode timeout'
  const previews = [...document.querySelectorAll('img[alt="e2e-shot.png"]')]
  const preview = previews.find((node) => node.parentElement?.querySelector('canvas'))
  if (!preview) return 'FAIL: no preview image'
  const layer = preview.parentElement.querySelector('canvas')
  const rect = layer.getBoundingClientRect()
  layer.dispatchEvent(new PointerEvent('pointerdown', {
    bubbles: true,
    clientX: rect.left + rect.width / 2,
    clientY: rect.top + rect.height / 2,
  }))
  if (!(await waitFor('最佳分数', 120000))) return 'FAIL: segment timeout'

  const generate = [...document.querySelectorAll('button')].find((node) => node.textContent.trim() === '生成当前贴纸')
  generate.click()
  if (!(await waitFor('下载 PNG', 30000))) return 'FAIL: generate timeout'

  const wallTrigger = [...document.querySelectorAll('button')].find((node) => node.textContent.includes('私人贴纸墙'))
  wallTrigger.click()
  await sleep(800)
  const localLabel = [...document.querySelectorAll('p')].find((node) => node.textContent.includes('刚生成的贴纸'))
  const localButton = localLabel?.parentElement?.querySelector('button[title]')
  if (!localButton) return 'FAIL: no local sticker button'
  localButton.click()
  if (!(await waitFor('贴纸 1 张', 30000))) return 'FAIL: layer not added'

  const board = [...document.querySelectorAll('div')].find((node) => node.style?.aspectRatio && node.querySelector('img'))
  board?.scrollIntoView({ block: 'center' })
  await sleep(800)
  return `wall view ready: ${Boolean(board)}; texts=${text().includes('导出贴纸墙')}`
})()
