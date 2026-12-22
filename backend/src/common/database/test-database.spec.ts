import { expect, it } from 'vitest';
import { requireSafeTestDatabase } from './test-database';
it('rejects missing, foreign and nonlocal databases before any reset', () => {
  for (const target of [undefined, 'postgres://foreign_test:x@localhost/foreign_test', 'postgres://wraply_test:x@production/wraply_test', 'postgres://root:x@localhost/wraply_test', 'postgres://wraply_test:x@localhost/wraply', 'https://wraply_test:x@localhost/wraply_test']) {
    expect(() => requireSafeTestDatabase(target)).toThrow();
  }
});
it('accepts only explicitly isolated local test targets', () => {
  expect(requireSafeTestDatabase('postgres://wraply_test:local@127.0.0.1:55440/wraply_test')).toContain('/wraply_test');
});
