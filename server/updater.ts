import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { getSetting, setSetting } from './db.js';

const execFileAsync = promisify(execFile);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT =
  path.basename(path.dirname(__dirname)) === 'dist'
    ? path.resolve(__dirname, '../..')
    : path.resolve(__dirname, '..');

export const DEFAULT_GITHUB_REPO = 'itsimyasi/hesabyar';

let updateInProgress = false;

export interface UpdateCheckResult {
  ok: boolean;
  repo: string;
  current_version: string;
  current_commit: string;
  latest_commit: string;
  latest_message: string;
  latest_date: string;
  update_available: boolean;
  updating: boolean;
  error?: string;
}

export function getUpdateRepo(): string {
  const custom = getSetting('github_repo').trim();
  if (custom && /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(custom)) {
    return custom;
  }
  return DEFAULT_GITHUB_REPO;
}

function readPackageVersion(): string {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(PROJECT_ROOT, 'package.json'), 'utf8')) as {
      version?: string;
    };
    return pkg.version || '1.0.0';
  } catch {
    return '1.0.0';
  }
}

async function getLocalCommitShort(): Promise<string> {
  if (fs.existsSync(path.join(PROJECT_ROOT, '.git'))) {
    try {
      const { stdout } = await execFileAsync('git', ['rev-parse', '--short', 'HEAD'], {
        cwd: PROJECT_ROOT,
        timeout: 5000,
      });
      const sha = stdout.trim();
      if (sha) return sha;
    } catch {
      // fall through
    }
  }
  return getSetting('installed_commit').trim() || 'local';
}

function buildExecEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  // CRITICAL: Remove NODE_ENV=production so npm install also installs devDependencies (vite, tsc) needed for build
  delete env.NODE_ENV;
  const isolatedNodeBin = '/opt/hesabyar/runtime/node/bin';
  if (fs.existsSync(isolatedNodeBin)) {
    env.PATH = `${isolatedNodeBin}:${env.PATH || ''}`;
  }
  return env;
}

export async function checkForGithubUpdate(): Promise<UpdateCheckResult> {
  const repo = getUpdateRepo();
  const currentVersion = readPackageVersion();
  const currentCommit = await getLocalCommitShort();

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(`https://api.github.com/repos/${repo}/commits/main`, {
      signal: controller.signal,
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'HesabYar-Updater/1.0',
      },
    });
    if (!res.ok) {
      return {
        ok: false,
        repo,
        current_version: currentVersion,
        current_commit: currentCommit,
        latest_commit: '',
        latest_message: '',
        latest_date: '',
        update_available: false,
        updating: updateInProgress,
        error: `خطا در بررسی گیت‌هاب (کد ${res.status})`,
      };
    }
    const data = (await res.json()) as {
      sha?: string;
      commit?: { message?: string; committer?: { date?: string } };
    };
    const latestCommit = (data.sha || '').slice(0, 7);
    const latestMessage = (data.commit?.message || '').split('\n')[0];
    const latestDate = data.commit?.committer?.date || '';
    const updateAvailable = Boolean(latestCommit && latestCommit !== currentCommit);

    return {
      ok: true,
      repo,
      current_version: currentVersion,
      current_commit: currentCommit,
      latest_commit: latestCommit,
      latest_message: latestMessage,
      latest_date: latestDate,
      update_available: updateAvailable,
      updating: updateInProgress,
    };
  } catch (err) {
    return {
      ok: false,
      repo,
      current_version: currentVersion,
      current_commit: currentCommit,
      latest_commit: '',
      latest_message: '',
      latest_date: '',
      update_available: false,
      updating: updateInProgress,
      error: err instanceof Error ? err.message : 'خطا در اتصال به گیت‌هاب',
    };
  } finally {
    clearTimeout(timer);
  }
}

function copySafeTree(srcDir: string, destDir: string): void {
  const skip = new Set(['.env', 'data', 'runtime', 'node_modules', '.git', 'Caddyfile']);
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    if (skip.has(entry.name)) continue;
    const srcPath = path.join(srcDir, entry.name);
    const dstPath = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      fs.mkdirSync(dstPath, { recursive: true });
      copySafeTree(srcPath, dstPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, dstPath);
    }
  }
}

export async function applyGithubUpdate(): Promise<{
  ok: boolean;
  updated_to?: string;
  restarting?: boolean;
  error?: string;
}> {
  if (updateInProgress) {
    return { ok: false, error: 'فرآیند آپدیت هم‌اکنون در حال اجراست.' };
  }

  updateInProgress = true;
  const env = buildExecEnv();
  const isWin = process.platform === 'win32';
  const npmBin = isWin ? 'npm.cmd' : 'npm';

  try {
    const check = await checkForGithubUpdate();
    if (!check.ok || !check.latest_commit) {
      return { ok: false, error: check.error || 'امکان دریافت آخرین نسخه از گیت‌هاب نیست.' };
    }

    const repo = check.repo;
    const hasGit = fs.existsSync(path.join(PROJECT_ROOT, '.git'));

    if (hasGit) {
      await execFileAsync('git', ['fetch', 'origin', 'main'], { cwd: PROJECT_ROOT, env, timeout: 60_000 });
      await execFileAsync('git', ['reset', '--hard', 'origin/main'], { cwd: PROJECT_ROOT, env, timeout: 30_000 });
    } else {
      // Download latest main tarball from GitHub (preserves .env, data/, runtime/, Caddyfile)
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hesabyar-upd-'));
      const tarFile = path.join(tmpDir, 'main.tar.gz');
      const extractDir = path.join(tmpDir, 'src');
      fs.mkdirSync(extractDir, { recursive: true });

      try {
        const res = await fetch(`https://github.com/${repo}/archive/refs/heads/main.tar.gz`, {
          headers: { 'User-Agent': 'HesabYar-Updater/1.0' },
        });
        if (!res.ok) throw new Error(`دانلود بسته آپدیت ناموفق بود (${res.status})`);
        const buf = Buffer.from(await res.arrayBuffer());
        fs.writeFileSync(tarFile, buf);

        await execFileAsync('tar', ['-xzf', tarFile, '-C', extractDir, '--strip-components=1'], {
          env,
          timeout: 60_000,
        });
        copySafeTree(extractDir, PROJECT_ROOT);
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    }

    // Install all dependencies (including devDependencies for Vite/TypeScript build)
    await execFileAsync(npmBin, ['install', '--include=dev', '--no-audit', '--no-fund'], {
      cwd: PROJECT_ROOT,
      env,
      shell: isWin,
      timeout: 180_000,
    });
    await execFileAsync(npmBin, ['run', 'build'], {
      cwd: PROJECT_ROOT,
      env,
      shell: isWin,
      timeout: 180_000,
    });

    setSetting('installed_commit', check.latest_commit);

    // Schedule clean exit so systemd (Restart=always) boots the new build cleanly
    setTimeout(() => {
      console.log(`[Updater] Restarting server on updated commit ${check.latest_commit}...`);
      process.exit(0);
    }, 1200);

    return {
      ok: true,
      updated_to: check.latest_commit,
      restarting: true,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'خطا در نصب آپدیت',
    };
  } finally {
    updateInProgress = false;
  }
}
