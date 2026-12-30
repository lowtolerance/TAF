TAF 1.6.0 brings fixed-step animation, responsive JSX layouts and self-contained web exports to the stable channel. Applications can negotiate keyboard, pointer and bitmap support for each caller while keeping a working text interface. Core has no runtime dependencies.

### Install

Download Core and `SHA256SUMS`. To add the optional JSX components, download Kit 1.6.0 too. Verify the files you downloaded before installing. On Linux, from that directory, run

```sh
sha256sum --ignore-missing -c SHA256SUMS
npm install --offline --ignore-scripts ./lowtolerance-taf-1.6.0.tgz ./lowtolerance-taf-kit-1.6.0.tgz
npx --no-install taf --version
```

Omit the Kit filename for a Core-only install. Node 22.5 is the minimum. Use Node 24.22 or later for all SQLite features. Audio remains a separate, opt-in **0.3.0-dev.1** package. The ZIP includes source, examples and tests. The CycloneDX inventory covers the three distributed packages.

### Verification and limits

The runtime matches [RC6](https://github.com/lowtolerance/TAF/commit/a0e362e851d1d7cda1e0b553a5af41688c5b7a28). [Windows and Linux endurance](https://github.com/lowtolerance/TAF/actions/runs/52744408242) each ran 200 simulated callers for 5½ hours on Node 26.15.1. [Release checks](https://github.com/lowtolerance/TAF/actions/runs/52843210423) cover Node 22.5, 22.x, 24.x and 26.x on both platforms.

Short Linux benchmarks still show intermittent latency spikes. Test your workload before increasing caller capacity. Physical terminal, speaker, touch and screen-reader acceptance and independent security and licensing reviews remain open. Restrict Studio to trusted projects and verify host isolation before use.

[Upgrade and rollback](https://github.com/lowtolerance/TAF/blob/v1.6.0/docs/release.md) · [First app](https://github.com/lowtolerance/TAF/blob/v1.6.0/README.md#build-your-first-app) · [Changelog](https://github.com/lowtolerance/TAF/blob/v1.6.0/CHANGELOG.md)
