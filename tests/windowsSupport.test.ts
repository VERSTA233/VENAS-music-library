import assert from 'node:assert/strict'
import { test } from 'node:test'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { findWindowsSqlite, windowsDatabaseTerminal } from '../src/main/databaseTerminal'
import { libraryPaths } from '../src/main/library/paths'
import { removeJunkTextFiles, resolveNeteaseDirectories } from '../src/main/library/neteaseImport'

test('Windows database terminal passes Unicode and shell characters as data, not code', () => {
  const binary = String.raw`D:\工具 & 音乐\sqlite3.exe`
  const database = String.raw`D:\Music\O'Brien $([bad]) %PATH% & ;\music.db`
  const launch = windowsDatabaseTerminal(binary, database, { SystemRoot: 'C:\\Windows', PATH: 'preserved' })
  assert.equal(launch.command, String.raw`C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe`)
  assert.deepEqual(launch.args.slice(0, 4), ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand'])
  const launcher = Buffer.from(launch.args[4], 'base64').toString('utf16le')
  const session = launcher.match(/'-EncodedCommand', '([A-Za-z0-9+/=]+)'/)![1]
  assert.match(launcher, /^Start-Process /)
  assert.ok(launcher.includes("'-NoExit'"))
  assert.equal(Buffer.from(session, 'base64').toString('utf16le'), '& $env:VENAS_SQLITE_EXE $env:VENAS_DATABASE_FILE')
  assert.equal(launch.options.env.VENAS_SQLITE_EXE, binary)
  assert.equal(launch.options.env.VENAS_DATABASE_FILE, database)
  assert.equal(launch.options.env.PATH, 'preserved')
  assert.equal(launch.options.windowsHide, true)
})

test('finds sqlite3.exe in .system/tools before PATH', () => {
  const root = mkdtempSync(join(tmpdir(), 'venas-sqlite-local-'))
  try {
    const tools = join(root, '.system', 'tools')
    mkdirSync(tools, { recursive: true })
    const local = join(tools, 'sqlite3.exe')
    writeFileSync(local, '')
    assert.equal(findWindowsSqlite(libraryPaths(root, root), { ...process.env, PATH: '', Path: '' }), local)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('falls back to sqlite3.exe on PATH', () => {
  const root = mkdtempSync(join(tmpdir(), 'venas-sqlite-path-'))
  try {
    const bin = join(root, 'bin')
    mkdirSync(bin)
    const onPath = join(bin, 'sqlite3.exe')
    writeFileSync(onPath, '')
    assert.equal(findWindowsSqlite(libraryPaths(root, root), { ...process.env, PATH: `${bin}${delimiter}C:\\ignored`, Path: '' }), onPath)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('reports a missing sqlite3.exe without guessing', () => {
  const root = mkdtempSync(join(tmpdir(), 'venas-sqlite-missing-'))
  try {
    assert.throws(() => findWindowsSqlite(libraryPaths(root, root), { PATH: '', Path: '' }), /sqlite3\.exe/)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('resolves CloudMusic root and VipSongsDownload in both directions', () => {
  const root = mkdtempSync(join(tmpdir(), 'venas-netease-dirs-'))
  try {
    const vip = join(root, 'VipSongsDownload')
    mkdirSync(vip)
    assert.deepEqual(resolveNeteaseDirectories(root), [root, vip])
    assert.deepEqual(resolveNeteaseDirectories(vip), [root, vip])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('removes only root-level txt junk from each Netease directory', () => {
  const root = mkdtempSync(join(tmpdir(), 'venas-netease-txt-'))
  try {
    const vip = join(root, 'VipSongsDownload')
    const meta = join(vip, 'meta')
    mkdirSync(meta, { recursive: true })
    writeFileSync(join(root, '说明.txt'), '')
    writeFileSync(join(root, 'keep.lrc'), '')
    writeFileSync(join(root, 'track.ncm'), '')
    writeFileSync(join(vip, '拷贝后其他播放器不可播放的解决方案.txt'), '')
    writeFileSync(join(meta, 'keep.txt'), '')
    const rootResult = removeJunkTextFiles(root)
    assert.deepEqual(rootResult.removed, ['说明.txt'])
    assert.deepEqual(rootResult.failed, [])
    assert.ok(!existsSync(join(root, '说明.txt')))
    assert.ok(existsSync(join(root, 'keep.lrc')))
    assert.ok(existsSync(join(root, 'track.ncm')))
    assert.ok(existsSync(join(vip, '拷贝后其他播放器不可播放的解决方案.txt')))
    const vipResult = removeJunkTextFiles(vip)
    assert.deepEqual(vipResult.removed, ['拷贝后其他播放器不可播放的解决方案.txt'])
    assert.ok(existsSync(join(meta, 'keep.txt')))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('NCM tool uses the correct executable on both platforms', () => {
  const platform = Object.getOwnPropertyDescriptor(process, 'platform')!
  try {
    for (const value of ['win32', 'darwin'] as const) {
      Object.defineProperty(process, 'platform', { value })
      assert.ok(libraryPaths('/music', '/system').ncmdump.endsWith(value === 'win32' ? 'ncmdump.exe' : 'ncmdump'))
    }
  } finally {
    Object.defineProperty(process, 'platform', platform)
  }
})
