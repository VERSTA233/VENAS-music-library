import { useEffect, useState } from 'react'
import { CirclePlus, FileOutput, ImageOff, ImagePlus, Inbox, Loader2, RefreshCw, Trash2, TriangleAlert, X } from 'lucide-react'
import type { AppendEntry, NeteaseImportResult } from '../../../shared/types'
import IngestModal from '../components/IngestModal'
import Cover from '../components/Cover'
import { usePlayerStore, type PlayerTrack } from '../stores/playerStore'
import { useListPlayback } from '../hooks/useListPlayback'
import RandomPlayButton from '../components/RandomPlayButton'
import LibraryContent from '../components/LibraryContent'
import { useNavStore } from '../stores/navStore'
import { formatTime } from '../playbackHelpers'

/* Append 缓冲区看板：实时读取 Append/ 目录（不走数据库），手动刷新，点击"添加到音乐库"进入入库表单 */
export default function AppendView({ active = true }: { active?: boolean }): React.JSX.Element {
  const [entries, setEntries] = useState<AppendEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [ingestingEntry, setIngestingEntry] = useState<AppendEntry | null>(null)
  const [importingNetease, setImportingNetease] = useState(false)
  const [neteaseResult, setNeteaseResult] = useState<NeteaseImportResult | null>(null)
  const [neteaseError, setNeteaseError] = useState<string | null>(null)
  const [scanError, setScanError] = useState<string | null>(null)
  const [embeddingCover, setEmbeddingCover] = useState<string | null>(null)
  const coverEmbedExtensions = new Set(['mp3', 'flac', 'wav', 'm4a'])
  const { currentKey, hasTrack, playQueue, playRandomQueue } = useListPlayback()
  const { restoreSignal, clearRestoreSignal } = useNavStore()

  /* 访问艺术家或专辑期间保持组件与入库表单挂载；恢复到 Append 后再消费返回信号。 */
  useEffect(() => {
    if (active && restoreSignal?.view === 'append') clearRestoreSignal()
  }, [active, restoreSignal, clearRestoreSignal])

  /* Append 试听队列与曲目对应关系用 fileName 作为 key，与 Music 队列（key 前缀 music-）区分开，避免误判为同一首在播放 */
  function toTrack(entry: AppendEntry): PlayerTrack {
    return {
      key: `append-${entry.fileName}`,
      title: entry.title,
      artistNames: entry.artist ?? '未知艺术家',
      mediaUrl: window.api.append.mediaUrl(entry.fileName),
      songId: null,
      appendEntry: entry
    }
  }


  async function refresh(): Promise<void> {
    setLoading(true)
    setScanError(null)
    try {
      setEntries(await window.api.append.scan())
    } catch (reason) {
      setScanError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    refresh()
  }, [])

  async function addCover(entry: AppendEntry): Promise<void> {
    if (embeddingCover) return
    setEmbeddingCover(entry.fileName)
    setScanError(null)
    try {
      const updated = await window.api.append.embedCover(entry.fileName)
      if (updated) {
        setEntries((current) => current.map((item) => item.fileName === updated.fileName ? updated : item))
        usePlayerStore.getState().updateAppendEntry(updated.fileName, updated)
      }
    } catch (reason) {
      setScanError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setEmbeddingCover(null)
    }
  }

  async function importNeteaseMusic(): Promise<void> {
    setImportingNetease(true)
    setNeteaseError(null)
    try {
      setNeteaseResult(await window.api.append.importNeteaseMusic())
    } catch (reason) {
      setNeteaseError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setImportingNetease(false)
    }
  }

  return (
    <div className="flex flex-col h-full">
      <div className="library-toolbar sticky top-0 z-10 justify-between border-b border-white/[0.08]">
        <div><h1 className="text-xl font-semibold leading-tight">Append</h1></div>
        <div className="flex items-center gap-2">
          <RandomPlayButton onClick={() => playRandomQueue(entries.map(toTrack))} disabled={entries.length === 0 || loading || importingNetease} />
          <button
            type="button"
            onClick={importNeteaseMusic}
            disabled={importingNetease}
            className="library-icon-button disabled:opacity-30"
            title={importingNetease ? '正在解码并导入' : '解码网易云音乐'}
            aria-label={importingNetease ? '正在解码并导入' : '解码网易云音乐'}
          >
            <FileOutput size={17} className={importingNetease ? 'animate-pulse' : ''} />
          </button>
          <button
            type="button"
            onClick={refresh}
            disabled={loading || importingNetease}
            className="library-icon-button disabled:opacity-30"
            title={loading ? '扫描中' : '刷新'}
            aria-label={loading ? '扫描中' : '刷新'}
          >
            <RefreshCw size={17} className={loading ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      {neteaseError && <p className="px-4 pt-3 text-xs text-red-400">{neteaseError}</p>}
      {scanError && <p role="alert" className="px-4 pt-3 text-xs text-red-400">{scanError}</p>}

      <LibraryContent loading={loading && entries.length === 0} className="flex flex-col gap-0.5 px-3 py-2">
        {!loading && entries.length === 0 ? (
          <div className="flex flex-col items-center gap-3 px-4 py-20 text-center text-sm text-neutral-500"><Inbox size={28} strokeWidth={1.5} className="text-neutral-600" />Append 目录为空</div>
        ) : (
          entries.map((entry, index) => (
            <div
              key={entry.fileName}
              onMouseDown={(event) => {
                if (event.detail === 2) event.preventDefault()
              }}
              onDoubleClick={(event) => {
                event.preventDefault()
                playQueue(entries.map(toTrack), index)
              }}
              className="library-row library-song-row group"
              data-current={currentKey === `append-${entry.fileName}`}
            >
              <span className="w-7 shrink-0 text-center text-sm font-mono leading-none tabular-nums text-neutral-500">{index + 1}</span>
              <div className="relative h-10 w-10 shrink-0">
                <Cover
                  cacheKey={entry.fileName}
                  thumbnailKey={`append:${entry.fileName}:${entry.fileRevision ?? ''}`}
                  load={() => window.api.append.cover(entry.fileName)}
                  className="h-10 w-10 rounded-lg object-cover shadow-sm"
                />
                {!entry.hasPicture && coverEmbedExtensions.has(entry.fileName.split('.').pop()?.toLowerCase() ?? '') && (
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation()
                      void addCover(entry)
                    }}
                    onDoubleClick={(event) => event.stopPropagation()}
                    disabled={embeddingCover != null}
                    className="absolute inset-0 flex items-center justify-center rounded-lg text-neutral-400 transition hover:bg-black/40 hover:text-white focus-visible:bg-black/40 focus-visible:text-white disabled:opacity-60"
                    title="添加内嵌封面"
                    aria-label={`为 ${entry.title} 添加内嵌封面`}
                  >
                    {embeddingCover === entry.fileName ? <Loader2 size={16} className="animate-spin" /> : <ImagePlus size={16} />}
                  </button>
                )}
              </div>
              <div className="flex-1 min-w-0">
                <div className="truncate text-sm font-medium text-neutral-100">{entry.title}</div>
                <div className="truncate text-xs text-neutral-500">{entry.artist || '未知艺术家'}</div>
              </div>
              <span className="w-12 shrink-0 text-right text-sm font-mono leading-none tabular-nums text-neutral-500">{formatTime(entry.duration)}</span>
              <button
                onClick={(e) => {
                  e.stopPropagation()
                  setIngestingEntry(entry)
                }}
                className="library-icon-button opacity-0 group-hover:opacity-100"
                title="添加到音乐库"
                aria-label="添加到音乐库"
              >
                <CirclePlus size={19} />
              </button>
            </div>
          ))
        )}
      </LibraryContent>

      {ingestingEntry && (
        <IngestModal
          entry={ingestingEntry}
          onClose={() => setIngestingEntry(null)}
          onIngested={() => {
            setIngestingEntry(null)
            refresh()
          }}
        />
      )}
      {neteaseResult && (
        <div className={`modal-safe-area fixed inset-0 z-[80] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm${hasTrack ? ' pb-[92px]' : ''}`} role="dialog" aria-modal="true" aria-labelledby="netease-import-title">
          <div className={`flex w-[min(680px,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-white/[0.1] bg-panel/95 shadow-2xl shadow-black/50 backdrop-blur-2xl ${hasTrack ? 'max-h-[calc(100dvh-140px)]' : 'max-h-[calc(100dvh-4rem)]'}`}>
            <div className="flex shrink-0 items-center justify-between border-b border-white/[0.08] px-6 py-4">
              <div className="flex items-baseline gap-3">
                <h2 id="netease-import-title" className="text-base font-semibold text-white">新加入的音乐</h2>
                <span className="font-mono text-xs tabular-nums text-neutral-500">{neteaseResult.audioFiles.length} 首</span>
              </div>
              <button
                type="button"
                className="library-icon-button"
                onClick={() => {
                  setNeteaseResult(null)
                  refresh()
                }}
                title="关闭"
                aria-label="关闭"
              >
                <X size={18} />
              </button>
            </div>
            <div className="modal-scroll min-h-0 flex-1 overflow-y-auto px-4 py-3">
              {neteaseResult.audioFiles.length === 0 ? (
                <div className="flex flex-col items-center gap-3 px-4 py-16 text-center text-sm text-neutral-500"><Inbox size={28} strokeWidth={1.5} className="text-neutral-600" />没有可加入的音频文件</div>
              ) : (
                neteaseResult.audioFiles.map((fileName, index) => (
                  <div key={fileName} className="library-row flex min-h-16 items-center gap-3 rounded-xl px-3 py-2.5">
                    <span className="w-7 shrink-0 text-center text-sm font-mono leading-none tabular-nums text-neutral-500">{index + 1}</span>
                    <FileOutput size={18} className="shrink-0 text-neutral-400" />
                    <span className="min-w-0 flex-1 truncate text-sm font-medium text-neutral-100">{fileName}</span>
                    {neteaseResult.missingCoverFiles.includes(fileName) && (
                      <span className="flex shrink-0 items-center gap-1.5 text-xs text-amber-300/75"><ImageOff size={14} />无封面</span>
                    )}
                  </div>
                ))
              )}
              {neteaseResult.missingCoverFiles.length > 0 && (
                <div className="mt-4 flex items-center gap-2 px-3 text-xs text-amber-300/75"><ImageOff size={15} />{neteaseResult.missingCoverFiles.length} 首没有内嵌封面，可从网易云目录的 meta 文件夹补充。</div>
              )}
              {neteaseResult.failedFiles.length > 0 && (
                <>
                  <div className="mt-4 flex items-center gap-2 px-3 text-xs text-amber-300/75"><TriangleAlert size={15} />{neteaseResult.failedFiles.length} 个文件未能处理，源文件已保留。</div>
                  {neteaseResult.failedFiles.map((file) => (
                    <div key={file.fileName} className="mt-1 flex items-baseline gap-3 px-3 py-1.5 text-xs">
                      <span className="min-w-0 flex-1 truncate text-neutral-300">{file.fileName}</span>
                      <span className="shrink-0 text-amber-300/75">{file.message}</span>
                    </div>
                  ))}
                </>
              )}
              {neteaseResult.removedJunkFiles.length > 0 && (
                <div className="mt-4 flex items-center gap-2 px-3 text-xs text-neutral-500" title={neteaseResult.removedJunkFiles.join('\n')}>
                  <Trash2 size={15} />已自动清理 {neteaseResult.removedJunkFiles.length} 个 txt 说明文件。
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
