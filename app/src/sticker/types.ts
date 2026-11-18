/** A click on the source image, in original-image pixel coordinates. */
export type StickerPoint = {
  x: number
  y: number
  /** 1 = keep this area, 0 = exclude it. */
  label: 0 | 1
}
