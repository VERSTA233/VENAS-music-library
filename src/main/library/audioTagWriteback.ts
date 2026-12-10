import type Database from 'better-sqlite3'
import { Worker } from 'node:worker_threads'
import { randomUUID, createHash } from 'node:crypto'
import { lstat } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import type { AudioTagWriteProgress } from '../../shared/types'
import type { LibraryPaths } from './paths'
import { getSongDetail } from '../db/queries/songs'
import { buildFlacTagValues } from './audioTagValues'
import type { AudioTagWork } from './audioTagWorker'
import { hashAudioFile, isSameAudioFile } from './audioFileHash'
import { audioFileOperations } from './audioFileOperations'

// 修改映射、清空规则或写入实现时必须递增；旧成功记录会自然失效。
export const AUDIO_TAG_WRITER_VERSION = '1-tdrc-grp1'
const formats = new Set(['.flac', '.mp3', '.wav', '.ogg', '.m4a'])

function audioMetadataHash(values: Record<string, string>): string {
  return createHash('sha256').update(JSON.stringify(Object.entries(values).sort(([a], [b]) => a.localeCompare(b)))).digest('hex')
}

export interface AudioFileFingerprint {
  size: number
  mtimeMs: number
  ctimeMs: number
}

interface SavedState {
  status: string
  metadata_hash: string | null
  file_hash: string | null
  writer_version: string | null
  file_size: number | null
  file_mtime_ms: number | null
  file_ctime_ms: number | null
}

/*
 * 先比元数据和版本；指纹命中时无需读取文件内容。
 * 指纹缺失或变化时，回退到完整文件 SHA-256。
 */
export function canSkipAudioTags(
  saved: SavedState | undefined,
  metadataHash: string,
  fileHash: string | null,
  fingerprint?: AudioFileFingerprint
): boolean {
  if (saved?.status !== 'succeeded' || saved.metadata_hash !== metadataHash || saved.writer_version !== AUDIO_TAG_WRITER_VERSION) return false
  if (fingerprint && saved.file_size === fingerprint.size && saved.file_mtime_ms === fingerprint.mtimeMs && saved.file_ctime_ms === fingerprint.ctimeMs) return true
  return fileHash != null && saved.file_hash === fileHash
}

export class AudioTagWriter {
  private revision = 0
  private current: AudioTagWriteProgress | null = null
  private cancellationRequested = false
  completion: Promise<void> = Promise.resolve()

  constructor(
    private readonly paths: LibraryPaths,
    private readonly database: () => Database.Database,
    private readonly workerFile: string,
    private readonly binary: string,
    private readonly publish: (progress: AudioTagWriteProgress) => void,
    private readonly runLibraryOperation: (operation: () => Promise<void>) => Promise<void> = operation => operation()
  ) {}

  get progress(): AudioTagWriteProgress | null { return this.current ? structuredClone(this.current) : null }
  get running(): boolean { return this.current?.status === 'running' || this.current?.status === 'cancelling' }

  private update(patch: Partial<AudioTagWriteProgress>): void {
    this.current = { ...this.current!, ...patch, revision: ++this.revision }
    this.publish(this.progress!)
  }

  start(songIds?: number[]): AudioTagWriteProgress {
    if (this.running) return this.progress!
    const ids = songIds ? [...new Set(songIds)] : this.database().prepare<[], { id: number }>('SELECT id FROM songs ORDER BY id').all().map(row => row.id)
    this.cancellationRequested = false
    this.update({ taskId: randomUUID(), status: 'running', phase: 'checking', total: ids.length, completed: 0, written: 0, skipped: 0, failed: 0, currentSong: null, errors: [] })
    this.completion = this.runLibraryOperation(() => this.execute(ids)).catch(error => {
      this.update({ status: 'failed', currentSong: null, errors: [...this.current!.errors, { songId: null, title: '写入任务', fileName: '', message: error instanceof Error ? error.message : String(error) }] })
    })
    return this.progress!
  }

  cancel(): AudioTagWriteProgress | null {
    if (this.running) {
      this.cancellationRequested = true
      this.update({ status: 'cancelling' })
    }
    return this.progress
  }

  private async execute(ids: number[]): Promise<void> {
    /* 并行做读取/哈希核对；真正的标签写入在 writeSong 内仍由 audioFileOperations 串行化。 */
    let next = 0
    const workerCount = Math.min(4, ids.length)
    const workers = Array.from({ length: workerCount }, async () => {
      while (!this.cancellationRequested) {
        const index = next++
        if (index >= ids.length) return
        await this.writeSong(ids[index])
      }
    })
    await Promise.all(workers)
    this.update({ status: this.cancellationRequested ? 'cancelled' : 'completed', currentSong: null })
  }

