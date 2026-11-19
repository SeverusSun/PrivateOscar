import { useState } from 'react'
import { Heart, Loader2, Share2, Upload } from 'lucide-react'
import { toast } from 'sonner'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import SupportAuthorDialog from '@/components/SupportAuthorDialog'
import { shareSite } from '@/lib/shareSite'

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  pictureId: string | null
  uploading: boolean
  onUpload: () => void
}

export default function WallExportDialog({ open, onOpenChange, pictureId, uploading, onUpload }: Props) {
  const [supportOpen, setSupportOpen] = useState(false)
  const [sharing, setSharing] = useState(false)

  async function handleShare() {
    if (sharing) return
    setSharing(true)
    try {
      const result = await shareSite()
      if (result === 'copied') toast.success('本站链接已复制，可以粘贴分享')
    } catch {
      toast.error('分享失败，请复制浏览器地址分享本站')
    } finally {
      setSharing(false)
    }
  }

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>贴纸画已生成</DialogTitle>
            <DialogDescription asChild>
              <div className="space-y-1 text-sm text-muted-foreground">
                <p>JPEG 已下载到本地，图片标识为 {pictureId}。</p>
                <p>可以上传到「人人奥斯卡 → 海报展示 → 贴纸画」默认公开，也可以直接关闭本窗口只留在本地。</p>
              </div>
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button
              variant="outline"
              className="min-h-11 w-full sm:flex-1"
              onClick={() => {
                onOpenChange(false)
                setSupportOpen(true)
              }}
            >
              <Heart className="mr-2 h-4 w-4" />
              支持作者
            </Button>
            <Button className="min-h-11 w-full sm:flex-1" onClick={onUpload} disabled={uploading}>
              {uploading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Upload className="mr-2 h-4 w-4" />}
              上传贴纸画
            </Button>
            <Button variant="outline" className="min-h-11 w-full sm:flex-1" onClick={() => void handleShare()} disabled={sharing}>
              <Share2 className="mr-2 h-4 w-4" />
              {sharing ? '分享中…' : '分享本站'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
      <SupportAuthorDialog
        open={supportOpen}
        onOpenChange={(next) => {
          setSupportOpen(next)
          if (!next) onOpenChange(true)
        }}
      />
    </>
  )
}
