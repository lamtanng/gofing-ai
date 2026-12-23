import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Toolbar } from './components/Toolbar';
import { Brief } from './screens/Brief';
import { Chat } from './screens/Chat';
import { PlanLog } from './screens/PlanLog';
import { Settings } from './screens/Settings';

const TABS = [['chat', 'Chat'], ['brief', 'Brief'], ['plan', 'Kế hoạch & Log'], ['settings', 'Cài đặt']] as const;
type Tab = (typeof TABS)[number][0];

export function App() {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<Tab>('chat');

  /** bumping it remounts the chat with an empty transcript */
  const [epoch, setEpoch] = useState(0);

  function onDataChanged(clearChat: boolean) {
    if (clearChat) setEpoch((n) => n + 1);
    // Drop everything fetched under the previous role/session/data set.
    void queryClient.resetQueries();
  }

  return (
    <div className="min-h-screen">
      <Toolbar onDataChanged={onDataChanged} />
      <nav role="tablist" className="flex gap-1 border-b border-slate-200 bg-white px-4">
        {TABS.map(([key, label]) => (
          <button key={key} role="tab" aria-selected={tab === key} onClick={() => setTab(key)}
            className={`border-b-2 px-3 py-2 text-sm font-medium ${tab === key ? 'border-emerald-600 text-emerald-700' : 'border-transparent text-slate-500'}`}>
            {label}
          </button>
        ))}
      </nav>
      <main className="mx-auto max-w-6xl p-4">
        {/* kept mounted so the transcript survives tab switches */}
        <div hidden={tab !== 'chat'}>
          <Chat key={epoch} restore={epoch === 0} onShowPlan={() => setTab('plan')} onEditBrief={() => setTab('brief')} />
        </div>
        {tab === 'brief' && <Brief />}
        {tab === 'plan' && <PlanLog />}
        {tab === 'settings' && <Settings />}
      </main>
    </div>
  );
}
