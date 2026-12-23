import { vnParts } from '@gofind/shared/normalize/date';

const pad = (n: number) => String(n).padStart(2, '0');

/** ISO instant → "dd/mm/yyyy HH:mm" in Vietnam time. */
export function vnDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const p = vnParts(d);
  return `${pad(p.d)}/${pad(p.m)}/${p.y} ${pad(p.hh)}:${pad(p.mm)}`;
}
