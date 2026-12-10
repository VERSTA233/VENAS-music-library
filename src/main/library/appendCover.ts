import { execFile } from 'node:child_process'
import { chmod, copyFile, lstat, mkdtemp, open, rename, rm, utimes, writeFile } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import { promisify } from 'node:util'
import sharp from 'sharp'
import type { AppendEntry } from '../../shared/types'
import { parseAudioMetadata as parseFile } from './audioMetadata'
import { inspectNativeAudio, type NativeTagFormat } from './audioTagIntegrity'
import { writeFlacCoverCopy } from './flacTags'
import type { LibraryPaths } from './paths'
import { inspectAppendFile } from './scanner'

const execFileAsync = promisify(execFile)
const COVER_FORMATS = new Set(['mp3', 'flac', 'wav', 'm4a'])

/* 把用户选择的图片统一成有尺寸上限的 JPEG，避免超大原图写入标签。 */
async function renderCover(imagePath: string): Promise<{ data: Buffer; width: number; height: number }> {
  const result = await sharp(imagePath)
    .rotate()
    .resize({ width: 1000, height: 1000, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 88 })
    .toBuffer({ resolveWithObject: true })
  return { data: result.data, width: result.info.width, height: result.info.height }
}

/*
 * 只处理 Append 根层、当前确实没有内嵌封面的音频文件。
 * 先写临时副本并校验，再原子替换；任何失败都保留原文件。
 */
export async function embedAppendCover(
  paths: LibraryPaths,
  fileName: string,
  imagePath: string,
  writerBinary: string
): Promise<AppendEntry> {
  if (!fileName || basename(fileName) !== fileName || /[/\\]/.test(fileName)) throw new Error('Append 文件名不合法')
  const source = join(paths.append, fileName)
  const sourceStat = await lstat(source).catch(() => null)
  if (!sourceStat || !sourceStat.isFile() || sourceStat.isSymbolicLink()) throw new Error('Append 音频文件不存在')
  if (sourceStat.nlink !== 1) throw new Error('拒绝修改硬链接音频文件')

  const format = extname(fileName).slice(1).toLowerCase()
  if (!COVER_FORMATS.has(format)) throw new Error('目前仅支持 MP3、FLAC、WAV、M4A 写入内嵌封面')
  const current = await parseFile(source, { duration: false })
  if (current.common.picture?.length) throw new Error('当前音频已有内嵌封面')

  const picture = await renderCover(imagePath)
  const directory = await mkdtemp(join(paths.append, '.venas-cover-'))
  const tempAudio = join(directory, fileName)
  const tempImage = join(directory, 'cover.jpg')
  try {
    await writeFile(tempImage, picture.data, { mode: 0o600 })
    if (format === 'flac') {
      await writeFlacCoverCopy(source, tempAudio, {
        data: picture.data,
        mime: 'image/jpeg',
        width: picture.width,
        height: picture.height,
        description: 'Cover'
      })
    } else {
      const nativeFormat = format as NativeTagFormat
      const before = await inspectNativeAudio(source, nativeFormat, false, false)
      await copyFile(source, tempAudio)
      await execFileAsync(writerBinary, [format, tempAudio, '--cover', tempImage], {
        timeout: 120000,
        maxBuffer: 1024 * 1024,
        windowsHide: true
      })
      const after = await inspectNativeAudio(tempAudio, nativeFormat, false, false)
      if (before.audioHash !== after.audioHash) throw new Error('音频数据变化，已放弃写入')
      if (before.picturesHash === after.picturesHash) throw new Error('封面未写入，已放弃替换')
    }

    const updated = await parseFile(tempAudio, { duration: false })
    if (!updated.common.picture?.length) throw new Error('写入后未找到内嵌封面，已放弃替换')

    await chmod(tempAudio, sourceStat.mode & 0o777)
    await utimes(tempAudio, sourceStat.atime, sourceStat.mtime)
    const file = await open(tempAudio, 'r+')
    try { await file.sync() } finally { await file.close() }

    const latest = await lstat(source)
    if (!latest.isFile() || latest.isSymbolicLink() || latest.nlink !== 1
      || latest.size !== sourceStat.size || latest.mtimeMs !== sourceStat.mtimeMs) {
      throw new Error('音频文件在写入期间发生变化，请重试')
    }
    await rename(tempAudio, source)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }

  return inspectAppendFile(paths, fileName)
}
