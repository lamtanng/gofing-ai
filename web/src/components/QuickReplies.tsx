import type { AssistantBlock, QuestionOption } from '@gofind/shared/contracts';

type Question = Pick<Extract<AssistantBlock, { type: 'question' }>, 'id' | 'text' | 'options'>;

export function QuickReplies({ question, disabled, onPick }: { question: Question; disabled?: boolean; onPick: (o: QuestionOption) => void }) {
  return (
    <div className="space-y-2">
      <p className="font-medium">{question.text}</p>
      <div className="flex flex-wrap gap-2">
        {question.options.map((o) => (
          <button key={o.value} className="btn" disabled={disabled} onClick={() => onPick(o)}>{o.label}</button>
        ))}
      </div>
    </div>
  );
}
