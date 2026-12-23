// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { vi } from 'vitest';
import { QuickReplies } from './QuickReplies';

const q = { id: 'missing_required:bedrooms', text: 'Bạn cần mấy phòng ngủ?', options: [{ label: '1', value: '1' }, { label: '2', value: '2' }] };

test('shows the question and sends the picked option', () => {
  const onPick = vi.fn();
  render(<QuickReplies question={q} onPick={onPick} />);
  expect(screen.getByText(q.text)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: '2' }));
  expect(onPick).toHaveBeenCalledWith(q.options[1]);
});

test('an answered question cannot be answered again', () => {
  render(<QuickReplies question={q} disabled onPick={() => {}} />);
  expect((screen.getByRole('button', { name: '1' }) as HTMLButtonElement).disabled).toBe(true);
});
