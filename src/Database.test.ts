import { describe, expect, it } from 'vitest'

import { Database, STORE_NAMES } from './Database'

describe('Database', () => {
  it('stores and reads back a value by key', async () => {
    await Database.put(STORE_NAMES.meta, '2026-01-01', 'lastSync')
    expect(await Database.get(STORE_NAMES.meta, 'lastSync')).toBe('2026-01-01')
  })

  it('returns undefined for a missing key', async () => {
    expect(await Database.get(STORE_NAMES.meta, 'nope')).toBeUndefined()
  })

  it('overwrites the value stored under the same key', async () => {
    await Database.put(STORE_NAMES.meta, 'a', 'k')
    await Database.put(STORE_NAMES.meta, 'b', 'k')
    expect(await Database.getAll(STORE_NAMES.meta)).toEqual(['b'])
  })

  it('round-trips a Map (how the tree list is stored)', async () => {
    const trees = new Map([[1, { id: 1, lat: 1, lng: 2, species: 3 }]])
    await Database.put(STORE_NAMES.trees, trees, 'all')
    const stored = await Database.get<typeof trees>(STORE_NAMES.trees, 'all')
    expect(stored).toBeInstanceOf(Map)
    expect(stored?.get(1)).toEqual(trees.get(1))
  })

  it('deletes single and multiple keys', async () => {
    await Database.put(STORE_NAMES.meta, 1, 'a')
    await Database.put(STORE_NAMES.meta, 2, 'b')
    await Database.put(STORE_NAMES.meta, 3, 'c')
    await Database.delete(STORE_NAMES.meta, 'a')
    expect(await Database.getAll(STORE_NAMES.meta)).toEqual([2, 3])
    await Database.deleteMany(STORE_NAMES.meta, ['b', 'c'], 1)
    expect(await Database.getAll(STORE_NAMES.meta)).toEqual([])
  })

  it('reconnects after the connection is closed by another tab upgrading the DB', async () => {
    await Database.put(STORE_NAMES.meta, 'before', 'k')
    // The global afterEach deletes the DB the same way: this checks the cached connection is dropped
    await new Promise(resolve => indexedDB.deleteDatabase('arboladoUrbano').addEventListener('success', resolve))
    expect(await Database.get(STORE_NAMES.meta, 'k')).toBeUndefined()
    await Database.put(STORE_NAMES.meta, 'after', 'k')
    expect(await Database.get(STORE_NAMES.meta, 'k')).toBe('after')
  })

  it('stores many values in chunks', async () => {
    await Database.putMany(STORE_NAMES.meta, [['a', 1], ['b', 2], ['c', 3]], 2)
    expect(await Database.getAll(STORE_NAMES.meta)).toEqual([1, 2, 3])
    expect(await Database.get(STORE_NAMES.meta, 'b')).toBe(2)
  })

  it('rejects and stores nothing from the chunk when the transaction callback throws', async () => {
    // An invalid key makes store.put throw synchronously inside the transaction
    await expect(Database.putMany(STORE_NAMES.meta, [['ok', 1], [{} as IDBValidKey, 2]])).rejects.toThrow()
    expect(await Database.getAll(STORE_NAMES.meta)).toEqual([])
  })
})
