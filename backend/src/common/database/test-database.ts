/** Must run before constructing a pool or executing destructive fixture SQL. */
export function requireSafeTestDatabase(target: string | undefined): string {
  if (!target) throw new Error('WRAPLY_TEST_DATABASE_URL is required. Use isolated wraply_test.');
  const url = new URL(target);
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || !['localhost', '127.0.0.1', 'postgres-test'].includes(url.hostname) || url.pathname !== '/wraply_test' || url.username !== 'wraply_test' || url.search || url.hash) {
    throw new Error('Refusing to reset a database other than local wraply_test owned by wraply_test.');
  }
  return target;
}
