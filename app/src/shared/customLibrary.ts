import { z } from 'zod'

export const CUSTOM_LIBRARY_KINDS = ['award', 'topCategory'] as const
export type CustomLibraryKind = (typeof CUSTOM_LIBRARY_KINDS)[number]

export const CUSTOM_LIBRARY_LIMITS = {
  maxNameLength: 100,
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

export const customLibraryUsageSchema = z.object({
  awards: z.array(customNameSchema).max(CUSTOM_LIBRARY_LIMITS.maxUsageAwards).optional(),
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
  useCount: number
  likeCount: number
  likedByMe: boolean
  createdAt: string
}
