import { newId, safeJsonParse } from '../config.js';
import { businessFor, can, pool, requireAuth } from '../db.js';

const DEFAULT_SLOTS = [
  { dayOfWeek: 0, timeHhmm: '20:00', enabled: true }, // Sunday 8:00 PM
  { dayOfWeek: 2, timeHhmm: '20:00', enabled: true }, // Tuesday 8:00 PM
  { dayOfWeek: 4, timeHhmm: '20:00', enabled: true }, // Thursday 8:00 PM
];

const BASELINE_BEST_TIMES = [
  { dayOfWeek: 0, hour: 20, score: 92 },
  { dayOfWeek: 2, hour: 19, score: 89 },
  { dayOfWeek: 4, hour: 20, score: 88 },
  { dayOfWeek: 1, hour: 14, score: 84 },
  { dayOfWeek: 3, hour: 21, score: 82 },
];

function nextOccurrenceIso(dayOfWeek, hour, minute = 0, minFutureMs = 15 * 60_000) {
  const now = new Date();
  const threshold = now.getTime() + minFutureMs;
  for (let offset = 0; offset <= 14; offset++) {
    const candidate = new Date(now);
    candidate.setDate(now.getDate() + offset);
    candidate.setHours(hour, minute, 0, 0);
    if (candidate.getDay() === dayOfWeek && candidate.getTime() >= threshold) {
      return candidate.toISOString();
    }
  }
  return new Date(now.getTime() + 2 * 3600_000).toISOString();
}

function computeUpcomingOpenSlots(slots, occupiedMsList, count = 5) {
  const active = slots.filter((s) => s.enabled !== false);
  const source = active.length ? active : DEFAULT_SLOTS;
  const now = new Date();
  const minTs = now.getTime() + 15 * 60_000;
  const candidates = [];

  // Search up to 8 weeks ahead so queues never run dry
  for (let offset = 0; offset < 56 && candidates.length < count * 4; offset++) {
    const dayDate = new Date(now);
    dayDate.setDate(now.getDate() + offset);
    const dow = dayDate.getDay();
    for (const slot of source) {
      if (Number(slot.dayOfWeek) !== dow) continue;
      const [hStr, mStr] = String(slot.timeHhmm || '20:00').split(':');
      const h = Math.min(23, Math.max(0, Number(hStr) || 0));
      const m = Math.min(59, Math.max(0, Number(mStr) || 0));
      const dt = new Date(dayDate);
      dt.setHours(h, m, 0, 0);
      const ts = dt.getTime();
      if (ts < minTs) continue;
      const collides = occupiedMsList.some((occ) => Math.abs(occ - ts) < 45 * 60_000);
      if (!collides) candidates.push(ts);
    }
  }

  candidates.sort((a, b) => a - b);
  return candidates.slice(0, count).map((ts) => new Date(ts).toISOString());
}

async function loadSlotsAndOccupied(ownerId, businessId) {
  const [slotRows] = await pool.query(
    'SELECT id, day_of_week, time_hhmm, enabled FROM queue_slots WHERE owner_id = ? AND business_id = ? ORDER BY day_of_week ASC, time_hhmm ASC',
    [ownerId, businessId]
  );
  const isDefault = slotRows.length === 0;
  const slots = isDefault
    ? DEFAULT_SLOTS
    : slotRows.map((r) => ({
        id: r.id,
        dayOfWeek: Number(r.day_of_week),
        timeHhmm: r.time_hhmm,
        enabled: Boolean(r.enabled),
      }));

  const [scheduledRows] = businessId
    ? await pool.query(
        "SELECT scheduled_at FROM posts WHERE owner_id = ? AND business_id = ? AND status IN ('scheduled', 'pending_approval') AND scheduled_at IS NOT NULL",
        [ownerId, businessId]
      )
    : await pool.query(
        "SELECT scheduled_at FROM posts WHERE owner_id = ? AND status IN ('scheduled', 'pending_approval') AND scheduled_at IS NOT NULL",
        [ownerId]
      );

  const occupied = scheduledRows
    .map((r) => new Date(r.scheduled_at).getTime())
    .filter((ms) => Number.isFinite(ms));

  return { slots, isDefault, occupied };
}

