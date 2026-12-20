import { unlink } from 'node:fs/promises'
import path from 'node:path'
import { config } from './config.js'

/** 删除上传目录中的文件；文件缺失或删除失败不视为错误（数据库记录才是唯一事实来源）。 */
export async function removeUploadedFiles(names: Array<string | null | undefined>): Promise<void> {
  const unique = [...new Set(names.filter((name): name is string => Boolean(name)))]
  await Promise.all(unique.map((name) => unlink(path.join(config.uploadDir, name)).catch(() => undefined)))
}
