// The entry every bin script goes through: --help, then the command's main. A thrown error is a
// broken runner, not a finding: it prints one line and exits 2.
const COMMANDS = {
  'e2e-run': ['./runner.mjs', 'e2e-run [--keep]   run the scenarios the change touches (E2E_ONLY=a,b names some, E2E_ALL=1 runs all)'],
  'e2e-judge': ['./judge.mjs', 'e2e-judge [run folder] [--only a,b]   have Claude judge every checkpoint screenshot'],
  'e2e-report': ['./report.mjs', 'e2e-report [run folder]   write report.html and summary.md; exit 1 unless the run is clean'],
  'e2e-select': ['./scenarios.mjs', 'e2e-select [--check]   say which scenarios a run would take, or check every scenario file and its covers'],
  'e2e-steps': ['./steps.mjs', 'e2e-steps [id ...]   one line per result: each step, and FAILED where one failed'],
  'e2e-serve': ['./serve.mjs', 'e2e-serve   serve the built app on the configured port until stopped'],
  'e2e-issues': ['./issues.mjs', 'e2e-issues [run folder] [--file]   file certain findings as GitHub issues (on CI, or with --file)'],
};

export async function start(name, argv = process.argv.slice(2)) {
  const [module, usage] = COMMANDS[name];
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log(`usage: ${usage}`);
    return;
  }
  try {
    await (await import(module)).main(argv);
  } catch (error) {
    console.error(`${name}: ${error?.message ?? error}`);
    process.exitCode = 2;
  }
}
