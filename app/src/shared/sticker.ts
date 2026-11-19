import { z } from 'zod'

/** 贴纸 / 贴纸画协议常量：前端导出限制与后端校验共用同一份。 */
export const STICKER_LIMITS = {
  maxFileBytes: 8 * 1024 * 1024,
  maxWallBytes: 12 * 1024 * 1024,
  maxStickerEdge: 2048,
  minStickerEdge: 64,
  maxWallEdge: 4096,
  maxTags: 8,
  maxTagLength: 40,
  maxMovieTitleLength: 300,
  pageSize: 24,
} as const

export const PICTURE_ID_PATTERN = /^[0-9a-f]{32}$/

export const pictureIdSchema = z
  .string()
  .regex(PICTURE_ID_PATTERN, '图片标识格式错误')

/** tag 归一化：全角转半角、折叠空白、去首尾空格。入库与检索都必须先归一化。 */
export function normalizeTagName(raw: string): string {
  return raw.normalize('NFKC').replace(/\s+/g, ' ').trim()
}

export const tagNameSchema = z
  .string()
  .transform((value) => normalizeTagName(value))
  .pipe(
    z
      .string()
      .min(1, 'tag 不能为空')
      .max(STICKER_LIMITS.maxTagLength, `tag 最多 ${STICKER_LIMITS.maxTagLength} 字`),
  )

export const tagListSchema = z
  .array(tagNameSchema)
  .max(STICKER_LIMITS.maxTags, `每个贴纸最多关联 ${STICKER_LIMITS.maxTags} 个 tag`)
  .transform((list) => [...new Set(list)])

const blankToNull = (value: unknown): unknown =>
  typeof value === 'string' && value.trim() === '' ? null : value

export const movieIdSchema = z.preprocess(
  blankToNull,
  z.string().trim().regex(/^\d{1,16}$/, '豆瓣电影标识应为数字').nullable().optional(),
)

export const movieTitleSchema = z.preprocess(
  blankToNull,
  z
    .string()
    .trim()
    .min(1)
    .max(STICKER_LIMITS.maxMovieTitleLength, `电影名最多 ${STICKER_LIMITS.maxMovieTitleLength} 字`)
    .nullable()
    .optional(),
)

export const stickerMetaSchema = z.object({
  pictureId: pictureIdSchema,
  movieId: movieIdSchema,
  movieTitle: movieTitleSchema,
  tags: tagListSchema.optional(),
})

export const stickerPatchSchema = z.object({
  movieId: movieIdSchema,
  movieTitle: movieTitleSchema,
  addTags: z
    .array(tagNameSchema)
    .max(STICKER_LIMITS.maxTags, `一次最多新增 ${STICKER_LIMITS.maxTags} 个 tag`)
    .optional(),
})

export const wallMetaSchema = z.object({
  pictureId: pictureIdSchema,
  stickerCount: z.coerce.number().int().min(0).max(500).optional(),
})

export const stickerQuerySchema = z.object({
  tag: z.string().trim().max(40).optional(),
  movieId: z.string().trim().max(32).optional(),
  movieTitle: z.string().trim().max(300).optional(),
  owner: z.string().trim().min(1).max(100).optional(),
  mine: z.enum(['1']).optional(),
  sort: z.enum(['likes', 'uses', 'new']).default('new'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(48).default(STICKER_LIMITS.pageSize),
})

export const stickerUsageSchema = z.object({
  pictureIds: z.array(pictureIdSchema).min(1).max(99),
})

export const wallQuerySchema = z.object({
  owner: z.string().trim().min(1).max(100).optional(),
  mine: z.enum(['1']).optional(),
  sort: z.enum(['likes', 'new']).default('likes'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(48).default(STICKER_LIMITS.pageSize),
})

export interface StickerSummary {
  pictureId: string
  imageUrl: string
  thumbnailUrl: string
  width: number
  height: number
  likeCount: number
  likedByMe: boolean
  createdAt: string
  movieId: string | null
  movieTitle: string | null
  tags: string[]
  ownerName: string
}

export interface StickerWallSummary {
  pictureId: string
  imageUrl: string
  thumbnailUrl: string
  width: number
  height: number
  stickerCount: number
  likeCount: number
  likedByMe: boolean
  createdAt: string
  ownerName: string
}

export interface StickerListResponse {
  items: StickerSummary[]
  total: number
  page: number
  pageSize: number
  requiresAuth: boolean
}

export interface StickerWallListResponse {
  items: StickerWallSummary[]
  total: number
  page: number
  pageSize: number
  requiresAuth: boolean
}
