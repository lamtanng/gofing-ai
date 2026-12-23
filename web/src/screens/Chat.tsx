import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import type { AssistantBlock, ChatRequest, ChatResponse, ConfirmationCard as Card, QuestionOption } from '@gofind/shared/contracts';
import type { ConfirmationPatch } from '../api/client';
import { useApi } from '../api/context';
import { Comparison } from '../components/Comparison';
import { ConfirmationCard } from '../components/ConfirmationCard';
import { ListingCard } from '../components/ListingCard';
import { QuickReplies } from '../components/QuickReplies';

type Message = { role: 'user' | 'assistant'; text?: string; blocks?: AssistantBlock[]; usage?: ChatResponse['usage'] };
type Props = { restore: boolean; onShowPlan: () => void; onEditBrief: () => void };

/** First things a person might say; each one is sent as it is. */
const EXAMPLES = ['Nhà cho 2 người lớn và 1 em bé', 'Tìm căn 3 phòng ngủ dưới 20 triệu', 'Tìm nhà cho nuôi chó', 'Có căn nào mới không?'];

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

  // Keep the question at the top of the view and its answer below it, so a long reply is read from its start.
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const items = list.current?.children;
    if (!items?.length) return;
    const asked = messages.map((m) => m.role).lastIndexOf('user');
    const last = messages.length - 1;
    const el = items[asked >= 0 && last - asked <= 1 ? asked : last];
    el?.scrollIntoView?.({ block: 'start' });
  }, [messages.length]);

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

  function say(text: string) {
    if (text && !busy) void submit({ text }, text);
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!input.trim() || busy) return;
    setInput('');
    say(input.trim());
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    // Enter also ends a Vietnamese composition (Telex/VNI); that one must not send.
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) onSubmit(e);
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

  const titleOf = (id: unknown) =>
    messages.flatMap((m) => m.blocks ?? []).flatMap((b) => (b.type === 'listings' ? b.items : [])).find((l) => l.id === id)?.title;

  function renderBlock(b: AssistantBlock, key: number, latest: boolean, blocks: AssistantBlock[]) {
    switch (b.type) {
      case 'text':
        return <p key={key} className="w-fit whitespace-pre-wrap rounded-2xl rounded-tl-md bg-white px-4 py-2.5 ring-1 ring-slate-200">{b.text}</p>;
      case 'listings':
        return (
          <ol key={key} className="divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-white">
            {b.items.map((l, i) => (
              <li key={l.id}>
                <ListingCard listing={l} position={b.items.length > 1 ? i + 1 : undefined} disabled={busy}
                  // by id, not by position: an older list may no longer be the one the server counts in
                  // no button where the reply already books it: its card waits below, or the one listing shown is being asked its viewing time
                  onBook={blocks.some((x) => (x.type === 'confirmation' && x.card.params.listing_id === l.id)
                    || (x.type === 'question' && b.items.length === 1 && x.id.startsWith('missing_required:viewing_')))
                    ? undefined : () => say(`Đặt lịch xem căn ${l.id}`)} />
              </li>
            ))}
          </ol>
        );
      case 'comparison':
        return <Comparison key={key} text={b.text} table={b.table} />;
      case 'assumptions':
        return (
          <div key={key} className="flex flex-wrap items-center gap-1.5 text-sm">
            <span className="text-slate-600">Mình đang hiểu:</span>
            <ul className="contents">
              {b.items.map((a) => (
                <li key={a.key} className="flex flex-wrap items-center gap-1.5">
                  <span className="rounded-md bg-slate-200/70 px-2 py-0.5 text-slate-800">{a.text}</span>
                  {a.undo && <button className="btn" disabled={!latest || busy} onClick={() => pick(`undo:${a.key}`)(a.undo!)}>{a.undo.label}</button>}
                </li>
              ))}
            </ul>
            <button className="btn-quiet text-emerald-800 underline underline-offset-2" onClick={onEditBrief}>Sửa</button>
          </div>
        );
      case 'question':
        return <QuickReplies key={key} question={b} disabled={!latest || busy} onPick={pick(b.id)} />;
      case 'confirmation': {
        const card = current(b.card);
        const booking = card.linked_to ? cardsIn(messages).find((c) => c.id === card.linked_to) : undefined;
        return (
          <ConfirmationCard key={card.id} card={card} title={titleOf(card.params.listing_id)}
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
              // the server cancels what depended on it too
              for (const other of cardsIn(messages).map(current)) if (other.linked_to === card.id && other.status === 'pending') store({ ...other, status: 'cancelled' });
              api.cancelConfirmation(card.id).catch(() => {});
            }} />
        );
      }
      case 'plan':
        return <button key={key} className="btn-quiet text-emerald-800 underline underline-offset-2" onClick={onShowPlan}>Xem kế hoạch</button>;
      case 'notice':
        return (
          <p key={key} className={`w-fit rounded-lg px-3 py-2 text-sm ${b.level === 'warn' ? 'bg-amber-100 text-amber-900' : 'bg-sky-50 text-sky-900'}`}>
            {b.text}
          </p>
        );
    }
  }

  // A long reply can push its cards out of view; only the latest ones, older cards may have expired.
  const waiting = cardsIn(messages.slice(-1)).map(current).filter((c) => c.status === 'pending');
  const showCard = (id: string) => list.current?.querySelector(`[data-testid="${id}"]`)?.scrollIntoView?.({ block: 'center' });

  return (
    <section className="flex h-full flex-col">
      <div data-scroll className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-3xl px-4 py-6">
          {messages.length === 0 && (
            <div className="space-y-4 pt-[8vh]">
              <div>
                <h2 className="text-2xl font-semibold text-balance">Bạn đang tìm nhà thế nào?</h2>
                <p className="mt-1 text-slate-600">Cứ nói như nhắn tin: khu vực, giá, số phòng, ngày muốn xem. Mình chỉ đặt lịch hoặc gửi tin khi bạn bấm Xác nhận.</p>
              </div>
              <div className="flex flex-wrap gap-2">
                {EXAMPLES.map((t) => <button key={t} className="btn rounded-full px-4" disabled={busy} onClick={() => say(t)}>{t}</button>)}
              </div>
            </div>
          )}
          <ol ref={list} className="space-y-5">
            {messages.map((m, i) => {
              if (m.role === 'user') {
                return <li key={i} className="ml-auto w-fit max-w-[85%] scroll-mt-4 whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-emerald-700 px-4 py-2.5 text-white">{m.text}</li>;
              }
              const blocks = m.blocks ?? [];
              const question = blocks.find((b) => b.type === 'question'); // at most one question per turn
              return (
                <li key={i} className="flex scroll-mt-4 gap-3">
                  <span aria-hidden className="mt-1 hidden size-8 shrink-0 place-items-center rounded-full bg-emerald-100 text-xs font-bold text-emerald-900 sm:grid">GF</span>
                  <div className="min-w-0 flex-1 space-y-3">
                    {!blocks.length && <p className="w-fit whitespace-pre-wrap rounded-2xl rounded-tl-md bg-white px-4 py-2.5 ring-1 ring-slate-200">{m.text}</p>}
                    {blocks.map((b, j) => (b.type === 'question' && b !== question ? null : renderBlock(b, j, i === messages.length - 1, blocks)))}
                    {m.usage && (
                      <p className="text-xs text-slate-500">
                        {m.usage.calls} lần gọi model · {m.usage.input_tokens} token vào · {m.usage.output_tokens} token ra
                      </p>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
          {busy && (
            <p role="status" className="mt-5 flex w-fit items-center gap-2 rounded-2xl rounded-tl-md bg-white px-4 py-2.5 text-sm text-slate-600 ring-1 ring-slate-200 sm:ml-11">
              <span aria-hidden className="size-2 rounded-full bg-emerald-600 motion-safe:animate-pulse" />Đang xử lý…
            </p>
          )}
        </div>
      </div>
      <div className="shrink-0 border-t border-slate-200 bg-white py-3">
        <form onSubmit={onSubmit} className="mx-auto max-w-3xl px-4">
          {waiting.length > 0 && (
            <button type="button" className="btn-quiet mb-1 text-emerald-800 underline underline-offset-2" onClick={() => showCard(waiting[0]!.id)}>{`${waiting.length} thẻ chờ bạn xác nhận`}</button>
          )}
          {error && <p role="alert" className="mb-2 text-sm text-red-700">Không gửi được: {error}</p>}
          <div className="flex items-end gap-2 rounded-2xl border border-slate-300 bg-white p-1.5 focus-within:border-emerald-700 focus-within:ring-1 focus-within:ring-emerald-700">
            <textarea aria-label="Tin nhắn" rows={1} placeholder="Nhập yêu cầu của bạn…" value={input}
              className="max-h-40 min-h-10 flex-1 resize-none bg-transparent px-2.5 py-2 text-base outline-none [field-sizing:content] placeholder:text-slate-500"
              onChange={(e) => setInput(e.target.value)} onKeyDown={onKeyDown} />
            <button type="submit" className="btn-primary min-h-10 rounded-xl px-4" disabled={busy || !input.trim()}>Gửi</button>
          </div>
        </form>
      </div>
    </section>
  );
}
