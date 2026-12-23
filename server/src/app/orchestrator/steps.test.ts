import { parseDisabledSteps, STEPS } from './steps';

test('empty or missing → every step runs', () => {
  for (const raw of [undefined, '', ' ', ',']) expect(parseDisabledSteps(raw).size).toBe(0);
});
test('comma list, spaces and case are forgiven', () => {
  expect([...parseDisabledSteps(' Shortcuts, finance ')]).toEqual(['shortcuts', 'finance']);
});
test('an unknown name stops the start with the valid names, so a typo never looks like a test result', () => {
  expect(() => parseDisabledSteps('shortcut')).toThrow(/shortcut.*shortcuts, finance, reconcile/);
});
test('the confirmation gate is not a step that can be turned off', () => {
  expect([...STEPS]).toEqual(['shortcuts', 'finance', 'reconcile']);
  expect(() => parseDisabledSteps('gate')).toThrow();
});
