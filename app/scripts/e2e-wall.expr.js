// Headless e2e for the wall card: generate one sticker, add it to the canvas, export the wall.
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
  transfer.items.add(new File([blob], 'e2e-shot.png', { type: 'image/png' }))
  const input = document.querySelector('input[type=file]')
  if (!input) return 'FAIL: no file input'
  input.files = transfer.files
  input.dispatchEvent(new Event('change', { bubbles: true }))

  const encoded = await waitFor('已编码 1/1', 240000)
  log.push('encoded: ' + encoded)
  if (!encoded) return 'FAIL: encode timeout; text=' + text().slice(0, 800)

  const previews = [...document.querySelectorAll('img[alt="e2e-shot.png"]')]
  const preview = previews.find((node) => node.parentElement?.querySelector('canvas'))
  if (!preview) return 'FAIL: no preview image (' + previews.length + ')'
  const layer = preview.parentElement.querySelector('canvas')
  const rect = layer.getBoundingClientRect()
  layer.dispatchEvent(new PointerEvent('pointerdown', {
    bubbles: true,
    clientX: rect.left + rect.width / 2,
    clientY: rect.top + rect.height / 2,
  }))
  const segmented = await waitFor('最佳分数', 120000)
  log.push('segmented: ' + segmented)
  if (!segmented) return 'FAIL: segment timeout; text=' + text().slice(0, 1200)

  const generate = [...document.querySelectorAll('button')].find((node) => node.textContent.trim() === '生成当前贴纸')
  if (!generate) return 'FAIL: no generate button'
  generate.click()
  const generated = await waitFor('下载 PNG', 30000)
  log.push('generated: ' + generated)
  if (!generated) return 'FAIL: generate timeout; text=' + text().slice(0, 1200)

  // 展开私人贴纸墙，点刚生成的贴纸加入画布
  const wallTrigger = [...document.querySelectorAll('button')].find((node) => node.textContent.includes('私人贴纸墙'))
  if (!wallTrigger) return 'FAIL: no wall trigger'
  wallTrigger.click()
  await sleep(800)
  log.push('wall opened: ' + text().includes('导出贴纸墙'))

  const localLabel = [...document.querySelectorAll('p')].find((node) => node.textContent.includes('刚生成的贴纸'))
  const localButton = localLabel?.parentElement?.querySelector('button[title]')
  log.push('local button: ' + Boolean(localButton))
  if (!localButton) return 'FAIL: no local sticker button; text=' + text().slice(0, 800)
  localButton.click()
  const added = await waitFor('贴纸 1 张', 30000)
  log.push('layer added: ' + added + ' toasts: ' + [...document.querySelectorAll('[data-sonner-toast]')].map((n) => n.textContent).join(' / '))

  const exportButton = [...document.querySelectorAll('button')].find((node) => node.textContent.includes('导出贴纸墙'))
  if (!exportButton) return 'FAIL: no export button'
  exportButton.click()
  const exported = await waitFor('贴纸画已生成', 60000)
  log.push('wall exported: ' + exported)

  return log.join('\n') + '\n---TEXT---\n' + text().slice(0, 1800)
})()
