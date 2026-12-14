import type { MLCEngineInterface } from "@mlc-ai/web-llm";

export const DEFAULT_WEBGPU_MODEL =
  process.env.NEXT_PUBLIC_WEBGPU_DEFAULT_MODEL ?? "Qwen2.5-1.5B-Instruct-q4f16_1-MLC";

export const MAX_WEBGPU_CONTEXT_CHARS = 8500;

export function trimContextForWebGPU(
  contextText: string,
  maxChars: number = MAX_WEBGPU_CONTEXT_CHARS
): string {
  const cleaned = contextText.trim();
  if (cleaned.length <= maxChars) return cleaned;

  const blocks = cleaned.split("\n\n");
  const kept: string[] = [];
  let total = 0;

  for (const block of blocks) {
    const addLen = (kept.length > 0 ? 2 : 0) + block.length;
    if (total + addLen <= maxChars) {
      kept.push(block);
      total += addLen;
    } else {
      break;
    }
  }

  if (kept.length > 0) {
    return `${kept.join("\n\n")}\n\n[...trechos adicionais resumidos para janela WebGPU]`;
  }
  return `${cleaned.slice(0, maxChars)}\n[...]`;
}

let engineInstance: MLCEngineInterface | null = null;

export async function checkWebGPUSupport(): Promise<boolean> {
  if (typeof navigator === "undefined") return false;
  const nav = navigator as Navigator & {
    gpu?: { requestAdapter: () => Promise<unknown | null> };
  };
  if (!nav.gpu) return false;
  try {
    const adapter = await nav.gpu.requestAdapter();
    return Boolean(adapter);
  } catch {
    return false;
  }
}

export async function initWebGPUEngine(
  onProgress?: (progress: number, text: string) => void
): Promise<MLCEngineInterface> {
  if (engineInstance) return engineInstance;

  const { CreateMLCEngine } = await import("@mlc-ai/web-llm");
  engineInstance = await CreateMLCEngine(DEFAULT_WEBGPU_MODEL, {
    initProgressCallback: (report) => {
      const pct = Math.round((report.progress ?? 0) * 100);
      onProgress?.(pct, report.text ?? "Carregando modelo WebGPU...");
    },
  });
  return engineInstance;
}

export async function streamWebGPUSynthesis(
  systemPrompt: string,
  contextText: string,
  question: string,
  onToken: (partialText: string) => void
): Promise<string> {
  if (!engineInstance) {
    throw new Error("Modelo WebGPU não inicializado.");
  }

  const budgetedContext = trimContextForWebGPU(contextText);

  const stream = await engineInstance.chat.completions.create({
    stream: true,
    temperature: 0.2,
    max_tokens: 750,
    messages: [
      { role: "system", content: `${systemPrompt}\n\nFONTES AUTORIZADAS:\n${budgetedContext}` },
      { role: "user", content: question },
    ],
  });

  let full = "";
  for await (const chunk of stream) {
    const delta = chunk.choices[0]?.delta?.content ?? "";
    if (delta) {
      full += delta;
      onToken(full);
    }
  }
  return full;
}
