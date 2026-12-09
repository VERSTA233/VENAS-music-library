import { execFile } from 'node:child_process'
import { statSync } from 'node:fs'
import { delimiter, isAbsolute, join, win32 } from 'node:path'
import { promisify } from 'node:util'
import type { LibraryPaths } from './library/paths'

const execFileAsync = promisify(execFile)

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile()
  } catch {
    return false
  }
}

/* 优先使用 .system/tools 下的 sqlite3.exe，其次扫描 PATH；路径只作为数据传给 PowerShell。 */
export function findWindowsSqlite(paths: LibraryPaths, env: NodeJS.ProcessEnv = process.env): string {
  const local = join(paths.tools, 'sqlite3.exe')
  if (isFile(local)) return local
  const pathValue = env.PATH || env.Path || ''
  const found = pathValue.split(delimiter)
    .map((directory) => directory.trim().replace(/^"(.*)"$/, '$1'))
    .filter(isAbsolute)
    .map((directory) => join(directory, 'sqlite3.exe'))
    .find(isFile)
  if (!found) throw new Error('找不到 sqlite3.exe：请放入 .system/tools，或将其目录加入 PATH')
  return found
}

export function windowsDatabaseTerminal(binary: string, database: string, env: NodeJS.ProcessEnv = process.env) {
  const systemRoot = env.SystemRoot || env.SYSTEMROOT || 'C:\\Windows'
  const session = Buffer.from('& $env:VENAS_SQLITE_EXE $env:VENAS_DATABASE_FILE', 'utf16le').toString('base64')
  // 由系统启动独立的交互终端，不把 Electron 的管道或空输入继承给 sqlite3。
  const launch = `Start-Process -FilePath (Join-Path $PSHOME 'powershell.exe') -ArgumentList @('-NoLogo', '-NoProfile', '-NoExit', '-EncodedCommand', '${session}') -ErrorAction Stop`
  return {
    command: win32.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
    args: ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(launch, 'utf16le').toString('base64')],
    options: {
      windowsHide: true,
      timeout: 10000,
      env: { ...env, VENAS_SQLITE_EXE: binary, VENAS_DATABASE_FILE: database }
    }
  }
}

export async function openDatabaseTerminal(paths: LibraryPaths): Promise<void> {
  if (process.platform === 'win32') {
    const launch = windowsDatabaseTerminal(findWindowsSqlite(paths), paths.dbFile)
    await execFileAsync(launch.command, launch.args, launch.options)
    return
  }
  if (process.platform !== 'darwin') throw new Error('数据库终端入口仅支持 Windows 和 macOS')
  const quotedPath = `'${paths.dbFile.replace(/'/g, "'\\''")}'`
  const command = `sqlite3 ${quotedPath}`.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
  await execFileAsync('osascript', ['-e', 'tell application "Terminal" to activate', '-e', `tell application "Terminal" to do script "${command}"`])
}
