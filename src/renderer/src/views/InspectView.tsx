import { useEffect, useState } from 'react'
import { Database, Image, Music2, Terminal } from 'lucide-react'
import { useLibraryStore } from '../stores/libraryStore'
import SettingRow from '../components/SettingRow'
import SettingsPage from '../components/SettingsPage'
import AudioIntegritySettings from '../components/AudioIntegritySettings'

interface CheckSection {
  title: string
  entries: string[]
  cleanup?: { kind: 'album' | 'artist'; ids: number[] }
}

interface LibraryCheckResult {
  title: string
  note?: string
  sections: CheckSection[]
}

type CheckKind = 'audio' | 'database' | 'cover'

export default function InspectView(): React.JSX.Element {
  const [roots, setRoots] = useState<{ systemRoot: string; databaseFile: string } | null>(null)
  const [openingDatabase, setOpeningDatabase] = useState(false)
  const [checking, setChecking] = useState<CheckKind | null>(null)
  const [checkKind, setCheckKind] = useState<CheckKind | null>(null)
  const [checkResult, setCheckResult] = useState<LibraryCheckResult | null>(null)
  const [cleaning, setCleaning] = useState(false)
  const [cleanupMessage, setCleanupMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => { window.api.library.getRoots().then(setRoots).catch(reason => setError(String(reason))) }, [])

  async function openDatabaseTerminal(): Promise<void> {
    setOpeningDatabase(true)
    setError(null)
    try {
      await window.api.library.openDatabaseTerminal()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setOpeningDatabase(false)
    }
  }

  async function runCheck(kind: CheckKind): Promise<void> {
    setChecking(kind)
    setCheckKind(kind)
    setError(null)
    setCleanupMessage(null)
    try {
      if (kind === 'audio') {
        const files = await window.api.library.checkMissingAudio()
        setCheckResult({
          title: '音频文件关联检查',
          sections: [{
            title: '缺失的音频文件',
            entries: files.map((file) => `${file.title}  (${file.fileName})`)
          }]
        })
      } else if (kind === 'database') {
        const [albums, artists, duplicates] = await Promise.all([
          window.api.library.checkAlbumsWithoutSongs(),
          window.api.library.checkArtistsWithoutSongs(),
          window.api.library.checkDuplicateArtistNames()
        ])
        setCheckResult({
          title: '数据库关联检查',
          sections: [
            {
              title: '无歌曲专辑',
              entries: albums.map((album) => `${album.title}  (专辑 #${album.albumId})`),
              cleanup: { kind: 'album', ids: albums.map((album) => album.albumId) }
            },
            {
              title: '无歌曲艺术家 / 厂牌',
              entries: artists.map((artist) => `${artist.type === 'Label' ? '厂牌' : '艺术家'}：${artist.name}  (#${artist.artistId}${artist.type ? ` · ${artist.type}` : ''})`),
              cleanup: { kind: 'artist', ids: artists.map((artist) => artist.artistId) }
            },
            {
              title: '重名艺术家 / 厂牌',
              entries: duplicates.map((group) => `“${group.name}”：${group.records.map((record) => `${record.type === 'Label' ? '厂牌' : '艺术家'} #${record.artistId}${record.type ? ` (${record.type})` : ''}`).join(' / ')}`)
            }
          ]
        })
      } else {
        const [covers, pictures] = await Promise.all([
          window.api.library.checkMissingCovers(),
          window.api.library.checkOrphanPictures()
        ])
        setCheckResult({
          title: '封面检查',
          note: '已自动重建可从音频内嵌封面恢复的缓存。',
          sections: [
            {
              title: '仍缺失的封面缩略图',
              entries: covers.map((cover) => `${cover.title}  (${cover.coverKind === 'album' ? `专辑封面 #${cover.coverId}` : `歌曲封面 #${cover.coverId}`})`)
            },
            {
              title: '未关联图片',
              entries: [
                ...pictures.artist.map((file) => `艺术家：${file}`),
                ...pictures.song.map((file) => `歌曲：${file}`),
                ...pictures.album.map((file) => `专辑：${file}`)
              ]
            }
          ]
        })
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setChecking(null)
    }
  }

  async function cleanSection(section: CheckSection): Promise<void> {
    if (!section.cleanup || checking || cleaning) return
    const { kind, ids } = section.cleanup
    setCleaning(true)
    setError(null)
    try {
      const result = kind === 'album'
        ? await window.api.library.cleanAlbumsWithoutSongs(ids)
        : await window.api.library.cleanArtistsWithoutSongs(ids)
      useLibraryStore.getState().invalidateSongs()
      await runCheck(checkKind ?? 'database')
      setCleanupMessage(`已清理 ${result.deletedIds.length} 项${result.skippedIds.length ? `，跳过 ${result.skippedIds.length} 项（已关联歌曲或已不存在）` : ''}。${result.warnings.join('；')}`)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setCleaning(false)
    }
  }

  return <SettingsPage title="Inspect">
    <section>
      <h2 className="mb-3 text-sm font-semibold text-neutral-200">音乐库检查</h2>
      <div className="overflow-hidden rounded-xl border border-white/[0.08] bg-white/[0.035]">
        <SettingRow icon={<Music2 size={19} />} title="音频文件关联检查" description="检查数据库中的歌曲音频是否仍在 Music 文件夹" action={checking === 'audio' ? '检查中...' : '检查'} onClick={() => runCheck('audio')} disabled={checking != null || cleaning} />
        <div className="mx-5 border-t border-white/[0.08]" />
        <SettingRow icon={<Database size={19} />} title="数据库关联检查" description="检查无歌曲专辑、无歌曲艺术家/厂牌和重名记录" action={checking === 'database' ? '检查中...' : '检查'} onClick={() => runCheck('database')} disabled={checking != null || cleaning} />
        <div className="mx-5 border-t border-white/[0.08]" />
        <SettingRow icon={<Image size={19} />} title="封面检查" description="自动重建缺失封面缓存，并检查未关联图片" action={checking === 'cover' ? '检查中...' : '检查'} onClick={() => runCheck('cover')} disabled={checking != null || cleaning} />
      </div>
      {checkResult && <CheckResult key={checkResult.title} result={checkResult} busy={cleaning || checking != null} onClean={cleanSection} onClose={() => { setCheckResult(null); setCleanupMessage(null) }} />}
      {cleanupMessage && <p role="status" className="mt-3 text-xs text-neutral-400">{cleanupMessage}</p>}
    </section>
    <AudioIntegritySettings />
    <section>
      <h2 className="mb-3 text-sm font-semibold text-neutral-200">数据库</h2>
      <div className="overflow-hidden rounded-xl border border-white/[0.08] bg-white/[0.035]">
        <SettingRow
          icon={<Database size={19} />}
          title="音乐数据库"
          description={roots ? roots.databaseFile : '加载中...'}
          action={openingDatabase ? '正在打开...' : '打开终端'}
          actionIcon={<Terminal size={16} />}
          onClick={openDatabaseTerminal}
          disabled={openingDatabase || !roots}
        />
      </div>
    </section>

    {error && <p role="alert" className="text-xs text-red-400">{error}</p>}
  </SettingsPage>
}

function CheckResult({ result, busy, onClean, onClose }: { result: LibraryCheckResult; busy: boolean; onClean: (section: CheckSection) => Promise<void>; onClose: () => void }): React.JSX.Element {
  const [confirming, setConfirming] = useState<string | null>(null)
  const total = result.sections.reduce((sum, section) => sum + section.entries.length, 0)
  const visibleSections = result.sections.filter((section) => section.entries.length > 0)
  return (
    <div className="mt-3 overflow-hidden rounded-xl border border-white/[0.08] bg-black/20">
      <div className="flex h-12 items-center justify-between gap-3 border-b border-white/[0.08] px-4">
        <span className="min-w-0 truncate text-sm font-medium text-neutral-200" title={result.title}>{result.title}</span>
        <div className="flex shrink-0 items-center gap-3">
          <span className="text-xs text-neutral-500">{total > 0 ? `${total} 项问题` : '检查完成'}</span>
          <button type="button" disabled={busy} onClick={onClose} className="inline-flex h-7 items-center justify-center text-xs text-neutral-500 transition hover:text-white disabled:opacity-40">关闭</button>
        </div>
      </div>
      {result.note && total > 0 && <p className="border-b border-white/[0.08] px-4 py-2 text-xs text-neutral-500">{result.note}</p>}
      {total === 0 ? (
        <p className="px-4 py-4 text-sm text-neutral-500">没有问题</p>
      ) : visibleSections.map((section) => (
        <div key={section.title} className="border-b border-white/[0.08] last:border-b-0">
          <div className="flex items-start justify-between gap-3 px-4 py-3">
            <div className="min-w-0 flex-1">
              <h3 className="text-xs font-medium text-neutral-200">{section.title}（{section.entries.length}）</h3>
              <ul className="mt-1 max-h-56 overflow-y-auto text-xs leading-6 text-neutral-400">
                {section.entries.map((entry, index) => <li key={`${entry}-${index}`} className="break-all">{entry}</li>)}
              </ul>
            </div>
            {section.cleanup && (
              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirming(section.title)}
                className="mt-0.5 inline-flex h-7 shrink-0 items-center justify-center rounded-lg bg-red-500/10 px-3 text-xs text-red-400 transition hover:bg-red-500/20 disabled:opacity-40"
              >
                清理
              </button>
            )}
          </div>
          {confirming === section.title && section.cleanup && (
            <div className="border-t border-white/[0.08] px-4 py-3">
              <p className="text-xs leading-5 text-red-300">
                删除列表中的 {section.entries.length} 项及对应缓存图片？
                {section.cleanup.kind === 'artist' ? '相关的专辑、别名和团队成员关联也会解除。' : '相关的专辑艺术家和厂牌关联也会解除。'}
                音频文件保留。
              </p>
              <div className="mt-2 flex justify-end gap-3">
                <button type="button" disabled={busy} onClick={() => setConfirming(null)} className="px-3 py-1.5 text-xs text-neutral-400 disabled:opacity-40">取消</button>
                <button type="button" disabled={busy} onClick={() => void onClean(section).finally(() => setConfirming(null))} className="rounded-lg bg-red-500/20 px-3 py-1.5 text-xs text-red-300 transition hover:bg-red-500/30 disabled:opacity-40">确认清理</button>
              </div>
            </div>
          )}
        </div>
      ))}
    </div>
  )
}
