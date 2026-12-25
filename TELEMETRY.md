# projscan telemetry

Telemetry was **removed in projscan 5.2.0**.

projscan collects, queues, and transmits **zero telemetry**. There is no telemetry endpoint, no anonymous ID, no local telemetry queue, and no opt-in prompt during `projscan init`.

## Legacy CLI subcommands

To avoid breaking existing scripts or CI pipelines, the legacy subcommands remain as no-ops that exit `0` and print `telemetry was removed in this version`:

```bash
projscan telemetry
projscan telemetry status
projscan telemetry enable
projscan telemetry disable
projscan telemetry explain
```

With `--format json`, each subcommand returns a JSON payload with `"enabled": false`, `"removed": true`, and `"message": "telemetry was removed in this version"`.
