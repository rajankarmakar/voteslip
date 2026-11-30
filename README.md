# ভোটার স্লিপ জেনারেটর (Voter Slip Generator)

Multi-tenant Next.js app: upload voter-list PDFs, auto-crop + OCR in the browser, review, print voter slips.

- Spec: [PROJECT_SPEC.md](PROJECT_SPEC.md)
- Build plan: [docs/PLAN.md](docs/PLAN.md)
- UI designs: [design/screens/](design/screens/) (open any file in a browser; `design/ui-screens.html` is the full canvas)

## Develop

```bash
bun install --frozen-lockfile
cp .env.example .env.local   # fill in keys
bun dev
```

Checks: `bun run check` (typecheck + lint + build), `bun test`, `bun run audit`.
