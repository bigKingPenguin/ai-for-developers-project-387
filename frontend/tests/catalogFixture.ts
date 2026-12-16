import { DatabaseSync } from 'node:sqlite'

export function seedCatalog(dbPath: string) {
  const db = new DatabaseSync(dbPath)
  try {
    db.exec('DELETE FROM meeting_types')
    const insert = db.prepare(`INSERT INTO meeting_types
      (id, title, description, duration_minutes, title_key, description_key, created_at)
      VALUES (?, 'Консультация', ?, ?, 'консультация', ?, ?)`)
    insert.run('z', 'Разбор резюме', 30, 'разбор резюме', 10)
    insert.run('a', 'Подготовка к собеседованию', 60, 'подготовка к собеседованию', 20)
  } finally {
    db.close()
  }
}
