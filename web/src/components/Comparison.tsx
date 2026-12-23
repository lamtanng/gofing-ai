import { formatVnd } from '@gofind/shared/normalize/money';
import { km } from '../copy';

type Row = { id: string; km?: number; price_vnd: number };

export function Comparison({ text, table }: { text: string; table: Row[] }) {
  const cheapest = Math.min(...table.map((r) => r.price_vnd));
  const nearest = Math.min(...table.map((r) => r.km ?? Infinity));
  // the best value of a column stands out only when there is something to compare it with
  const best = (is: boolean) => (is && table.length > 1 ? 'font-semibold text-emerald-800' : undefined);
  return (
    <div className="panel space-y-3">
      <p className="whitespace-pre-wrap">{text}</p>
      {table.length > 0 && (
        <table className="table">
          <thead><tr><th>Tin</th><th>Giá</th><th>Quãng đường</th></tr></thead>
          <tbody>
            {table.map((r) => (
              <tr key={r.id}>
                <td>{r.id}</td>
                <td className={best(r.price_vnd === cheapest)}>{formatVnd(r.price_vnd)}</td>
                <td className={best(r.km === nearest)}>{r.km === undefined ? '—' : km(r.km)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
