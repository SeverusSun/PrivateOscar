// Headless e2e for mask overlay colour + absence of generation-side outline controls.
(async () => {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  const text = () => document.body.innerText
  const waitFor = async (needle, timeout = 240000) => {
    const started = Date.now()
    while (Date.now() - started < timeout) {
      if (text().includes(needle)) return true
      await sleep(400)
    }
    return false
  }
  const trigger = [...document.querySelectorAll('button')].find((node) => node.textContent.includes('贴纸生成'))
  trigger?.click()
  await sleep(800)

  const canvas = document.createElement('canvas')
  canvas.width = 1024
  canvas.height = 1024
  const context = canvas.getContext('2d')
  context.fillStyle = '#0ea5e9'
  context.fillRect(0, 0, 1024, 1024)
  context.fillStyle = '#f97316'
  context.beginPath()
  context.arc(512, 512, 300, 0, Math.PI * 2)
  context.fill()
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'))
  const transfer = new DataTransfer()
  transfer.items.add(new File([blob], 'e2e-mask.png', { type: 'image/png' }))
  const input = document.querySelector('input[type=file]')
  input.files = transfer.files
  input.dispatchEvent(new Event('change', { bubbles: true }))
  if (!(await waitFor('已编码 1/1', 240000))) return 'FAIL: encode timeout'

  const preview = [...document.querySelectorAll('img[alt="e2e-mask.png"]')].find((node) => node.parentElement?.querySelector('canvas'))
  const layer = preview.parentElement.querySelector('canvas')
  const rect = layer.getBoundingClientRect()
  layer.dispatchEvent(new PointerEvent('pointerdown', {
    bubbles: true,
    clientX: rect.left + rect.width / 2,
    clientY: rect.top + rect.height / 2,
  }))
  if (!(await waitFor('最佳分数', 120000))) return 'FAIL: segment timeout'

  const before = layer.getContext('2d').getImageData(620, 512, 1, 1).data
  const hasColourInput = Boolean(document.querySelector('input[aria-label="蒙版颜色"]'))
  const swatches = document.querySelectorAll('button[aria-label^="使用蒙版颜色"]').length
  document.querySelector('button[aria-label="使用蒙版颜色 #f97316"]')?.click()
  await sleep(600)
  const after = layer.getContext('2d').getImageData(620, 512, 1, 1).data
  const outlineUI = [...document.querySelectorAll('label')].some((node) => node.textContent.trim() === '描边')
  return JSON.stringify({
    hasColourInput,
    swatches,
    before: [...before],
    after: [...after],
    outlineUIInGenerateCard: outlineUI,
  })
})()
