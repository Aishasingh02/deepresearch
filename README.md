# Deep Research AI

A research agent built with Next.js and LangGraph. It plans an investigation,
searches the web in rounds, extracts findings backed by verbatim quotes, decides
whether it needs to search again, and writes a report whose citations are checked
against the sources it retrieved.

Design details are in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Run it

You need Node.js 22.12 or later, a [Gemini API key](https://aistudio.google.com/apikey)
and a [Tavily API key](https://app.tavily.com) (free plan, no card).

```bash
npm install
cp .env.example .env        # PowerShell: Copy-Item .env.example .env
```

Fill in `AUTH_SECRET`, `GEMINI_API_KEY` and `TAVILY_API_KEY` in `.env`, then:

```bash
npm run local
```

Open http://localhost:3000 and create an account. The command starts a local
PostgreSQL (nothing else to install), applies migrations and runs the app.
Press Ctrl+C to stop.

## Keeping costs low

- The default model is `gemini-3.1-flash-lite` with minimal thinking.
- New accounts start in **Quick** mode.
- Identical searches are reused for 24 hours, and each user can start 10 runs an hour.
- Tests use local stand-in servers and never call Gemini or Tavily.

On Gemini's free tier, Google may use what you send to improve its products, so
avoid sensitive topics there.

## Verification status

| Area | Status |
| --- | --- |
| Agent workflow, citation checks, security helpers | Tested with scripted providers |
| Gemini and Tavily adapters | Tested over HTTP against **stand-in servers** |
| App with PostgreSQL: auth, research, SSE, cancel, resume, recovery, ownership | Tested end to end with stand-in providers |
| **Live Gemini and Tavily APIs** | **Not yet tested** |

Report quality depends on the model and has not been evaluated.

## Production

```bash
npm ci
npm run db:migrate     # DATABASE_URL pointing at your PostgreSQL
npm run build
npm start
```

- **Run one long-lived Node server.** Research jobs, the queue and rate limits
  live in the process. This does not work on short-lived serverless functions, and
  running several instances needs a shared queue and rate-limit store first.
- Set `AUTH_URL` and serve over HTTPS. Have the reverse proxy set
  `X-Forwarded-For` and not buffer `/api/research/*/events`.
- Consider `ALLOW_REGISTRATION="false"` after creating your accounts: every user
  spends your API credits.

## Research modes and limits

| Mode | Rounds | Search calls | Sources | Tokens | Time budget | Claim check |
| --- | --- | --- | --- | --- | --- | --- |
| Quick | 1 | 5 | 12 | 150k | 5 min | No |
| Standard | 3 | 16 | 30 | 500k | 12 min | Yes |
| Deep | 5 | 36 | 60 | 1.5M | 25 min | Yes |

Choosing "Research rounds" overrides the round count and scales the other limits.
Research stops gathering at 70% of the token or time budget to leave room for the
report. Limits are checked between steps, so a call in flight can overshoot
slightly. Edit them in [lib/agent/limits.ts](lib/agent/limits.ts).

## How citations are kept honest

1. A finding is kept only if its quote appears in the named source's text.
2. The report writer cites source ids and may not write URLs.
3. Code removes unknown ids, invented links, images and any reference list the
   model wrote, then builds references from stored sources.
4. Quotation marks are removed from wording no source contains.
5. Figures that are uncited, or absent from the cited source, are flagged.
6. In Standard and Deep modes the model compares up to 30 cited statements with
   the source text, and failures are listed under "Verification Notes".

These checks reduce errors but cannot eliminate them. A real quote can be read out
of context, a source can be wrong, and the claim check is itself a model
judgement. Not every sentence is guaranteed to carry a citation.

## Security notes

- API keys are read only on the server.
- Every research row is scoped to its owner; other users get "not found".
- The server never fetches web pages itself (Tavily does), which avoids SSRF.
  Non-public URLs are discarded.
- Retrieved text is delimited as untrusted data, the model has no tools, and its
  output is validated. This lowers, but does not remove, prompt-injection risk: a
  hostile page can still try to bias a summary.
- Reports render without raw HTML or remote images, under a Content Security
  Policy (inline scripts are allowed, which Next.js needs without nonces).
- Accounts use email and password only. There is no email verification or
  password reset.
- `npm audit` reports advisories in build-time tooling (the Prisma CLI and
  Tailwind typography). The offered fixes are breaking downgrades; review them
  when upgrading.

## Behaviour worth knowing

- Closing the tab does not stop research. Use **Cancel**.
- After a server restart, unfinished research shows as **Interrupted** (within
  about 45 seconds) and can be resumed from the last completed step.
- Identical searches are cached for 24 hours (`SEARCH_CACHE_TTL_MINUTES`).
- Estimated cost uses the two token price variables in `.env`. It covers
  model tokens, not Tavily credits.
- `next-auth` v5 is a beta release.

## Testing

```bash
npm run typecheck
npm run lint
npm test              # unit, workflow and adapter tests; no database needed
npm run build
npm run test:e2e      # starts its own PostgreSQL and stand-in APIs
```

`node tests/e2e/run.mjs --serve` runs the built app on port 3111 with stand-in
providers, for exploring the UI without API keys. Its content is test data.

## Swapping providers

Implement [`LLMProvider`](lib/llm/types.ts) or [`SearchProvider`](lib/search/types.ts)
and return it from `lib/llm/index.ts` or `lib/search/index.ts`.
