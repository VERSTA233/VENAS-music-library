import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { closeDatabase, openDatabase } from '../src/main/db'
import { inspectSystemDirectory } from '../src/main/library/systemMigration'

function tempRoot(): string {
  return mkdtempSync(join(tmpdir(), 'venas-system-inspect-'))
}

function createSongDatabase(root: string, titles: string[]): void {
  const database = join(root, '.system', 'database')
  mkdirSync(database, { recursive: true })
  const db = new Database(join(database, 'music.db'))
  db.exec('CREATE TABLE songs (id INTEGER PRIMARY KEY, title TEXT NOT NULL)')
  const insert = db.prepare('INSERT INTO songs (title) VALUES (?)')
  for (const title of titles) insert.run(title)
  db.close()
}

test('reports a target without .system as absent', () => {
  const root = tempRoot()
  try {
    assert.deepEqual(inspectSystemDirectory(root), { exists: false, valid: false })
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('accepts an existing .system with a healthy songs database', () => {
  const root = tempRoot()
  try {
    createSongDatabase(root, ['first', 'second'])
    assert.deepEqual(inspectSystemDirectory(root), { exists: true, valid: true, songCount: 2 })
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('rejects an existing .system without a database file', () => {
  const root = tempRoot()
  try {
    mkdirSync(join(root, '.system', 'database'), { recursive: true })
    const result = inspectSystemDirectory(root)
    assert.equal(result.exists, true)
    assert.equal(result.valid, false)
    assert.match(result.error ?? '', /music\.db/)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('adds file fingerprint columns to a legacy tag write state table', () => {
  const root = tempRoot()
  try {
    const file = join(root, 'legacy.db')
    const database = new Database(file)
    database.exec(`CREATE TABLE audio_tag_write_state (
      song_id INTEGER PRIMARY KEY,
      status TEXT NOT NULL DEFAULT 'pending',
      metadata_hash TEXT,
      file_hash TEXT,
      writer_version TEXT,
      error_info TEXT
    )`)
    database.close()
    const opened = openDatabase(file)
    const columns = (opened.pragma('table_info(audio_tag_write_state)') as { name: string }[]).map((column) => column.name)
    assert.ok(columns.includes('file_size'))
    assert.ok(columns.includes('file_mtime_ms'))
    assert.ok(columns.includes('file_ctime_ms'))
    closeDatabase()
  } finally {
    closeDatabase()
    rmSync(root, { recursive: true, force: true })
  }
})

test('rejects an existing .system with a corrupt database', () => {
  const root = tempRoot()
  try {
    const database = join(root, '.system', 'database')
    mkdirSync(database, { recursive: true })
    writeFileSync(join(database, 'music.db'), 'not a sqlite database')
    const result = inspectSystemDirectory(root)
    assert.equal(result.exists, true)
    assert.equal(result.valid, false)
    assert.ok(result.error)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
