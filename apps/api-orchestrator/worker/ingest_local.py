from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path

import httpx

SUPPORTED_EXTS = {
    ".pdf",
    ".docx",
    ".txt",
    ".md",
    ".jpg",
    ".jpeg",
    ".png",
    ".webp",
    ".tiff",
    ".mp3",
    ".m4a",
    ".wav",
    ".ogg",
}


def main() -> int:
    parser = argparse.ArgumentParser(description="Oráculo Virtual — Ingestão Local em Lote")
    parser.add_argument("--folder-path", required=True, help="Caminho da pasta local a indexar")
    parser.add_argument("--folder-id", required=True, help="UUID da pasta monitorada no painel Admin")
    parser.add_argument(
        "--api-url",
        default=os.getenv("ORACULO_API_URL", "https://acervo-vivo-v2-api-oac33wychq-rj.a.run.app"),
        help="URL base da API Orquestrador",
    )
    parser.add_argument(
        "--token",
        default=os.getenv("ORACULO_ADMIN_TOKEN", ""),
        help="Bearer token de administrador (ou defina ORACULO_ADMIN_TOKEN)",
    )
    args = parser.parse_args()

    root = Path(args.folder_path).expanduser().resolve()
    if not root.is_dir():
        print(f"Erro: pasta não encontrada: {root}", file=sys.stderr)
        return 1

    token = args.token.strip()
    if not token:
        print(
            "Erro: informe --token <JWT_ADMIN> ou defina a variável de ambiente ORACULO_ADMIN_TOKEN.",
            file=sys.stderr,
        )
        return 1

    files = [
        p
        for p in sorted(root.rglob("*"))
        if p.is_file() and p.suffix.lower() in SUPPORTED_EXTS and not p.name.startswith("~$")
    ]
    if not files:
        print("Nenhum arquivo suportado encontrado na pasta informada.")
        return 0

    endpoint = f"{args.api_url.rstrip('/')}/v1/admin/drive/folders/{args.folder_id}/upload"
    headers = {"Authorization": f"Bearer {token}"}
    ok_count = 0
    err_count = 0

    print(f"Enviando {len(files)} arquivo(s) para {endpoint}...")
    with httpx.Client(timeout=180.0) as client:
        for idx, file_path in enumerate(files, start=1):
            rel = str(file_path.relative_to(root))
            try:
                with file_path.open("rb") as fh:
                    resp = client.post(
                        endpoint,
                        headers=headers,
                        files={"file": (file_path.name, fh)},
                    )
                if resp.is_success:
                    ok_count += 1
                    print(f"[{idx}/{len(files)}] OK: {rel}")
                else:
                    err_count += 1
                    print(f"[{idx}/{len(files)}] ERRO {resp.status_code}: {rel} — {resp.text[:160]}")
            except Exception as exc:
                err_count += 1
                print(f"[{idx}/{len(files)}] FALHA: {rel} — {exc}")

    print(f"Concluído: {ok_count} enviado(s), {err_count} falha(s).")
    return 0 if err_count == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())
