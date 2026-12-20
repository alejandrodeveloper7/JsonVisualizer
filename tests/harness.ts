// Minimal test helpers shared by every *.test.ts (run with `npm test`).
let fails = 0;

export function eq(got: unknown, exp: unknown, msg: string) {
  const ok = JSON.stringify(got) === JSON.stringify(exp);
  if (ok) console.log('ok  ', msg);
  else { fails++; console.log('FAIL', msg, '\n  got', JSON.stringify(got), '\n  exp', JSON.stringify(exp)); }
}

/** Prints the summary and sets the exit code. Call once at the end of a test file. */
export function done() {
  console.log(fails ? `\n${fails} FAILED` : '\nALL OK');
  process.exit(fails ? 1 : 0);
}
