import { useState } from 'react'
import { ChevronDown, Frame, Images } from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import StickerGenerateCard from '@/components/sticker/StickerGenerateCard'

export default function StickerWallSection() {
  const [open, setOpen] = useState({ generate: false, wall: false })

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4">
      <section className="flex flex-col gap-4 border-b pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="flex items-center gap-2 font-serif text-2xl font-bold text-[#1b4332]">
            <Images className="h-6 w-6" />
            电影贴纸墙
          </h2>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            从电影截图里抠出人物与物件，做成透明贴纸，再拼成自己的贴纸画。识别与导出都在本机完成，只有主动上传的内容才会公开。
          </p>
        </div>
      </section>

      <Card>
        <Collapsible open={open.generate} onOpenChange={(value) => setOpen((state) => ({ ...state, generate: value }))}>
          <CollapsibleTrigger asChild>
            <button type="button" className="flex w-full items-start justify-between gap-4 text-left">
              <CardHeader className="min-w-0">
                <CardTitle>贴纸生成</CardTitle>
                <CardDescription>批量导入截图，点选主体后生成透明 PNG；关联豆瓣词条与演员/导演 tag 后上传到贴纸库。</CardDescription>
              </CardHeader>
              <ChevronDown className={`mt-6 mr-6 size-4 shrink-0 text-muted-foreground transition-transform ${open.generate ? 'rotate-180' : ''}`} />
            </button>
          </CollapsibleTrigger>
          <CollapsibleContent>
            <CardContent>
              <StickerGenerateCard />
            </CardContent>
          </CollapsibleContent>
        </Collapsible>
      </Card>

      <Card>
        <Collapsible open={open.wall} onOpenChange={(value) => setOpen((state) => ({ ...state, wall: value }))}>
          <CollapsibleTrigger asChild>
            <button type="button" className="flex w-full items-start justify-between gap-4 text-left">
              <CardHeader className="min-w-0">
                <CardTitle>私人贴纸墙</CardTitle>
                <CardDescription>从贴纸库挑贴纸拖到画布上，缩放、旋转、加描边，最后导出贴纸画 JPEG。</CardDescription>
              </CardHeader>
              <ChevronDown className={`mt-6 mr-6 size-4 shrink-0 text-muted-foreground transition-transform ${open.wall ? 'rotate-180' : ''}`} />
            </button>
          </CollapsibleTrigger>
          <CollapsibleContent>
            <CardContent>
              <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed p-10 text-center text-sm text-muted-foreground">
                <Frame className="size-8 text-muted-foreground/60" />
                <p>画布功能将在下一阶段接入：画布尺寸、贴纸拖放与导出贴纸画。</p>
                <p className="text-xs">现在可以先生成并上传贴纸，贴纸库会立即出现在「人人奥斯卡」。</p>
              </div>
            </CardContent>
          </CollapsibleContent>
        </Collapsible>
      </Card>
    </div>
  )
}
