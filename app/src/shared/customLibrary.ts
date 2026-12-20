import { z } from 'zod'

export const CUSTOM_LIBRARY_KINDS = ['award', 'topCategory'] as const
export type CustomLibraryKind = (typeof CUSTOM_LIBRARY_KINDS)[number]

export const CUSTOM_LIBRARY_LIMITS = {
  maxNameLength: 100,
  maxDescriptionLength: 500,
  maxUsageAwards: 200,
  defaultLimit: 20,
  maxLimit: 100,
} as const

/** 展示用归一化：全角转半角、折叠空白、去首尾空格。 */
export function normalizeCustomName(raw: string): string {
  return raw.normalize('NFKC').replace(/\s+/g, ' ').trim()
}

/** 去重与匹配用的键：归一化后忽略大小写。 */
export function customNameKey(raw: string): string {
  return normalizeCustomName(raw).toLowerCase()
}

export const customNameSchema = z
  .string()
  .transform((value) => normalizeCustomName(value))
  .pipe(z.string().min(1, '自定义名称不能为空').max(CUSTOM_LIBRARY_LIMITS.maxNameLength, `自定义名称最多 ${CUSTOM_LIBRARY_LIMITS.maxNameLength} 字`))

/** 奖项说明：去首尾空白后最多 500 字；可省略，空字符串表示本次未提供说明。 */
export const customDescriptionSchema = z
  .string()
  .transform((value) => value.trim())
  .pipe(z.string().max(CUSTOM_LIBRARY_LIMITS.maxDescriptionLength, `奖项说明最多 ${CUSTOM_LIBRARY_LIMITS.maxDescriptionLength} 字`))

/** 使用量上报项：兼容旧的纯名称字符串与带说明的对象。 */
export const customAwardUsageSchema = z.union([
  customNameSchema,
  z.object({ name: customNameSchema, description: customDescriptionSchema.optional() }),
])

export const customLibraryUsageSchema = z.object({
  awards: z.array(customAwardUsageSchema).max(CUSTOM_LIBRARY_LIMITS.maxUsageAwards).optional(),
  topCategory: customNameSchema.nullable().optional(),
})

export const customLibraryQuerySchema = z.object({
  kind: z.enum(CUSTOM_LIBRARY_KINDS).optional(),
  search: z.string().trim().max(CUSTOM_LIBRARY_LIMITS.maxNameLength).optional(),
  sort: z.enum(['uses', 'likes', 'new']).default('uses'),
  limit: z.coerce.number().int().min(1).max(CUSTOM_LIBRARY_LIMITS.maxLimit).default(CUSTOM_LIBRARY_LIMITS.defaultLimit),
})

export interface CustomLibraryItemSummary {
  id: string
  kind: CustomLibraryKind
  name: string
  description: string | null
  useCount: number
  likeCount: number
  likedByMe: boolean
  createdAt: string
}
