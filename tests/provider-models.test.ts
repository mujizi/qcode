import { afterEach, describe, expect, it, vi } from "vitest";
import { listProviderModels, testProviderConnection } from "../src/main/provider-models";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("provider model catalog", () => {
  it("uses a local fallback until a provider key is configured", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const response = await listProviderModels("deepseek", { baseUrl: "https://api.deepseek.com/v1", apiVersion: "" }, null);

    expect(response.source).toBe("fallback");
    expect(response.data.map((model) => model.model)).toEqual(["deepseek-chat"]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("uses Azure headers and normalizes its remote model catalog", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      data: [
        { id: "zeta", owned_by: "azure" },
        { id: "alpha", display_name: "Alpha" }
      ]
    }), { status: 200, headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);

    const response = await listProviderModels(
      "azure-openai",
      { baseUrl: "https://example.openai.azure.com/openai/v1", apiVersion: "2025-04-01-preview" },
      "secret"
    );

    expect(response).toMatchObject({
      source: "remote",
      warning: null,
      data: [
        { model: "gpt-5.6-sol", displayName: "gpt-5.6-sol", provider: "azure-openai" },
        { model: "alpha", displayName: "Alpha", provider: "azure-openai" },
        { model: "zeta", displayName: "zeta", provider: "azure-openai" }
      ]
    });
    const [url, init] = fetchMock.mock.calls[0] as [URL, RequestInit];
    expect(url.toString()).toBe("https://example.openai.azure.com/openai/v1/models?api-version=2025-04-01-preview");
    expect(new Headers(init.headers).get("api-key")).toBe("secret");
    expect(new Headers(init.headers).has("authorization")).toBe(false);
  });

  it("keeps the provider default when a remote catalog omits it", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({
      data: [{ id: "anthropic/claude-sonnet-4", name: "Claude Sonnet 4" }]
    }), { status: 200, headers: { "content-type": "application/json" } })));

    const response = await listProviderModels("openrouter", { baseUrl: "https://openrouter.ai/api/v1", apiVersion: "" }, null);

    expect(response.source).toBe("remote");
    expect(response.data.map((model) => model.model)).toEqual([
      "openai/gpt-5.6-luna",
      "anthropic/claude-sonnet-4"
    ]);
  });

  it("reports real catalog latency and model count when testing a connection", async () => {
    vi.spyOn(performance, "now").mockReturnValueOnce(100).mockReturnValueOnce(142);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({
      data: [{ id: "deepseek-chat" }, { id: "deepseek-reasoner" }]
    }), { status: 200, headers: { "content-type": "application/json" } })));

    const response = await testProviderConnection(
      "deepseek",
      { baseUrl: "https://api.deepseek.com/v1", apiVersion: "" },
      "secret"
    );

    expect(response).toEqual({
      ok: true,
      latencyMs: 42,
      modelCount: 2,
      message: "连接成功"
    });
  });

  it("returns a timed connection error without hiding a missing API key", async () => {
    vi.spyOn(performance, "now").mockReturnValueOnce(200).mockReturnValueOnce(207);
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const response = await testProviderConnection(
      "qwen",
      { baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1", apiVersion: "" },
      null
    );

    expect(response).toEqual({
      ok: false,
      latencyMs: 7,
      modelCount: 0,
      message: "请先配置 API Key"
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
