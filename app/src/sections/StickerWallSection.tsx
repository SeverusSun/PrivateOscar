import { Images } from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import StickerGenerateCard from '@/components/sticker/StickerGenerateCard'
import StickerWallCard from '@/components/sticker/StickerWallCard'
import type { StickerWorkbench } from '@/sticker/workbench'

export default function StickerWallSection({ workbench }: { workbench: StickerWorkbench }) {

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
        <CardHeader>
          <CardTitle>贴纸生成</CardTitle>
          <CardDescription>批量导入截图，点选主体后生成透明 PNG；关联豆瓣词条与演员/导演 tag 后上传到贴纸库。</CardDescription>
        </CardHeader>
        <CardContent>
          <StickerGenerateCard workbench={workbench} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>私人贴纸墙</CardTitle>
          <CardDescription>从贴纸库挑贴纸拖到画布上，缩放、旋转、加描边，最后导出贴纸画 JPEG。</CardDescription>
        </CardHeader>
        <CardContent>
          <StickerWallCard workbench={workbench} />
        </CardContent>
      </Card>
    </div>
  )
}
