import { formatVnd } from '@gofind/shared/normalize/money';
import { km } from '../copy';

export function Comparison({ text, table }: { text: string; table: { id: string; km?: number; price_vnd: number }[] }) {
  return (
    <div className="panel space-y-2">
      <p className="whitespace-pre-wrap text-sm">{text}</p>
      {table.length > 0 && (
        <table className="table">
          <thead><tr><th>Tin</th><th>Giá</th><th>Quãng đường</th></tr></thead>
          <tbody>
            {table.map((r) => (
              <tr key={r.id}><td>{r.id}</td><td>{formatVnd(r.price_vnd)}</td><td>{r.km === undefined ? '—' : km(r.km)}</td></tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