export function registerQueueRoutes(app) {
  app.get('/api/queue/slots', requireAuth, async (req, res) => {
    const bizId = businessFor(req.ws, String(req.query.businessId || ''));
    const { slots, isDefault, occupied } = await loadSlotsAndOccupied(req.ws.ownerId, bizId);
    const nextSlots = computeUpcomingOpenSlots(slots, occupied, 5);
    res.json({ businessId: bizId, isDefault, slots, nextSlots });
  });

  app.put('/api/queue/slots', requireAuth, can('publish'), async (req, res) => {
    try {
      const bizId = businessFor(req.ws, String(req.body?.businessId || ''));
      const rawSlots = Array.isArray(req.body?.slots) ? req.body.slots : [];
      const cleaned = [];
      const dedupe = new Set();
      for (const s of rawSlots.slice(0, 28)) {
        const dow = Number(s?.dayOfWeek);
        const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(s?.timeHhmm || '').trim());
        if (!Number.isInteger(dow) || dow < 0 || dow > 6 || !match) continue;
        const key = `${dow}_${match[0]}`;
        if (dedupe.has(key)) continue;
        dedupe.add(key);
        cleaned.push({ dayOfWeek: dow, timeHhmm: match[0], enabled: s?.enabled !== false });
      }

      const now = new Date().toISOString();
      await pool.query('DELETE FROM queue_slots WHERE owner_id = ? AND business_id = ?', [req.ws.ownerId, bizId]);
      for (const slot of cleaned) {
        await pool.query(
          `INSERT INTO queue_slots (id, owner_id, business_id, day_of_week, time_hhmm, enabled, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [newId('qs_'), req.ws.ownerId, bizId, slot.dayOfWeek, slot.timeHhmm, slot.enabled ? 1 : 0, now]
        );
      }

      const { slots, isDefault, occupied } = await loadSlotsAndOccupied(req.ws.ownerId, bizId);
      const nextSlots = computeUpcomingOpenSlots(slots, occupied, 5);
      res.json({ ok: true, businessId: bizId, isDefault, slots, nextSlots });
    } catch (err) {
      console.error('Save queue slots error:', err);
      res.status(500).json({ error: 'Failed to save queue slots' });
    }
  });

  app.post('/api/queue/next-slot', requireAuth, can('content'), async (req, res) => {
    const bizId = businessFor(req.ws, String(req.body?.businessId || ''));
    const { slots, occupied } = await loadSlotsAndOccupied(req.ws.ownerId, bizId);
    const nextSlots = computeUpcomingOpenSlots(slots, occupied, 5);
    res.json({ ok: true, nextSlotIso: nextSlots[0] || nextOccurrenceIso(0, 20), nextSlots });
  });

  // Data-driven Optimal Send Times (analyzes real engagement from published posts; transparently falls back to baseline when < 3 scored posts)
  app.get('/api/queue/best-times', requireAuth, async (req, res) => {
    const bizId = businessFor(req.ws, String(req.query.businessId || ''));
    const [rows] = bizId
      ? await pool.query(
          "SELECT published_at, metrics_json FROM posts WHERE owner_id = ? AND business_id = ? AND status IN ('published', 'partial') AND published_at IS NOT NULL ORDER BY published_at DESC LIMIT 200",
          [req.ws.ownerId, bizId]
        )
      : await pool.query(
          "SELECT published_at, metrics_json FROM posts WHERE owner_id = ? AND status IN ('published', 'partial') AND published_at IS NOT NULL ORDER BY published_at DESC LIMIT 200",
          [req.ws.ownerId]
        );

    const buckets = new Map();
    let scoredPosts = 0;

    for (const r of rows) {
      const dt = new Date(r.published_at);
      if (Number.isNaN(dt.getTime())) continue;
      const m = safeJsonParse(r.metrics_json, {});
      const weight =
        (Number(m.likes) || 0) +
        (Number(m.comments) || 0) * 2 +
        (Number(m.shares) || 0) * 3 +
        (Number(m.clicks) || 0) +
        (Number(m.impressions) || 0) * 0.02;
      if (weight <= 0) continue;
      scoredPosts += 1;
      const key = `${dt.getDay()}_${dt.getHours()}`;
      const prev = buckets.get(key) || { dayOfWeek: dt.getDay(), hour: dt.getHours(), total: 0, count: 0 };
      prev.total += weight;
      prev.count += 1;
      buckets.set(key, prev);
    }

    if (scoredPosts >= 3 && buckets.size >= 1) {
      const ranked = Array.from(buckets.values())
        .map((b) => ({ dayOfWeek: b.dayOfWeek, hour: b.hour, avg: b.total / b.count }))
        .sort((a, b) => b.avg - a.avg)
        .slice(0, 5);
      const maxAvg = Math.max(...ranked.map((r) => r.avg), 1);
      const slots = ranked.map((r) => ({
        dayOfWeek: r.dayOfWeek,
        hour: r.hour,
        timeHhmm: `${String(r.hour).padStart(2, '0')}:00`,
        score: Math.max(55, Math.min(99, Math.round((r.avg / maxAvg) * 98))),
        nextIso: nextOccurrenceIso(r.dayOfWeek, r.hour, 0),
        source: 'real_data',
      }));
      return res.json({ source: 'real_data', sampleSize: scoredPosts, slots });
    }

    const slots = BASELINE_BEST_TIMES.map((b) => ({
      dayOfWeek: b.dayOfWeek,
      hour: b.hour,
      timeHhmm: `${String(b.hour).padStart(2, '0')}:00`,
      score: b.score,
      nextIso: nextOccurrenceIso(b.dayOfWeek, b.hour, 0),
      source: 'industry_baseline',
    }));
    res.json({ source: 'industry_baseline', sampleSize: scoredPosts, slots });
  });
}
