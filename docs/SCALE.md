# 1M-voter run

`bun run scale:1m` ([scripts/dev/million.ts](../scripts/dev/million.ts)) makes synthetic voter
lists (made-up boxes, no personal data) in the **test** database and bucket, asks for every
list's slips the way the home screen does, runs real worker processes until all slips are made,
checks the result and deletes everything. Options: `--voters`, `--per-list`, `--big`,
`--workers`, `--per-page`, `--keep`.

## Result (2026-12-02, local: 8-core laptop, 8 GB, Docker Postgres + SeaweedFS)

| | |
|---|---|
| voters | 1,000,000 |
| lists / parts | 325 / 334 (324 lists of ≤ 3,000, one of 30,000 in 10 parts) |
| workers | 7 (the `bun start` default here: 8 CPUs, 8 GB) |
| asking for a list's slips (p50 / p95) | 9 / 15 ms |
| all slips made | 195.5 s |
| throughput | 5,116 slips/s |
| slip PDFs in storage | 434 MB |
| worker peak memory | 270–333 MB each |
| home status poll, 20 lists (p50 / p95) | 204 / 1,463 ms, while all 7 workers use every CPU |
| checked | all 325 jobs done with the right number of parts; 6 sample parts have the right sheet count |

## What it means

- 1M voters take about 3½ minutes on 7 workers, and the work grows linearly with workers
  and CPUs, so a server with more cores finishes sooner.
- Each worker needs about 350 MB of memory. `bun start` sizes the pool from the container's own
  limits (cgroup CPU quota and memory limit, not the host's): CPUs − 1, or what fits after 512 MB
  for Next.js at 400 MB per worker, whichever is smaller, at most 8, at least 1. `SLIP_WORKERS`
  overrides it.
- While the workers use every CPU, the home page's progress check slows down (worst case 1.5 s).
  If that matters in production, run one fewer worker than CPUs − 1.
- Storage: about 0.45 KB per slip (434 MB per 1M). Source PDFs are extra.
- Not covered here: reading the lists (box finding runs in each user's browser, one list at a
  time) and real government PDFs (box copying was tested on them in PRs 3–4).
