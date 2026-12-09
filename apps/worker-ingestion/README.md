# Worker de ingestão local

O worker processa documentos no computador do operador. PDF/DOCX/MD/TXT são extraídos localmente; áudio usa Faster-Whisper em CPU; embeddings usam FastEmbed ONNX em CPU. Nenhuma API de IA paga é chamada.

## Instalação

Na pasta `apps/worker-ingestion`, instale o worker e os recursos necessários:

```powershell
python -m pip install -e ".[all]"
python -m spacy download pt_core_news_md
```

O modelo FastEmbed e o modelo Faster-Whisper selecionado são baixados para o cache local na primeira execução. PaddleOCR também baixa seus modelos quando OCR for necessário. Para instalar somente partes do pipeline, use os extras `audio`, `drive` e `ocr`.

Configure as variáveis de banco e R2 no arquivo `apps/api-orchestrator/.env` (veja `.env.example`). O schema PostgreSQL deve estar migrado antes da ingestão.

## Ingestão local

Com o diretório `apps/worker-ingestion` como diretório atual:

```powershell
python -m worker.ingest_local --folder-path .\meu-drive --folder-id 00000000-0000-0000-0000-000000000001
```

Os IDs de arquivos locais são determinísticos (`local:<sha256 do caminho relativo>`). Conteúdo duplicado na mesma pasta é ignorado por hash. PDFs e áudios são espelhados no bucket R2 configurado.

## Sincronização do Google Drive

Cadastre a pasta em `drive_folders` e configure `GOOGLE_DRIVE_CREDENTIALS_JSON_B64` com uma service account autorizada. Na primeira execução, o worker indexa o conteúdo existente, registra um token de mudanças antes da varredura e processa alterações concorrentes; execuções seguintes usam `changes.list` incrementalmente:

```powershell
python -m worker.ingest_local --drive-sync --folder-id <uuid-da-drive_folders>
```

A sincronização usa `changes.list`, ignora arquivos com `md5Checksum` já indexado, atualiza exclusões e, se `mirror_drive_acl` estiver ativo, sincroniza e-mails de `permissions.list`.
