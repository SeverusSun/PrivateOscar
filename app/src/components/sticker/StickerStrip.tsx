import { ChevronLeft, ChevronRight, CircleAlert, CircleCheck, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { Shot } from '@/sticker/workbench'

type Props = {
  shots: Shot[]
  currentId: string | null
  onSelect: (id: string) => void
}

function StatusIcon({ shot }: { shot: Shot }) {
  if (shot.status === 'encoding' || shot.status === 'queued') return <Loader2 className="size-3 animate-spin text-muted-foreground" />
  if (shot.status === 'error') return <CircleAlert className="size-3 text-destructive" />
  if (shot.uploaded) return <CircleCheck className="size-3 text-emerald-600" />
  return <CircleCheck className="size-3 text-muted-foreground" />
}

export function StickerThumbnails({ shots, currentId, onSelect }: Props) {
  if (shots.length === 0) return null
  return (
    <div className="flex gap-1.5 overflow-x-auto pb-0.5">
      {shots.map((shot) => (
        <button
          key={shot.id}
          type="button"
          onClick={() => onSelect(shot.id)}
          aria-current={shot.id === currentId}
          className={`group relative size-14 shrink-0 overflow-hidden rounded-md border-2 transition ${
            shot.id === currentId ? 'border-[#007722] ring-2 ring-[#007722]/30' : 'border-transparent hover:border-border'
          }`}
          title={shot.name}
        >
          <img src={shot.previewUrl} alt={shot.name} className="size-full object-cover" />
          <span className="absolute bottom-0.5 left-0.5 rounded bg-background/80 p-0.5">
            <StatusIcon shot={shot} />
          </span>
        </button>
      ))}
    </div>
  )
}

export function StickerNav({ shots, currentId, onSelect }: Props) {
  if (shots.length === 0) return null
  const index = shots.findIndex((shot) => shot.id === currentId)
  const safeIndex = index < 0 ? 0 : index
  const step = (delta: number) => {
    const next = shots[(safeIndex + delta + shots.length) % shots.length]
    if (next) onSelect(next.id)
  }
  return (
    <div className="grid grid-cols-2 gap-2">
      <Button type="button" variant="outline" size="sm" onClick={() => step(-1)}>
        <ChevronLeft className="size-4" />
        上一张
      </Button>
      <Button type="button" variant="outline" size="sm" onClick={() => step(1)}>
        下一张
        <ChevronRight className="size-4" />
      </Button>
    </div>
  )
}
