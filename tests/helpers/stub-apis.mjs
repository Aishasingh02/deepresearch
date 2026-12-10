// Stand-ins for the Tavily and Gemini HTTP APIs, for tests only. Every page and
// answer here is invented test data; nothing in the application imports this.
import { createServer } from "node:http";

const page = (n) =>
  `Stub model ${n} reaches ${60 + n}.5% accuracy on the stub benchmark according to its authors. ` +
  "This page exists only for automated testing. ".repeat(25);

let pageCounter = 0;

function searchResults(query, max) {
  return Array.from({ length: Math.min(max, 2) }, () => {
    const n = (pageCounter++ % 8) + 1;
    return {
      url: `https://stub-site-${n}.example.com/report`,
      title: `Stub report ${n}`,
      content: `Snippet about ${query}`,
      raw_content: page(n),
      score: 0.9 - n / 100,
      published_date: "2026-01-15",
    };
  });
}

/** Gemini requests carry no schema name, so tell the calls apart by their fields. */
function schemaName(schema) {
  const has = (field) => field in schema.properties;
  if (has("informationNeeds")) return "understanding";
  if (has("sourceStrategy")) return "research_plan";
  if (has("followUpQueries")) return "coverage";
  if (has("findings")) return "findings";
  return "claim_verification";
}

function structured(name, input) {
  switch (name) {
    case "understanding":
      return {
        title: "Stub model comparison",
        objective: "Compare the stub models.",
        aspects: [
          { name: "Accuracy", description: "Benchmark results" },
          { name: "Licensing", description: "Terms of use" },
        ],
        informationNeeds: ["benchmark scores"],
        timeSensitive: true,
      };
    case "research_plan":
      return {
        sourceStrategy: "Primary sources",
        queries: [
          { query: "stub model accuracy", purpose: "Find scores", aspectId: "A1" },
          { query: "stub model license", purpose: "Find terms", aspectId: "A2" },
        ],
      };
    case "findings":
      return {
        findings: [...input.matchAll(/id="source (\d+)">[\s\S]*?(Stub model (\d+) reaches [^\n]*?its authors\.)/g)].map((m, i) => ({
          aspectId: i % 2 ? "A2" : "A1",
          claim: `Stub model ${m[3]} reaches ${60 + Number(m[3])}.5% accuracy.`,
          evidence: [{ sourceRef: Number(m[1]), quote: m[2] }],
        })),
      };
    case "coverage": {
      const secondRound = input.includes("stub follow-up");
      return {
        aspects: [
          { aspectId: "A1", status: "covered", note: "Scores found" },
          { aspectId: "A2", status: secondRound ? "covered" : "missing", note: "License details" },
        ],
        gaps: secondRound ? [] : ["License terms are thin"],
        contradictions: [],
        sufficient: secondRound,
        followUpQueries: secondRound ? [] : [{ query: "stub follow-up license terms", purpose: "Close gap", aspectId: "A2" }],
      };
    }
    default:
      return { results: [] };
  }
}

const REPORT = `## Executive Summary

Stub model 1 reaches 61.5% accuracy [S1]. Stub model 2 reaches 62.5% accuracy [S2].

## Comparison

| Model | Accuracy |
| --- | --- |
| Stub 1 | 61.5% [S1] |
| Stub 2 | 62.5% [S2] |

## Conclusion

See [an invented link](https://invented.example.net/nope) and a fake id [S99].`;

export async function startStubApis({ port = 0, delayMs = 0 } = {}) {
  let delay = delayMs;
  const requests = [];
  const failures = new Map();

  const server = createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk) => (raw += chunk));
    req.on("end", async () => {
      const body = raw ? JSON.parse(raw) : {};
      const gemini = req.url.startsWith("/v1beta/models/");
      const path = gemini ? "/gemini" : req.url;
      requests.push({ path, url: req.url, authorization: req.headers.authorization, apiKey: req.headers["x-goog-api-key"], body });

      const failure = failures.get(path);
      if (failure && failure.times > 0) {
        failure.times--;
        res.writeHead(failure.status, { "content-type": "application/json", "retry-after": "0" });
        return res.end(JSON.stringify({ error: { message: "stub failure" } }));
      }
      if (delay) await new Promise((r) => setTimeout(r, delay));

      const json = (data) => {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify(data));
      };

      if (req.url === "/search") return json({ query: body.query, results: searchResults(body.query, body.max_results) });
      if (req.url === "/extract") {
        return json({ results: body.urls.map((url) => ({ url, raw_content: page(1) })), failed_results: [] });
      }
      if (!gemini) {
        res.writeHead(404);
        return res.end();
      }

      const reply = (text, finishReason) => ({
        candidates: [{ content: { role: "model", parts: [{ text }] }, ...(finishReason ? { finishReason } : {}) }],
        usageMetadata: { promptTokenCount: 200, candidatesTokenCount: 90, thoughtsTokenCount: 10 },
      });

      if (!req.url.includes(":streamGenerateContent")) {
        const name = schemaName(body.generationConfig.responseJsonSchema);
        return json(reply(JSON.stringify(structured(name, body.contents[0].parts[0].text)), "STOP"));
      }

      res.writeHead(200, { "content-type": "text/event-stream" });
      for (let i = 0; i < REPORT.length; i += 60) {
        const last = i + 60 >= REPORT.length;
        res.write(`data: ${JSON.stringify(reply(REPORT.slice(i, i + 60), last ? "STOP" : undefined))}\r\n\r\n`);
        if (delay) await new Promise((r) => setTimeout(r, 10));
      }
      res.end();
    });
  });
  await new Promise((resolve) => server.listen(port, "127.0.0.1", resolve));
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise((resolve) => (server.closeAllConnections(), server.close(() => resolve()))),
    failNext: (path, status, times) => failures.set(path, { status, times }),
    setDelay: (ms) => (delay = ms),
    last: (path) => requests.filter((r) => r.path === path).at(-1),
    count: (path) => requests.filter((r) => r.path === path).length,
  };
}
