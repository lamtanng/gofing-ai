import { vnParts } from '@gofind/shared/normalize/date';

const pad = (n: number) => String(n).padStart(2, '0');

/** ISO instant → "dd/mm/yyyy HH:mm" in Vietnam time. */
export function vnDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const p = vnParts(d);
  return `${pad(p.d)}/${pad(p.m)}/${p.y} ${pad(p.hh)}:${pad(p.mm)}`;
}

const WEEKDAYS = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'];

/** "2026-01-10" → "Thứ 7, 10/01/2026". */
export function vnDay(date: string): string {
  const d = new Date(`${date}T00:00:00+07:00`);
  if (Number.isNaN(d.getTime())) return date;
  const p = vnParts(d);
  return `${WEEKDAYS[p.weekday]}, ${pad(p.d)}/${pad(p.m)}/${p.y}`;
}
