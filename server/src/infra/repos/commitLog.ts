import type { Db } from '../db/db';

export type BookingRow = { id: string; listing_id: string; slot: string; user_id: string; confirmation_id: string; at: string };
export type SentMessageRow = { id: string; listing_id: string; text: string; user_id: string; confirmation_id: string; at: string };

/** Owns `bookings` and `sent_messages`: written only by the action gate's executors. */
export function createCommitLogRepo(db: Db) {
  const insB = db.prepare(`INSERT INTO bookings(id, listing_id, slot, user_id, confirmation_id, at) VALUES (?,?,?,?,?,?)`);
  const insM = db.prepare(`INSERT INTO sent_messages(id, listing_id, text, user_id, confirmation_id, at) VALUES (?,?,?,?,?,?)`);
  const keys = db.prepare(`SELECT listing_id, slot FROM bookings`);
  const byUserB = db.prepare(`SELECT * FROM bookings WHERE user_id = ? ORDER BY at, id`);
  const byUserM = db.prepare(`SELECT * FROM sent_messages WHERE user_id = ? ORDER BY at, id`);
  return {
    book(b: BookingRow) { insB.run(b.id, b.listing_id, b.slot, b.user_id, b.confirmation_id, b.at); },
    sendMessage(m: SentMessageRow) { insM.run(m.id, m.listing_id, m.text, m.user_id, m.confirmation_id, m.at); },
    /** `${listing_id}|${slot}` — same format as core/search/slots bookingKey. */
    bookedKeys: () => new Set((keys.all() as { listing_id: string; slot: string }[]).map((r) => `${r.listing_id}|${r.slot}`)),
    bookings: (user_id: string) => byUserB.all(user_id) as BookingRow[],
    messages: (user_id: string) => byUserM.all(user_id) as SentMessageRow[],
    clear() { db.exec(`DELETE FROM bookings; DELETE FROM sent_messages;`); },
  };
}
export type CommitLogRepo = ReturnType<typeof createCommitLogRepo>;
