import {
  Action,
  ActionPanel,
  Color,
  Detail,
  Icon,
  Keyboard,
} from "@raycast/api";
import { usePromise } from "@raycast/utils";
import { basename } from "node:path";
import { inspectDevServers, Scheme } from "../lib/devServers";
import { errorMessage } from "../lib/exec";
import {
  DEFAULT_FRONTEND_PORT,
  ExtraTarget,
  phoneQr,
  PhoneQr,
} from "../lib/phoneQr";

const QR_WIDTH = 170;

const SELF_SERVING_NOTE: Record<Scheme, string> = {
  http: "This worktree's backend serves the app itself over plain HTTP, so there is no certificate to accept.",
  https:
    "This worktree's backend serves the app itself over HTTPS. Tap through the certificate warning the first time on each phone.",
};

interface Reading {
  qr: PhoneQr;
  port: number;
  running: boolean;
  selfServing?: Scheme;
  backend?: { worktree: string; httpsPort: number };
}

// This worktree's own backend first; any other one still gets a certificate step.
function pickBackend(
  ports: Map<string, number>,
  worktree: string,
): Reading["backend"] {
  const own = ports.get(worktree);
  if (own !== undefined) {
    return { worktree, httpsPort: own };
  }
  const [first] = ports;
  return first === undefined
    ? undefined
    : { worktree: first[0], httpsPort: first[1] };
}

async function read(worktree: string, repoPath: string): Promise<Reading> {
  const servers = await inspectDevServers();
  const running = servers.frontendPorts.get(worktree);
  const port = running ?? DEFAULT_FRONTEND_PORT;
  const selfServing = servers.selfServing.get(worktree);
  const backend = pickBackend(servers.backendHttpsPorts, worktree);
  return {
    qr: await phoneQr(worktree, repoPath, {
      port,
      https: selfServing === "https",
      backendHttpsPort: backend?.httpsPort,
    }),
    port,
    running: running !== undefined,
    selfServing,
    backend,
  };
}

function warnings({ running, port, backend }: Reading, worktree: string) {
  const lines: string[] = [];
  if (!running) {
    lines.push(
      `> ⚠️ No dev server is serving this worktree — falling back to port ${port}.`,
    );
  }
  if (backend === undefined) {
    lines.push("> ⚠️ No backend answers HTTPS, so step 1 will not load.");
  } else if (backend.worktree !== worktree) {
    lines.push(
      `> ℹ️ The backend on ${backend.httpsPort} is running from ${basename(backend.worktree)}.`,
    );
  }
  return lines.join("\n>\n");
}

const EXTRA_HTTPS_NOTE =
  "If the browser warns about the certificate, tap through it the first time on each phone.";

function extraSections(extras: ExtraTarget[]): string[] {
  return extras.flatMap(({ label, url, image, warnings }) => [
    ...warnings.map((warning) => `> ⚠️ ${warning}`),
    `## Open ${label}`,
    ...(url.startsWith("https:") ? [EXTRA_HTTPS_NOTE] : []),
    `![${label}](${image}?raycast-width=${QR_WIDTH})`,
  ]);
}

function extraRows(extras: ExtraTarget[]) {
  return extras.flatMap(({ label, url, info }) => [
    <Detail.Metadata.Separator key={`${url}-separator`} />,
    <Detail.Metadata.TagList key={`${url}-state`} title={label}>
      <Detail.Metadata.TagList.Item text="running" color={Color.Green} />
    </Detail.Metadata.TagList>,
    <Detail.Metadata.Label key={`${url}-url`} title="URL" text={url} />,
    ...info.map(({ title, value }) => (
      <Detail.Metadata.Label
        key={`${url}-${title}`}
        title={title}
        text={value}
      />
    )),
  ]);
}

function showsOnlyExtras({ running, qr }: Reading): boolean {
  return !running && qr.extras.length > 0;
}

function markdown(reading: Reading, worktree: string): string {
  const { qr, selfServing } = reading;
  const extras = extraSections(qr.extras);
  if (showsOnlyExtras(reading)) {
    return extras.join("\n\n");
  }
  if (selfServing !== undefined) {
    return [
      SELF_SERVING_NOTE[selfServing],
      "## Open the app",
      `![App](${qr.appImage}?raycast-width=${QR_WIDTH})`,
      ...extras,
    ].join("\n\n");
  }
  return [
    warnings(reading, worktree),
    "## Step 1 — accept the certificate",
    "Once per phone, and again on each new network unless this Mac is on a tailnet. Tap through the warning until the API documentation loads.",
    `![Certificate](${qr.certImage}?raycast-width=${QR_WIDTH})`,
    "## Step 2 — open the app",
    `![App](${qr.appImage}?raycast-width=${QR_WIDTH})`,
    ...extras,
  ]
    .filter((block) => block.length > 0)
    .join("\n\n");
}

function metadata(reading: Reading, name: string) {
  const { qr, running, port, selfServing } = reading;
  if (showsOnlyExtras(reading)) {
    return (
      <Detail.Metadata>
        <Detail.Metadata.Label title="Worktree" text={name} />
        {extraRows(qr.extras)}
      </Detail.Metadata>
    );
  }
  return (
    <Detail.Metadata>
      <Detail.Metadata.Label title="Worktree" text={name} />
      <Detail.Metadata.TagList title="Frontend">
        <Detail.Metadata.TagList.Item
          text={running ? `:${port}` : `:${port} (not running)`}
          color={running ? Color.Green : Color.Orange}
        />
      </Detail.Metadata.TagList>
      <Detail.Metadata.Label title="Address" text={qr.ip} />
      <Detail.Metadata.Separator />
      {selfServing === undefined && (
        <Detail.Metadata.Label title="Certificate" text={qr.certUrl} />
      )}
      <Detail.Metadata.Label title="App" text={qr.appUrl} />
      {extraRows(qr.extras)}
    </Detail.Metadata>
  );
}

function copyActions(reading: Reading) {
  const { qr, selfServing } = reading;
  const extras = qr.extras.map(({ label, url }) => ({
    title: `Copy ${label} URL`,
    content: url,
  }));
  const own = [{ title: "Copy App URL", content: qr.appUrl }];
  if (selfServing === undefined) {
    own.push({ title: "Copy Certificate URL", content: qr.certUrl });
  }
  const actions = showsOnlyExtras(reading) ? extras : [...own, ...extras];
  return actions.map(({ title, content }, i) => (
    <Action.CopyToClipboard
      key={title}
      title={title}
      content={content}
      shortcut={i === 0 ? Keyboard.Shortcut.Common.Copy : undefined}
    />
  ));
}

export function PhoneQrDetail({
  worktree,
  name,
  repoPath,
}: {
  worktree: string;
  name: string;
  repoPath: string;
}) {
  const { data, isLoading, error, revalidate } = usePromise(read, [
    worktree,
    repoPath,
  ]);

  if (error !== undefined) {
    return (
      <Detail
        navigationTitle={name}
        markdown={`## Could not build the QR codes\n\n${errorMessage(error)}`}
      />
    );
  }

  return (
    <Detail
      isLoading={isLoading}
      navigationTitle={name}
      markdown={data === undefined ? "" : markdown(data, worktree)}
      metadata={data === undefined ? undefined : metadata(data, name)}
      actions={
        <ActionPanel>
          <Action
            title="Refresh"
            icon={Icon.ArrowClockwise}
            shortcut={Keyboard.Shortcut.Common.Refresh}
            onAction={revalidate}
          />
          {data !== undefined && copyActions(data)}
        </ActionPanel>
      }
    />
  );
}
