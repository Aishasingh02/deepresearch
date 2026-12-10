# Deep Research AI: Architecture

## 1. Overview

```
Browser (React, App Router pages)
   │  REST (JSON, Zod-validated)          ▲ SSE (events + draft deltas)
   ▼                                      │
Next.js route handlers ── auth + ownership + origin + rate-limit checks
   │
   ├─ Job runner (in-process, concurrency-limited, cancellable)
   │     └─ LangGraph workflow ──► LLMProvider    (Google Gemini API)
   │            │             └─► SearchProvider (Tavily search + extract, cached)
   │            ├─ PostgresSaver checkpoints (schema "langgraph", removed on success)
   │            └─ ResearchStore (Prisma)
   └─ PostgreSQL: users, sessions, tasks, sources, findings, reports, events, search cache
```

Key decisions:

- **Research is detached from the HTTP request.** `start` returns immediately; the
  job runs in the Node process. Closing the tab does not stop it. This needs a
  long-running Node server (`next start`), not short-lived serverless functions.
- **Progress is real.** Every progress item is an event written by the agent to
  `ResearchEvent` with a per-session sequence number. SSE replays from the
  client's last sequence, then tails live.
- **The server never fetches web pages itself.** Page content comes from Tavily,
  so retrieved or user-supplied URLs cannot be used for SSRF against this host.
- **The model never writes URLs.** It cites source ids (`[S3]`). Code validates
  the ids, renumbers them and builds the reference list from stored sources.
- **Providers are interfaces.** `LLMProvider` and `SearchProvider` are the only
  things the agent knows about.

## 2. Database schema

The source of truth is [`prisma/schema.prisma`](../prisma/schema.prisma).

| Model | Purpose | Notable constraints |
| --- | --- | --- |
| `User` | Account and research preferences | unique `email` |
| `ResearchSession` | One research run: query, mode, limits, status, plan, coverage, usage | index `(userId, createdAt)`, `(status, heartbeatAt)` |
| `ResearchTask` | One planned or follow-up search | unique `(sessionId, key)` |
| `ResearchSource` | One deduplicated web source | unique `(sessionId, urlHash)`, `(sessionId, ref)` |
| `ResearchFinding` | One claim extracted from evidence | unique `(sessionId, key)` |
| `FindingEvidence` | Which source supports a finding, with the quote | primary key `(findingId, sourceId)` |
| `ResearchReport` | Final markdown and validation results | one per session |
| `ResearchEvent` | Ordered progress log | unique `(sessionId, seq)` |
| `SearchCache` | Short-lived search responses | primary key = request hash |

All child rows cascade on session delete.

## 3. Agent workflow

```mermaid
flowchart TD
  START([START]) --> U[understand<br/>objective and aspects]
  U --> P[plan<br/>search questions]
  P --> S[search<br/>Tavily + page extraction + dedupe]
  S --> X[extract<br/>findings with verbatim quotes]
  X --> E[evaluate<br/>coverage, gaps, contradictions]
  E -->|gaps, new queries and budget left| S
  E -->|sufficient or limit reached| W[synthesize<br/>streamed draft]
  W --> V[validate<br/>citations and claim support]
  V --> F[publish<br/>save final report]
  F --> END([END])
```

The decision to continue is made in code: the model proposes follow-up queries,
but iteration, search-call, token and time limits always win, and queries that
were already run are discarded.

State holds the query, plan, tasks, sources, findings, coverage, draft, final
report and stop reason. It is checkpointed after every node, so a failed,
cancelled or interrupted run resumes from the last completed node. Usage counters
live on the session row, so limits still apply after a resume.

## 4. Folder structure

```
app/                Routes, pages, API handlers
components/         UI (components/ui = shadcn-style primitives)
lib/agent/          LangGraph workflow, budget, job runner
lib/llm/            LLM provider interface and Gemini adapter
lib/search/         Search provider interface, Tavily adapter, cache
lib/research/       Schemas, prompts, source handling, persistence
lib/citations/      Quote verification and citation validation
lib/db/             Prisma client
lib/auth/           Auth.js configuration and helpers
lib/streaming/      Event bus and SSE stream
lib/security/       URL checks, rate limits, untrusted-content handling
types/              Types shared by server and client
prisma/             Schema and migrations
tests/              Unit, workflow and end-to-end tests
```

## 5. Implementation plan

| Phase | Scope | Verified by |
| --- | --- | --- |
| 1 | Project setup, schema, migrations, auth, UI shell | type check, migration on a real PostgreSQL |
| 2 | Research input, LLM and search adapters | adapter tests against stand-in HTTP APIs |
| 3 | LangGraph planning and iterative search | workflow tests with fake providers |
| 4 | Job runner, SSE progress, source panel | end-to-end test |
| 5 | Synthesis, citation validation, persistence | unit and end-to-end tests |
| 6 | History, cancel, resume, recovery | end-to-end test |
| 7 | Security hardening, polish, README | build, lint, full test run |

## 6. Defaults chosen where the brief was open

- Auth.js v5 with email and password (JWT sessions). OAuth is left out: linking
  OAuth to unverified email accounts would allow account takeover.
- Research modes set hard limits; the optional depth (1 to 5) changes the number
  of research rounds.
- Rate limits and the job queue are in memory, so run a single app instance.
- Cost is shown only when you configure token prices; no prices are hard-coded.
