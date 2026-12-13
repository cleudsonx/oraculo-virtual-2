"use client";

import { useCallback, useEffect, useState } from "react";
import {
  checkWebGPUSupport,
  DEFAULT_WEBGPU_MODEL,
  initWebGPUEngine,
} from "@/lib/webgpuSynthesizer";

export function useWebGPU() {
  const [supported, setSupported] = useState(false);
  const [ready, setReady] = useState(false);
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [statusText, setStatusText] = useState<string>("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    checkWebGPUSupport().then(setSupported);
  }, []);

  const enableAndLoad = useCallback(async () => {
    if (!supported || loading || ready) return;
    setLoading(true);
    setError(null);
    try {
      await initWebGPUEngine((pct, text) => {
        setProgress(pct);
        setStatusText(text);
      });
      setReady(true);
      setProgress(100);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao carregar modelo WebGPU.");
    } finally {
      setLoading(false);
    }
  }, [loading, ready, supported]);

  return {
    supported,
    ready,
    loading,
    progress,
    statusText,
    error,
    modelName: DEFAULT_WEBGPU_MODEL,
    enableAndLoad,
  };
}
