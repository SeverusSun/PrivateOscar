// 把画笔画过的像素并入分割蒙版：alpha 为 0/255 的行主序缓冲。
function stamp(alpha: Uint8ClampedArray, width: number, height: number, cx: number, cy: number, radius: number) {
  const r = Math.max(0.5, radius)
  const minX = Math.max(0, Math.floor(cx - r))
  const maxX = Math.min(width - 1, Math.ceil(cx + r))
  const minY = Math.max(0, Math.floor(cy - r))
  const maxY = Math.min(height - 1, Math.ceil(cy + r))
  const r2 = r * r
  for (let y = minY; y <= maxY; y += 1) {
    const dy = y - cy
    for (let x = minX; x <= maxX; x += 1) {
      const dx = x - cx
      if (dx * dx + dy * dy <= r2) alpha[y * width + x] = 255
    }
  }
}

export function paintMaskStroke(
  alpha: Uint8ClampedArray,
  width: number,
  height: number,
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  radius: number,
) {
  const distance = Math.hypot(toX - fromX, toY - fromY)
  const steps = Math.max(1, Math.ceil(distance / Math.max(1, radius / 2)))
  for (let step = 0; step <= steps; step += 1) {
    const t = step / steps
    stamp(alpha, width, height, fromX + (toX - fromX) * t, fromY + (toY - fromY) * t, radius)
  }
}
