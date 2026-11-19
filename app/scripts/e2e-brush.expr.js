(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const log = []
  const buttons = () => [...document.querySelectorAll('button')]
  const byText = (text) => buttons().find((n) => n.textContent.trim().includes(text))
  const canvasAlpha = (fx, fy) => {
    const canvas = document.querySelector('canvas')
    if (!canvas) return -1
    const context = canvas.getContext('2d')
    return context.getImageData(Math.floor(canvas.width * fx), Math.floor(canvas.height * fy), 1, 1).data[3]
  }

  buttons().find((n) => n.textContent.trim() === '贴纸墙')?.click()
  await sleep(600)

  // 导入一张合成截图
  const canvas = document.createElement('canvas')
  canvas.width = 1024
  canvas.height = 1024
  const ctx = canvas.getContext('2d')
  const gradient = ctx.createLinearGradient(0, 0, 1024, 1024)
  gradient.addColorStop(0, '#2b6cb0')
  gradient.addColorStop(1, '#63b3ed')
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, 1024, 1024)
  ctx.fillStyle = '#dd6b20'
  ctx.beginPath()
  ctx.arc(512, 512, 280, 0, Math.PI * 2)
  ctx.fill()
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'))
  const file = new File([blob], 'brush-shot.png', { type: 'image/png' })
  const input = document.querySelector('input[type=file]')
  const transfer = new DataTransfer()
  transfer.items.add(file)
  input.files = transfer.files
  input.dispatchEvent(new Event('change', { bubbles: true }))

  for (let i = 0; i < 80; i += 1) {
    await sleep(500)
    if (document.querySelector('canvas') && document.body.textContent.includes('状态：已编码')) break
  }
  log.push('encoded: ' + Boolean(document.querySelector('canvas')))

  // 布局断言
  const importButton = byText('导入电影截图')
  const clearButton = byText('清空截图')
  log.push('same height: ' + (Math.abs(importButton.getBoundingClientRect().height - clearButton.getBoundingClientRect().height) <= 1))
  log.push('header thumbs: ' + Boolean(importButton.parentElement.querySelector('button[aria-current]')))
  log.push('no encoded badge: ' + !document.body.textContent.includes('已编码 1/'))
  const nav = byText('上一张')
  log.push('nav below batch: ' + (nav.getBoundingClientRect().top > byText('批量生成').getBoundingClientRect().bottom))
  log.push('no counter: ' + !/1 \/ 1/.test(document.body.textContent))

  // 分割出圆
  const rect = document.querySelector('canvas').getBoundingClientRect()
  const point = (fx, fy) => ({ clientX: rect.left + rect.width * fx, clientY: rect.top + rect.height * fy })
  const center = point(0.5, 0.5)
  document.querySelector('canvas').dispatchEvent(new PointerEvent('pointerdown', { ...center, bubbles: true, pointerId: 1, isPrimary: true }))
  for (let i = 0; i < 40; i += 1) {
    await sleep(400)
    if (document.body.textContent.includes('最佳分数')) break
  }
  log.push('segmented: ' + document.body.textContent.includes('最佳分数'))
  log.push('corner alpha before: ' + canvasAlpha(0.05, 0.05))

  // 画笔涂抹
  byText('画笔')?.click()
  await sleep(300)
  const brushCanvas = document.querySelector('canvas')
  const from = point(0.04, 0.04)
  const to = point(0.2, 0.2)
  brushCanvas.dispatchEvent(new PointerEvent('pointerdown', { ...from, bubbles: true, pointerId: 2, isPrimary: true }))
  for (let i = 1; i <= 12; i += 1) {
    brushCanvas.dispatchEvent(new PointerEvent('pointermove', {
      clientX: from.clientX + (to.clientX - from.clientX) * (i / 12),
      clientY: from.clientY + (to.clientY - from.clientY) * (i / 12),
      bubbles: true,
      pointerId: 2,
      isPrimary: true,
    }))
  }
  brushCanvas.dispatchEvent(new PointerEvent('pointerup', { ...to, bubbles: true, pointerId: 2, isPrimary: true }))
  await sleep(400)
  log.push('corner alpha after paint: ' + canvasAlpha(0.05, 0.05))
  log.push('undo enabled: ' + !byText('撤销画笔').disabled)

  // 单步撤销
  byText('撤销画笔').click()
  await sleep(500)
  log.push('corner alpha after undo: ' + canvasAlpha(0.05, 0.05))
  log.push('undo disabled again: ' + byText('撤销画笔').disabled)
  return log.join(' | ')
})()
