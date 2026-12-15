---
name: cloudflare-gemma4-vision-rag
description: >-
  Runbook técnico para OCR multimodal de acervos arquivísticos de alta resolução (140 MP+),
  RAG estrito com `@cf/google/gemma-4-26b-a4b-it` no Cloudflare Workers AI e sincronização em
  micro-lotes sem timeout no Cloud Run. Use ao ajustar ingestão, OCR, streaming LLM ou batch sync.
---

# Cloudflare Workers AI (`Gemma 4`) + OCR Arquivístico no Cloud Run

Use este guia quando trabalhar em `apps/api-orchestrator/app/services/ingestion.py`, `app/rag/synthesizer.py`, `Dockerfile`, ou nos fluxos de sincronização em lote entre o PWA e o Cloud Run.

---

## 1. Chamadas ao Modelo `@cf/google/gemma-4-26b-a4b-it` (Workers AI)

1. **Desativar Thinking Tokens em OCR e RAG Síncrono:**
   - Sempre envie `"chat_template_kwargs": {"enable_thinking": False}` no payload para Workers AI durante transcrição de páginas ou síntese RAG em tempo real. Sem essa flag, o raciocínio interno consome o orçamento de `max_tokens`, elevando a latência (> 45s) ou truncando `content`.
2. **Parser SSE Dual (OpenAI + Legado Cloudflare):**
   - O endpoint SSE de Workers AI pode emitir chunks no formato OpenAI (`choices[0].delta.content`) ou no formato legado (`response`). O parser de streaming deve tratar ambos os campos de forma resiliente.
3. **Blindagem Anti-Alucinação em Acervo Fechado:**
   - Mantenha temperatura baixa (`0.1`), limite de saída adequado para sínteses estruturadas (`1200` tokens) e instrução explícita proibindo conhecimento prévio externo fora dos trechos recuperados.

---

## 2. Pipeline de Imagens Arquivísticas Gigantes (140 MP+) & Docker Slim

1. **Desativar Limite DecompressionBomb & Redimensionar em Memória:**
   - Digitalizações arquivísticas (ex.: *Cartas Abertas* `9924×14027`) excedem o limite padrão do Pillow. Defina `Image.MAX_IMAGE_PIXELS = None`, converta para `RGB` e execute `thumbnail((1500, 2000), Image.Resampling.LANCZOS)` em memória antes de codificar em Base64 para OCR/Visão.
   - Use OCR Vision (`@cf/google/gemma-4-26b-a4b-it` com fallback `@cf/mistralai/mistral-small-3.1-24b-instruct` e `RapidOCR` local) especialmente para manuscritos cursivos e diagramas rotacionados onde OCR tradicional produz ruído.
2. **OpenCV Headless em `python:3.12-slim`:**
   - `rapidocr-onnxruntime` instala `opencv-python` (com dependência de GUI `libxcb.so.1`), causando `ImportError` em containers slim.
   - No `Dockerfile` e `infra/Dockerfile.api`, sempre execute:
     ```dockerfile
     RUN pip install --no-cache-dir . "fastembed>=0.5.0,<1.0.0" \
         && pip uninstall -y opencv-python \
         && pip install --no-cache-dir "opencv-python-headless>=4.8.0,<6.0.0"
     ```
   - No stage `runtime`, garanta `libglib2.0-0` e `libgomp1` instalados via `apt-get`.

---

## 3. Sincronização Sem Timeout 504 no Cloud Run

1. **Micro-lotes Ponderados + OCR Paralelo:**
   - Nunca execute OCR de múltiplos PDFs grandes numa única request HTTP síncrona: timeouts (`504`) do Cloud Run perdem os headers CORS e aparecem no navegador como `Failed to fetch`.
   - Limite cada request de sync por orçamento de peso (`max_batch_weight=4`: 1 PDF pesado com `ThreadPoolExecutor(max_workers=4)` ou até 4 imagens/documentos leves) e retorne `pending_count` para auto-continuação no frontend.
2. **Deduplicação Global & Refresh de Token:**
   - Monte o mapa de MD5 (`existing_md5_by_file_id`) globalmente entre documentos já indexados para evitar loops infinitos de skip quando a mesma subpasta aparece sob múltiplas pastas raiz.
   - Em lotes longos (> 1h), combine `onIdTokenChanged` no frontend com `getFreshToken(true)` automático ao receber HTTP `401`.

---

## 4. Verificação

1. Rodar suíte de testes backend: `python -m pytest -q --tb=short` em `apps/api-orchestrator`.
2. Validar container localmente ou no Cloud Build garantindo que `from rapidocr_onnxruntime import RapidOCR` inicializa sem `libxcb.so.1`.
3. Confirmar via resposta do endpoint de sync que os headers CORS permanecem íntegros e o loop do cliente avança `indexed_count` sem `Failed to fetch` ou `401`.
