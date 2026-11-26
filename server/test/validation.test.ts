import { assertPath, assertSlug } from '../src/validation.js';

test('assertSlug accepts kebab-case and rejects others', () => {
  expect(() => assertSlug('foxbitbrain')).not.toThrow();
  for (const bad of ['Foxbitbrain', 'a--b', '-a', 'a_b', '', 'ricette/x'])
    expect(() => assertSlug(bad)).toThrowError(expect.objectContaining({ code: 'INVALID_SLUG' }));
});

test('assertPath accepts nested kebab paths', () => {
  expect(() => assertPath('decisioni/scelta-database')).not.toThrow();
  for (const bad of ['/a', 'a/', 'a//b', 'A/b', 'a b'])
    expect(() => assertPath(bad)).toThrowError(expect.objectContaining({ code: 'INVALID_PATH' }));
});
