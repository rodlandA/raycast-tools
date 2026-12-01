import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import QRCode from "qrcode";
import { exec } from "./exec";
import { expandHome } from "./worktrees";

const QR_PIXELS = 512;
const CACHE_DIR = "Library/Caches/worktrees-phone-qr";
const SCRIPT = join("scripts", "phone-qr.sh");
const EXTRAS_TIMEOUT_MS = 10_000;

export const DEFAULT_FRONTEND_PORT = 3000;
const DEFAULT_BACKEND_HTTPS_PORT = 5234;

export interface PhoneQrTarget {
  port: number;
  /** The backend serves the app itself over HTTPS on `port`. */
  https: boolean;
  backendHttpsPort?: number;
}

export interface ExtraInfo {
  title: string;
  value: string;
}

export interface ExtraTarget {
  label: string;
  url: string;
  image: string;
  info: ExtraInfo[];
  warnings: string[];
}

export interface PhoneQr {
  ip: string;
  certUrl: string;
  appUrl: string;
  /** Absolute paths: Raycast 2 does not expand `~` in markdown images. */
  certImage: string;
  appImage: string;
  /** Further places to open this worktree, one per `EXTRA=<label> <url>` line. */
  extras: ExtraTarget[];
}

function linesFor(
  values: Map<string, string[]>,
  key: string,
  label: string,
): string[] {
  const prefix = `${label} `;
  return (values.get(key) ?? [])
    .filter((value) => value.startsWith(prefix))
    .map((value) => value.slice(prefix.length));
}

function parseInfo(line: string): ExtraInfo[] {
  const separator = line.indexOf(": ");
  if (separator <= 0) {
    return [];
  }
  return [
    { title: line.slice(0, separator), value: line.slice(separator + 2) },
  ];
}

function parseUrls(stdout: string): Map<string, string[]> {
  const values = new Map<string, string[]>();
  for (const line of stdout.split("\n")) {
    const separator = line.indexOf("=");
    if (separator > 0) {
      const key = line.slice(0, separator);
      const value = line.slice(separator + 1).trim();
      values.set(key, [...(values.get(key) ?? []), value]);
    }
  }
  return values;
}

function parseExtras(
  values: Map<string, string[]>,
): Omit<ExtraTarget, "image">[] {
  return (values.get("EXTRA") ?? []).flatMap((value) => {
    const match = /^(\S+) (\S+)$/.exec(value);
    if (match === null) {
      return [];
    }
    const [, label, url] = match;
    return [
      {
        label,
        url,
        info: linesFor(values, "EXTRA_INFO", label).flatMap(parseInfo),
        warnings: linesFor(values, "EXTRA_WARN", label),
      },
    ];
  });
}

async function readUrls(
  root: string,
  args: string[],
  timeoutMs?: number,
): Promise<Map<string, string[]>> {
  return parseUrls(await exec(join(root, SCRIPT), args, root, timeoutMs));
}

/** Worktree path to the labels of the extra targets its own phone-qr.sh reports. */
export async function inspectExtras(
  worktrees: string[],
): Promise<Map<string, string[]>> {
  const labels = await Promise.all(worktrees.map(runningExtras));
  return new Map(worktrees.map((worktree, i) => [worktree, labels[i]]));
}

async function runningExtras(worktree: string): Promise<string[]> {
  if (!existsSync(join(worktree, SCRIPT))) {
    return [];
  }
  try {
    return parseExtras(
      await readUrls(worktree, ["--urls"], EXTRAS_TIMEOUT_MS),
    ).map(({ label }) => label);
  } catch {
    return [];
  }
}

// Named for their content so a changed address never reuses a cached image.
async function renderQr(name: string, url: string): Promise<string> {
  const hash = createHash("sha256").update(url).digest("hex").slice(0, 16);
  const file = `${name}-${hash}.png`;
  const path = join(homedir(), CACHE_DIR, file);
  await QRCode.toFile(path, url, {
    width: QR_PIXELS,
    margin: 2,
  });
  return path;
}

// Flags only where they differ from the defaults, so a checkout whose phone-qr.sh predates them still works.
function scriptArgs({
  port,
  https,
  backendHttpsPort,
}: PhoneQrTarget): string[] {
  const args = ["--urls"];
  if (https) {
    args.push("--https");
  }
  if (
    backendHttpsPort !== undefined &&
    backendHttpsPort !== DEFAULT_BACKEND_HTTPS_PORT
  ) {
    args.push("--backend-port", String(backendHttpsPort));
  }
  args.push(String(port));
  return args;
}

// The worktree's own script knows what that worktree runs; the repository's covers one that predates it.
function scriptRoot(worktree: string, repoPath: string): string {
  return existsSync(join(worktree, SCRIPT)) ? worktree : expandHome(repoPath);
}

/**
 * Builds the phone URLs by asking the worktree's phone-qr.sh, so the
 * addresses stay defined in one place, and renders each as a PNG.
 */
export async function phoneQr(
  worktree: string,
  repoPath: string,
  target: PhoneQrTarget,
): Promise<PhoneQr> {
  const root = scriptRoot(worktree, repoPath);
  const values = await readUrls(root, scriptArgs(target));
  // The repository's script reports what the main checkout deployed, not this worktree.
  const ownExtras = root === worktree ? parseExtras(values) : [];

  const [ip] = values.get("IP") ?? [];
  const [certUrl] = values.get("CERT_URL") ?? [];
  const [appUrl] = values.get("APP_URL") ?? [];
  if (ip === undefined || certUrl === undefined || appUrl === undefined) {
    throw new Error("phone-qr.sh did not report an address");
  }

  await mkdir(join(homedir(), CACHE_DIR), { recursive: true });
  const [certImage, appImage, ...extras] = await Promise.all([
    renderQr("cert", certUrl),
    renderQr("app", appUrl),
    ...ownExtras.map(async (extra) => ({
      ...extra,
      image: await renderQr("extra", extra.url),
    })),
  ]);
  return { ip, certUrl, appUrl, certImage, appImage, extras };
}
