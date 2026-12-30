// Browser-export tests consume the exact bytes shipped in offline worlds.
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const script=fileURLToPath(new URL('../skills/repoquest/scripts/build.py',import.meta.url));
export const runtimeSource = execFileSync(process.env.PYTHON || (process.platform==='win32'?'python':'python3'),[script,'--print-runtime'],{encoding:'utf8'});
