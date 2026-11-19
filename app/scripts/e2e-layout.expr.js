(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const log = []
  const buttons = () => [...document.querySelectorAll('button')]
  const byText = (text) => buttons().find((n) => n.textContent.trim().includes(text))
  byText('贴纸墙')?.click()
  await sleep(600)

  const makeFile = async (name) => {
    const source = document.createElement('canvas')
    source.width = 640
    source.height = 480
    const ctx = source.getContext('2d')
    ctx.fillStyle = '#2b6cb0'
    ctx.fillRect(0, 0, 640, 480)
    ctx.fillStyle = '#dd6b20'
    ctx.beginPath()
    ctx.arc(320, 240, 120, 0, Math.PI * 2)
    ctx.fill()
    const blob = await new Promise((resolve) => source.toBlob(resolve, 'image/png'))
    return new File([blob], name, { type: 'image/png' })
  }

  const input = document.querySelector('input[type=file]')
  const transfer = new DataTransfer()
  transfer.items.add(await makeFile('layout-1.png'))
  input.files = transfer.files
  input.dispatchEvent(new Event('change', { bubbles: true }))
  await sleep(2500)

  const clear = byText('清空截图')
  const strip = document.querySelector('button[title="layout-1.png"]')?.parentElement
  const clearRect = clear.getBoundingClientRect()
  const stripRect = strip.getBoundingClientRect()
  log.push('adjacent gap: ' + Math.round(stripRect.left - clearRect.right))
  log.push('same row: ' + (Math.abs(stripRect.top + stripRect.height / 2 - (clearRect.top + clearRect.height / 2)) < 6))

  const transfer2 = new DataTransfer()
  for (let i = 1; i <= 8; i += 1) transfer2.items.add(await makeFile(`layout-many-${i}.png`))
  input.files = transfer2.files
  input.dispatchEvent(new Event('change', { bubbles: true }))
  await sleep(3000)
  const strip2 = document.querySelector('button[title="layout-1.png"]')?.parentElement
  log.push('scrollable: ' + (strip2.scrollWidth > strip2.clientWidth))
  log.push('single row height: ' + Math.round(clear.getBoundingClientRect().height))
  log.push('no page overflow: ' + (document.documentElement.scrollWidth <= document.documentElement.clientWidth))
  return log.join(' | ')
})()
