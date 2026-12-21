# Product usage data and diagnostics

This build of T3 Code sends no product usage data anywhere. The server, the web app, the desktop
app and the mobile app do not send usage events to pingdotgg's ingest service or PostHog, do not send
connection traces to Axiom, and the mobile app sends no crash reports. There is nothing to turn
off. See [ADR 0007](../adr/0007-no-upstream-services.md).

Your prompts and code still go from your machine to the provider you use (Anthropic, OpenAI, and
so on), as they must for the agent to run.

The only diagnostics that leave the server are the ones you configure below, sent to a receiver
you choose.

## Mobile app crashes

The iOS and Android apps keep startup crashes on the device. Open
**Settings > About T3 Code > Diagnostics** after a launch that succeeds to read them and copy a
report. Nothing is sent unless you paste it somewhere yourself.

## Agent feedback

Optional tool for agents to report T3 Code bugs or missing capabilities. Configure in **Platform → Labs → Agent feedback**:

- **Off** (default): Feedback tools and `t3 feedback` are disabled.
- **When I ask**: Agents file a report only when you ask, shown as an interactive approval card first.
- **Automatic**: Also files minimal automated reports (problem kind + tool/command name only—no text or conversation) when an agent hits a T3 tool failure; enables `t3 feedback` CLI reporting (up to 10/hour).

Approval cards show exact payloads (expected/actual/workaround, turn outline with no text, and optional **Include the conversation** up to 16 KB). File paths, usernames, hostnames, git remotes, and secret-like strings are scrubbed before saving, and reports use one-off random IDs. Because this build sends no usage data, reports stay on the server and the card says they were not sent. Inspect them with `t3 feedback list [--json]`.

## Export diagnostics to your own OpenTelemetry receiver

Open **Settings → Maintenance → Diagnostics** (per environment) and enter OTLP HTTP endpoints (e.g. `http://localhost:4318/v1/traces`), save, and restart the server. Use **Test** to verify connectivity.

`T3CODE_OTLP_*_URL` and standard `OTEL_EXPORTER_OTLP_*` env vars override saved settings (use `T3CODE_OTLP_HEADERS` / `T3CODE_OTLP_PROTOCOL=http/protobuf` or the standard `OTEL_EXPORTER_OTLP_*` equivalents for auth and protobuf). `T3CODE_OTEL_SDK_DISABLED` or `OTEL_SDK_DISABLED` turns all export off.
