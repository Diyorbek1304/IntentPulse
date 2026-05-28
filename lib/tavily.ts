import { tavily } from "@tavily/core";

export interface TavilyResult {
  title: string;
  url: string;
  snippet: string;
}

export async function groundCategory(
  category: string
): Promise<TavilyResult[]> {
  const apiKey = process.env.NEXT_PUBLIC_TAVILY_API_KEY;
  if (!apiKey) {
    throw new Error("NEXT_PUBLIC_TAVILY_API_KEY is not set");
  }

  const client = tavily({ apiKey });
  const query = `${category} advertising trends CPM benchmarks 2025`;

  const response = await client.search(query, {
    maxResults: 3,
    searchDepth: "basic",
  });

  return (response.results ?? []).slice(0, 3).map((r) => ({
    title: r.title,
    url: r.url,
    snippet: r.content,
  }));
}