  private async writeSong(songId: number): Promise<void> {
    if (this.cancellationRequested) return
    const db = this.database()
    // 单首的详情在同一 SQLite 快照内读取。完成时记录的仍是这一份数据，编辑不会被误记成功。
    const song = db.transaction(() => getSongDetail(db, songId))()
    if (!song) { this.update({ completed: this.current!.completed + 1, skipped: this.current!.skipped + 1 }); return }
    const currentSong = { songId, title: song.title, fileName: song.file_name }
    this.update({ currentSong, phase: 'checking' })
    const values = buildFlacTagValues(song), metadataHash = audioMetadataHash(values)
    const readSaved = (): SavedState | undefined => db.prepare<[number], SavedState>(
      'SELECT status, metadata_hash, file_hash, writer_version, file_size, file_mtime_ms, file_ctime_ms FROM audio_tag_write_state WHERE song_id = ?'
    ).get(songId)
    const save = (status: string, hash: string | null, error: string | null, fingerprint?: AudioFileFingerprint): void => {
      db.prepare(`INSERT INTO audio_tag_write_state (song_id, status, metadata_hash, file_hash, writer_version, error_info, file_size, file_mtime_ms, file_ctime_ms)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(song_id) DO UPDATE SET status=excluded.status,
        metadata_hash=excluded.metadata_hash, file_hash=excluded.file_hash, writer_version=excluded.writer_version, error_info=excluded.error_info,
        file_size=excluded.file_size, file_mtime_ms=excluded.file_mtime_ms, file_ctime_ms=excluded.file_ctime_ms`)
        .run(songId, status, metadataHash, hash, AUDIO_TAG_WRITER_VERSION, error,
          fingerprint?.size ?? null, fingerprint?.mtimeMs ?? null, fingerprint?.ctimeMs ?? null)
    }
    let fileHash: string | null = null
    let result: 'written' | 'skipped' = 'written'
    try {
      if (basename(song.file_name) !== song.file_name || /[/\\]/.test(song.file_name)) throw new Error('音频文件名不合法')
      if (!formats.has(extname(song.file_name).toLowerCase())) throw new Error('不支持的标签格式；目前支持 FLAC、MP3、WAV、Ogg Vorbis、M4A')
      const source = join(this.paths.music, song.file_name)
      const before = await lstat(source)
      // 文件名已限制为单个 basename，不能对 realpath 的 Unicode 形式做字符串等值判断：
      // macOS 上同一个日文文件名可能以 NFC / NFD 两种等价形式返回。
      if (!before.isFile() || before.isSymbolicLink()) throw new Error('拒绝修改链接或非普通音频文件')
      const fingerprint = { size: before.size, mtimeMs: before.mtimeMs, ctimeMs: before.ctimeMs }

      /* 轻量路径：元数据和文件指纹都匹配时完全跳过读取。 */
      let skippedByFingerprint = false
      if (canSkipAudioTags(readSaved(), metadataHash, null, fingerprint)) {
        skippedByFingerprint = await audioFileOperations.run(async () => {
          const latest = await lstat(source)
          if (!isSameAudioFile(before, latest)) return false
          return canSkipAudioTags(readSaved(), metadataHash, null, fingerprint)
        })
      }

      if (skippedByFingerprint) {
        result = 'skipped'
      } else {
        fileHash = await hashAudioFile(source)
        const after = await lstat(source)
        if (!isSameAudioFile(before, after)) throw new Error('检查期间音频文件发生变化，请重试')
        await audioFileOperations.run(async () => {
          let effectiveHash = fileHash!
          let latest = await lstat(source)
          if (!isSameAudioFile(after, latest)) {
            /* 并行核对期间文件被替换：重新计算一次，随后仍由写入删除/替换锁保护。 */
            effectiveHash = await hashAudioFile(source)
            fileHash = effectiveHash
            latest = await lstat(source)
          }
          const latestFingerprint = { size: latest.size, mtimeMs: latest.mtimeMs, ctimeMs: latest.ctimeMs }
          const saved = readSaved()
          if (canSkipAudioTags(saved, metadataHash, effectiveHash, latestFingerprint)) {
            result = 'skipped'
            /* 旧记录没有指纹：完整哈希确认未变后顺手补上，后续任务即可走轻量路径。 */
            if (saved && (saved.file_size !== latest.size || saved.file_mtime_ms !== latest.mtimeMs || saved.file_ctime_ms !== latest.ctimeMs)) {
              save('succeeded', saved.file_hash ?? effectiveHash, null, latestFingerprint)
            }
            return
          }
          save('writing', effectiveHash, null, latestFingerprint)
          const outputHash = await this.runWorker({ songId, source, sourceHash: effectiveHash, values, binary: this.binary })
          // 如在此处退出或 SQLite 提交失败，状态仍为 writing/failed，下次必然重试。
          const outputStat = await lstat(source)
          save('succeeded', outputHash, null, { size: outputStat.size, mtimeMs: outputStat.mtimeMs, ctimeMs: outputStat.ctimeMs })
        })
      }
    } catch (error) {
      const message = (error as NodeJS.ErrnoException).code === 'ENOENT' ? '音频文件或标签写入工具不存在' : error instanceof Error ? error.message : String(error)
      save('failed', fileHash, message)
      this.update({ completed: this.current!.completed + 1, failed: this.current!.failed + 1, errors: [...this.current!.errors, { ...currentSong, message }] })
      return
    }
    this.update({ completed: this.current!.completed + 1, [result]: this.current![result] + 1 })
  }

  private runWorker(work: AudioTagWork): Promise<string> {
    return new Promise((resolve, reject) => {
      const worker = new Worker(this.workerFile, { workerData: work })
      let fileHash: string | undefined, failure: Error | undefined
      worker.on('message', message => {
        if (message.phase) this.update({ phase: message.phase })
        if (message.fileHash) fileHash = message.fileHash
        if (message.error) failure = new Error(message.error)
      })
      worker.once('error', reject)
      worker.once('exit', code => {
        if (code === 0 && fileHash && !failure) resolve(fileHash)
        else reject(failure ?? new Error(`标签工作线程异常退出 (${code})`))
      })
    })
  }
}
