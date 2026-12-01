import type Database from "better-sqlite3";

/** One auto-discovered endpoint to upsert for a device. */
export type TileUpsert = {
  /** Stable per-thing id (Docker container id, "lxc/100", "qemu/101", ...). */
  containerId: string;
  url: string;
  title: string;
  /** Explicit icon slug for new tiles; an existing user-picked icon always wins. */
  icon: string;
  image: string;
  state: string;
};

type ExistingRow = {
  id: number;
  container_id: string;
  url: string;
  icon: string;
};

function endpointKey(url: string): string {
  return url.replace(/^https?:\/\//i, "").toLowerCase();
}

/**
 * Reconcile auto-discovered tiles for a device inside a single transaction.
 *
 * Matches scanned endpoints against existing rows in priority order:
 *  1. Exact `(container_id, url)`
 *  2. Same `container_id` + same `host:port` (handles transient http↔https flips)
 *  3. Same `url` on this device (handles Docker container upgrades/recreations
 *     where the container gets a new `container_id` for the same endpoint)
 *  4. Same `host:port` on this device (recreated container + scheme flip)
 *
 * Matched rows are updated IN PLACE so `hidden`, custom `title`, `icon`,
 * `description`, and `sort_order` survive container redeploys.
 *
 * Returns counts and the `icon` values of pruned rows (for upload GC).
 */
export function reconcileTilesInDb(
  db: Database.Database,
  deviceId: number,
  groupName: string,
  entries: TileUpsert[]
): {
  created: number;
  updated: number;
  removed: number;
  prunedIcons: string[];
} {
  // Deduplicate incoming entries by (containerId, url) to prevent unique conflicts.
  const deduped: TileUpsert[] = [];
  const seenIncoming = new Set<string>();
  for (const e of entries) {
    const key = `${e.containerId}|${e.url}`;
    if (seenIncoming.has(key)) continue;
    seenIncoming.add(key);
    deduped.push(e);
  }

  const selectExisting = db.prepare(
    "SELECT id, container_id, url, icon FROM tiles WHERE device_id = ? AND container_id IS NOT NULL ORDER BY id"
  );
  const del = db.prepare("DELETE FROM tiles WHERE id = ?");
  const updateRow = db.prepare(`
    UPDATE tiles
    SET container_id = ?,
        url = ?,
        container_image = ?,
        container_state = ?,
        group_name = ?,
        icon = CASE WHEN icon != '' THEN icon ELSE ? END
    WHERE id = ?
  `);
  const insertRow = db.prepare(`
    INSERT INTO tiles (title, url, group_name, icon, device_id, container_id, container_image, container_state, sort_order)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1000)
  `);

  let created = 0;
  let updated = 0;
  let removed = 0;
  const prunedIcons: string[] = [];

  const applyAll = db.transaction(() => {
    const existing = selectExisting.all(deviceId) as ExistingRow[];
    const usedRowIds = new Set<number>();
    const matched = new Map<number, ExistingRow>(); // entry index -> existing row

    const matchPass = (predicate: (entry: TileUpsert, row: ExistingRow) => boolean) => {
      for (let i = 0; i < deduped.length; i++) {
        if (matched.has(i)) continue;
        const entry = deduped[i];
        const row = existing.find((r) => !usedRowIds.has(r.id) && predicate(entry, r));
        if (row) {
          matched.set(i, row);
          usedRowIds.add(row.id);
        }
      }
    };

    // 1) Exact (container_id, url)
    matchPass((e, r) => r.container_id === e.containerId && r.url === e.url);
    // 2) Same container_id, http <-> https flip
    matchPass((e, r) => r.container_id === e.containerId && endpointKey(r.url) === endpointKey(e.url));
    // 3) Recreated container (new container_id), exact url
    matchPass((e, r) => r.url === e.url);
    // 4) Recreated container + scheme flip
    matchPass((e, r) => endpointKey(r.url) === endpointKey(e.url));

    // Delete unmatched (genuinely gone) rows FIRST so their unique-index slots
    // cannot collide with in-place updates below.
    for (const r of existing) {
      if (!usedRowIds.has(r.id)) {
        del.run(r.id);
        removed++;
        if (r.icon) prunedIcons.push(r.icon);
      }
    }

    // Update matched rows in place, preserving hidden/title/icon/description/sort_order.
    for (const [i, row] of matched.entries()) {
      const e = deduped[i];
      updateRow.run(e.containerId, e.url, e.image, e.state, groupName, e.icon, row.id);
      updated++;
    }

    // Insert genuinely new endpoints.
    for (let i = 0; i < deduped.length; i++) {
      if (matched.has(i)) continue;
      const e = deduped[i];
      insertRow.run(e.title, e.url, groupName, e.icon, deviceId, e.containerId, e.image, e.state);
      created++;
    }
  });

  applyAll();

  return { created, updated, removed, prunedIcons };
}
