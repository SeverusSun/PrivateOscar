(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const log = []
  const buttons = () => [...document.querySelectorAll('button')]
  const byText = (text) => buttons().find((n) => n.textContent.trim().includes(text))
  const canvas = () => document.querySelector('canvas')
  const alphaAt = (fx, fy) => {
    const node = canvas()
    return node.getContext('2d').getImageData(Math.floor(node.width * fx), Math.floor(node.height * fy), 1, 1).data[3]
  }
  const stickerSize = () => (document.body.textContent.match(/贴纸 (\d+)×(\d+)/) || []).slice(1).join('x')

  buttons().find((n) => n.textContent.trim() === '贴纸墙')?.click()
  await sleep(600)

  const source = document.createElement('canvas')
  source.width = 1024
  source.height = 1024
  const ctx = source.getContext('2d')
  ctx.fillStyle = '#2b6cb0'
  ctx.fillRect(0, 0, 1024, 1024)
  ctx.fillStyle = '#dd6b20'
  ctx.beginPath()
  ctx.arc(512, 512, 240, 0, Math.PI * 2)
  ctx.fill()
  const blob = await new Promise((resolve) => source.toBlob(resolve, 'image/png'))
  const transfer = new DataTransfer()
  transfer.items.add(new File([blob], 'brush-shot2.png', { type: 'image/png' }))
  const input = document.querySelector('input[type=file]')
  input.files = transfer.files
  input.dispatchEvent(new Event('change', { bubbles: true }))
  for (let i = 0; i < 80; i += 1) {
    await sleep(500)
    if (canvas() && document.body.textContent.includes('状态：已编码')) break
  }

  const rect = canvas().getBoundingClientRect()
  const at = (fx, fy) => ({ clientX: rect.left + rect.width * fx, clientY: rect.top + rect.height * fy })
  canvas().dispatchEvent(new PointerEvent('pointerdown', { ...at(0.5, 0.5), bubbles: true, pointerId: 1, isPrimary: true }))
  for (let i = 0; i < 40; i += 1) {
    await sleep(400)
    if (document.body.textContent.includes('最佳分数')) break
  }
  byText('生成当前贴纸').click()
  await sleep(600)
  log.push('size before paint: ' + stickerSize())

  byText('画笔')?.click()
  await sleep(200)
  const stroke = (fx, fy, id) => {
    const node = canvas()
    node.dispatchEvent(new PointerEvent('pointerdown', { ...at(fx, fy), bubbles: true, pointerId: id, isPrimary: true }))
    node.dispatchEvent(new PointerEvent('pointerup', { ...at(fx, fy), bubbles: true, pointerId: id, isPrimary: true }))
  }

  stroke(0.08, 0.08, 2)
  await sleep(300)
  byText('生成当前贴纸').click()
  await sleep(600)
  log.push('size after paint: ' + stickerSize())

  stroke(0.92, 0.08, 3)
  await sleep(300)
  log.push('two corners painted: ' + (alphaAt(0.08, 0.08) > 0) + '/' + (alphaAt(0.92, 0.08) > 0))
  byText('撤销画笔').click()
  await sleep(400)
  log.push('after undo one: ' + (alphaAt(0.08, 0.08) > 0) + '/' + (alphaAt(0.92, 0.08) > 0))

  // 清空按钮两次确认
  byText('清空截图').click()
  await sleep(200)
  log.push('armed text: ' + document.body.textContent.includes('再次点击确认'))
  log.push('shots kept: ' + Boolean(canvas()))
  byText('再次点击确认').click()
  await sleep(500)
  log.push('cleared: ' + !document.body.textContent.includes('截图：'))
  return log.join(' | ')
})()
