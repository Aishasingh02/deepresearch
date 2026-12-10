import { authedRoute } from "@/lib/api/handler";
import { idParam } from "@/lib/api/schemas";
import { getReport } from "@/lib/research/service";

/** JSON by default; `?format=md` downloads the Markdown file. */
export const GET = authedRoute(async ({ request, userId, params }) => {
  const report = await getReport(userId, idParam.parse(params.id));
  if (new URL(request.url).searchParams.get("format") !== "md") return Response.json(report);

  const filename = report.title.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").slice(0, 60).toLowerCase() || "report";
  return new Response(`# ${report.title}\n\n${report.markdown}\n`, {
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}.md"`,
    },
  });
});
