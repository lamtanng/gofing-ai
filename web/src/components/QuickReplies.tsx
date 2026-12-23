import type { AssistantBlock, QuestionOption } from '@gofind/shared/contracts';

type Question = Pick<Extract<AssistantBlock, { type: 'question' }>, 'id' | 'text' | 'options'>;

export function QuickReplies({ question, disabled, onPick }: { question: Question; disabled?: boolean; onPick: (o: QuestionOption) => void }) {
  return (
    <div className="space-y-2.5">
      <p className="w-fit rounded-2xl rounded-tl-md bg-white px-4 py-2.5 font-medium ring-1 ring-slate-200">{question.text}</p>
      <div className="flex flex-wrap gap-2">
        {question.options.map((o) => (
          <button key={o.value} disabled={disabled} onClick={() => onPick(o)}
            className="min-h-10 rounded-full border border-emerald-700 bg-white px-4 py-1.5 text-sm font-medium text-emerald-800 hover:bg-emerald-50 disabled:cursor-default disabled:border-slate-200 disabled:text-slate-400 disabled:hover:bg-white pointer-coarse:min-h-11">
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}
