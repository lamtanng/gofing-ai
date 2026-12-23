import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Toolbar } from './components/Toolbar';
import { Brief } from './screens/Brief';
import { Chat } from './screens/Chat';
import { PlanLog } from './screens/PlanLog';
import { Settings } from './screens/Settings';

const TABS = [['chat', 'Chat'], ['brief', 'Nhu cầu'], ['plan', 'Kế hoạch & Log'], ['settings', 'Cài đặt']] as const;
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
    <div className="flex h-dvh flex-col">
      <Toolbar onDataChanged={onDataChanged} onOpenSettings={() => setTab('settings')} />
      <nav role="tablist" className="flex shrink-0 overflow-x-auto border-b border-slate-200 bg-white px-2 sm:justify-center">
        {TABS.map(([key, label]) => (
          <button key={key} role="tab" aria-selected={tab === key} onClick={() => setTab(key)}
            className={`-mb-px whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium sm:px-4 ${tab === key ? 'border-emerald-700 text-emerald-800' : 'border-transparent text-slate-600 hover:text-slate-900'}`}>
            {label}
          </button>
        ))}
      </nav>
      <main className="min-h-0 flex-1">
        {/* kept mounted so the transcript survives tab switches */}
        <div hidden={tab !== 'chat'} className="h-full">
          <Chat key={epoch} restore={epoch === 0} onShowPlan={() => setTab('plan')} onEditBrief={() => setTab('brief')} />
        </div>
        {tab !== 'chat' && (
          <div data-scroll className="h-full overflow-y-auto">
            <div className="mx-auto max-w-5xl p-4">
              {tab === 'brief' && <Brief />}
              {tab === 'plan' && <PlanLog />}
              {tab === 'settings' && <Settings />}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
