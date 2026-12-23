// @vitest-environment jsdom
import { fireEvent, screen } from '@testing-library/react';
import { App } from './App';
import { mockApi, renderWithApi } from './test/utils';

test('has the four tabs and switches between them', async () => {
  renderWithApi(<App />, mockApi());
  expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Chat', 'Brief', 'Kế hoạch & Log', 'Cài đặt']);
  fireEvent.click(screen.getByRole('tab', { name: 'Cài đặt' }));
  expect(await screen.findByText('Cài đặt model')).toBeTruthy();
});
