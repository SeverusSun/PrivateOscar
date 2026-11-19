const SHARE_TITLE = 'Private_Oscar（私人奥斯卡）'
const SHARE_TEXT = '基于豆瓣书影音档案，生成属于你的私人奥斯卡海报、贴纸与贴纸画。'

export function copySiteUrl(): Promise<void> {
  const url = window.location.href
  if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(url)
  const textarea = document.createElement('textarea')
  textarea.value = url
  textarea.style.position = 'fixed'
  textarea.style.opacity = '0'
  document.body.appendChild(textarea)
  textarea.select()
  const copied = document.execCommand('copy')
  textarea.remove()
  return copied ? Promise.resolve() : Promise.reject(new Error('copy failed'))
}

/**
 * 优先调用系统分享，其次复制本站链接。用户取消系统分享时返回 aborted。
 */
export async function shareSite(): Promise<'shared' | 'copied' | 'aborted'> {
  if (navigator.share) {
    try {
      await navigator.share({ title: SHARE_TITLE, text: SHARE_TEXT, url: window.location.href })
      return 'shared'
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === 'AbortError') return 'aborted'
    }
  }
  await copySiteUrl()
  return 'copied'
}
