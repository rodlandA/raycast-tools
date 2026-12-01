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

export const DEFAULT_FRONTEND_PORT = 3000;
const DEFAULT_BACKEND_HTTPS_PORT = 5234;

export interface PhoneQrTarget {
  port: number;
  /** The backend serves the app itself over HTTPS on `port`. */
  https: boolean;
  backendHttpsPort?: number;
}

export interface ExtraTarget {
  label: string;
  url: string;
  image: string;
}

export interface PhoneQr {
  ip: string;
  certUrl: string;
  appUrl: string;
  /** Tilde paths: Raycast markdown renders those and ignores `file://` ones. */
  certImage: string;
  appImage: string;
  /** Further places to open this worktree, one per `EXTRA=<label> <url>` line. */
  extras: ExtraTarget[];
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

async function renderExtra(value: string): Promise<ExtraTarget[]> {
  const match = /^(.+) (\S+)$/.exec(value);
  if (match === null) {
    return [];
  }
  const [, label, url] = match;
  return [{ label, url, image: await renderQr("extra", url) }];
}

// Named for their content so a changed address never reuses a cached image.
async function renderQr(name: string, url: string): Promise<string> {
  const file = `${name}-${url.replace(/\W+/g, "-")}.png`;
  await QRCode.toFile(join(homedir(), CACHE_DIR, file), url, {
    width: QR_PIXELS,
    margin: 2,
  });
  return `~/${CACHE_DIR}/${file}`;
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
  const values = parseUrls(
    await exec(join(root, SCRIPT), scriptArgs(target), root),
  );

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
    ...(values.get("EXTRA") ?? []).map(renderExtra),
  ]);
  return { ip, certUrl, appUrl, certImage, appImage, extras: extras.flat() };
}
