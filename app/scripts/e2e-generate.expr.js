// Headless e2e for the generate card: inject a synthetic screenshot, encode, click, generate.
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

  // 1. 展开「贴纸生成」折叠卡
  const trigger = [...document.querySelectorAll('button')].find((node) => node.textContent.includes('贴纸生成'))
  if (!trigger) return 'FAIL: no generate trigger'
  trigger.click()
  await sleep(800)
  log.push('opened card: ' + text().includes('导入电影截图'))

  // 2. 合成一张 640×640 截图并塞进 file input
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
  const file = new File([blob], 'e2e-shot.png', { type: 'image/png' })
  const transfer = new DataTransfer()
  transfer.items.add(file)
  const input = document.querySelector('input[type=file]')
  if (!input) return 'FAIL: no file input'
  input.files = transfer.files
  input.dispatchEvent(new Event('change', { bubbles: true }))

  // 3. 等模型加载 + 编码完成
  const encoded = await waitFor('已编码 1/1', 240000)
  log.push('encoded: ' + encoded)
  if (!encoded) return 'FAIL: encode timeout; text=' + text().slice(0, 800)

  // 4. 点击主体中心（画布 pointerdown）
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

  preview.scrollIntoView({ block: 'center' })
  await sleep(400)

  // 4b. 读取蒙版叠加层像素，确认蒙版范围
  const overlay = layer.getContext('2d').getImageData(0, 0, layer.width, layer.height)
  let opaque = 0
  for (let i = 3; i < overlay.data.length; i += 4) if (overlay.data[i] > 0) opaque++
  const at = (x, y) => overlay.data[(y * layer.width + x) * 4 + 3]
  log.push('mask pixels=' + opaque + '/' + (layer.width * layer.height) + ' center=' + at(512, 512) + ' corner=' + at(5, 5))

  // 5. 生成透明贴纸
  const generate = [...document.querySelectorAll('button')].find((node) => node.textContent.trim() === '生成当前贴纸')
  if (!generate) return 'FAIL: no generate button'
  generate.click()
  const generated = await waitFor('贴纸 ', 30000)
  log.push('generated: ' + generated)

  return log.join('\n') + '\n---TEXT---\n' + text().slice(0, 1600)
})()
