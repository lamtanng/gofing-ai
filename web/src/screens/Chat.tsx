import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { AssistantBlock, ChatRequest, ChatResponse, ConfirmationCard as Card, QuestionOption } from '@gofind/shared/contracts';
import type { ConfirmationPatch } from '../api/client';
import { useApi } from '../api/context';
import { Comparison } from '../components/Comparison';
import { ConfirmationCard } from '../components/ConfirmationCard';
import { ListingCard } from '../components/ListingCard';
import { QuickReplies } from '../components/QuickReplies';

type Message = { role: 'user' | 'assistant'; text?: string; blocks?: AssistantBlock[]; usage?: ChatResponse['usage'] };
type Props = { restore: boolean; onShowPlan: () => void; onEditBrief: () => void };

const cardsIn = (messages: Message[]) =>
  messages.flatMap((m) => m.blocks ?? []).flatMap((b) => (b.type === 'confirmation' ? [b.card] : []));

export function Chat({ restore, onShowPlan, onEditBrief }: Props) {
  const api = useApi();
  const [messages, setMessages] = useState<Message[]>([]);
  /** newest version of each card (after edit/execute/dismiss), by id */
  const [updates, setUpdates] = useState<Record<string, Card>>({});
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const session = useQuery({ queryKey: ['session'], queryFn: api.session, enabled: restore });
  const seeded = useRef(!restore);
  useEffect(() => {
    if (seeded.current || !session.data) return;
    seeded.current = true;
    const history = session.data.messages ?? [];
    if (history.length) setMessages((m) => (m.length ? m : history));
  }, [session.data]);

  const current = (card: Card) => updates[card.id] ?? card;
  const store = (card: Card) => setUpdates((u) => ({ ...u, [card.id]: card }));

  async function submit(req: ChatRequest, shown: string) {
    setBusy(true);
    setError(undefined);
    seeded.current = true;
    setMessages((m) => [...m, { role: 'user', text: shown }]);
    try {
      const res = await api.chat(req);
      // a card re-sent by the server replaces whatever we held for that id
      setUpdates((u) => {
        const next = { ...u };
        for (const b of res.blocks) if (b.type === 'confirmation') delete next[b.card.id];
        return next;
      });
      setMessages((m) => [...m, { role: 'assistant', blocks: res.blocks, usage: res.usage }]);
    } catch (e) {
      setError((e as Error).message);
      setMessages((m) => m.slice(0, -1));
      if (req.text) setInput(req.text);
    } finally {
      setBusy(false);
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const text = input.trim();
    if (!text || busy) return;
    setInput('');
    void submit({ text }, text);
  }

  const pick = (questionId: string) => (o: QuestionOption) =>
    void submit({ quick_reply: { question_id: questionId, value: o.value } }, o.label);

  async function save(card: Card, patch: ConfirmationPatch) {
    const next = await api.editConfirmation(card.id, patch);
    store(next);
    if (patch.slot === undefined) return;
    // The server re-rendered and re-tokened linked messages; an empty edit returns their new version.
    for (const other of cardsIn(messages).map(current)) {
      if (other.linked_to === card.id && other.status === 'pending') store(await api.editConfirmation(other.id, {}));
    }
  }

  function renderBlock(b: AssistantBlock, key: number, latest: boolean) {
    switch (b.type) {
      case 'text':
        return <p key={key} className="whitespace-pre-wrap">{b.text}</p>;
      case 'listings':
        return <div key={key} className="grid gap-2 md:grid-cols-3">{b.items.map((l) => <ListingCard key={l.id} listing={l} />)}</div>;
      case 'comparison':
        return <Comparison key={key} text={b.text} table={b.table} />;
      case 'assumptions':
        return (
          <ul key={key} className="space-y-1 text-sm text-slate-600">
            {b.items.map((a) => (
              <li key={a.key} className="flex items-center gap-2">
                <span>{a.text}</span>
                {a.undo && <button className="btn" disabled={!latest || busy} onClick={() => pick(`undo:${a.key}`)(a.undo!)}>{a.undo.label}</button>}
                <button className="btn" onClick={onEditBrief}>Sửa</button>
              </li>
            ))}
          </ul>
        );
      case 'question':
        return <QuickReplies key={key} question={b} disabled={!latest || busy} onPick={pick(b.id)} />;
      case 'confirmation': {
        const card = current(b.card);
        const booking = card.linked_to ? cardsIn(messages).find((c) => c.id === card.linked_to) : undefined;
        return (
          <ConfirmationCard key={card.id} card={card}
            waitingOnBooking={!!booking && current(booking).status !== 'used'}
            onSave={(patch) => save(card, patch)}
            onReload={async () => store(await api.editConfirmation(card.id, {}))}
            onExecute={async () => {
              const done = await api.executeConfirmation(card.id, card.token);
              store({ ...card, status: 'used' });
              // The server says in the conversation what was done; it is already in the saved transcript.
              if (done?.blocks?.length) setMessages((m) => [...m, { role: 'assistant', blocks: done.blocks }]);
            }}
            onDismiss={() => {
              // Hide at once, and cancel on the server so the card can never execute (an expired card just stays hidden).
              store({ ...card, status: 'cancelled' });
              api.cancelConfirmation(card.id).catch(() => {});
            }} />
        );
      }
      case 'plan':
        return <button key={key} className="btn" onClick={onShowPlan}>Xem kế hoạch</button>;
      case 'notice':
        return (
          <p key={key} className={`rounded-md px-3 py-2 text-sm ${b.level === 'warn' ? 'bg-amber-100 text-amber-900' : 'bg-sky-50 text-sky-900'}`}>
            {b.text}
          </p>
        );
    }
  }

  return (
    <section className="space-y-3">
      {messages.length === 0 && <p className="text-sm text-slate-500">Hãy mô tả căn nhà bạn muốn thuê.</p>}
      <ol className="space-y-3">
        {messages.map((m, i) => {
          if (m.role === 'user') {
            return <li key={i} className="ml-auto w-fit max-w-[80%] whitespace-pre-wrap rounded-lg bg-emerald-600 px-3 py-2 text-white">{m.text}</li>;
          }
          const blocks = m.blocks ?? [];
          const question = blocks.find((b) => b.type === 'question'); // at most one question per turn
          return (
            <li key={i} className="space-y-2">
              {!blocks.length && <p className="whitespace-pre-wrap">{m.text}</p>}
              {blocks.map((b, j) => (b.type === 'question' && b !== question ? null : renderBlock(b, j, i === messages.length - 1)))}
              {m.usage && (
                <p className="text-xs text-slate-400">
                  {m.usage.calls} lần gọi model · {m.usage.input_tokens} token vào · {m.usage.output_tokens} token ra
                </p>
              )}
            </li>
          );
        })}
      </ol>
      {busy && <p role="status" className="text-sm text-slate-500">Đang xử lý…</p>}
      {error && <p role="alert" className="text-sm text-red-700">Không gửi được: {error}</p>}
      <form onSubmit={onSubmit} className="sticky bottom-0 flex gap-2 bg-slate-50 py-2">
        <input aria-label="Tin nhắn" className="field flex-1" placeholder="Nhập yêu cầu của bạn…" value={input} onChange={(e) => setInput(e.target.value)} />
        <button type="submit" className="btn-primary" disabled={busy || !input.trim()}>Gửi</button>
      </form>
    </section>
  );
}
