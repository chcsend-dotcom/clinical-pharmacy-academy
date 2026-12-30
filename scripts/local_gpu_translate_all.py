"""
Resumable Local RTX 2060 GPU (Ollama qwen2.5:14b) Clinical Translation Runner
Usage:
  python scripts/local_gpu_translate_all.py --model qwen2.5:14b --target drugs-core
  python scripts/local_gpu_translate_all.py --model qwen2.5:14b --target topics [--shard cardiology]
  python scripts/local_gpu_translate_all.py --model qwen2.5:14b --target drugs-sections --shard B
"""
import argparse
import json
import re
import time
import urllib.request
from pathlib import Path

BASE = Path(__file__).resolve().parent.parent
DATA = BASE / "formulary" / "data"
OLLAMA_URL = "http://127.0.0.1:11434/api/chat"

BAD_SCRIPT_RX = re.compile(r"[\u0400-\u04ff\u0530-\u058f\uac00-\ud7af]")
CJK_RX = re.compile(r"[\u4e00-\u9fff]")

SYSTEM_PROMPT = (
    "你是台灣醫學中心資深臨床藥師與專科醫師，將英文臨床實證精準翻譯為台灣繁體中文（zh-Hant）。\n"
    "規則：1. 100% 台灣繁體中文，零簡體字、零西里爾/韓文字元；2. 所有西藥英文學名、商品名、縮寫(IV/IM/PO/SC/CrCl/eGFR/INR/TDM/DOAC/AUC/MIC)與數值單位原樣保留；"
    "3. 嚴禁遺漏否定詞(not contraindicated=並非禁忌)或改動劑量數字；4. 只輸出最終繁體中文譯文，不加前言或引號。"
)

def translate_ollama(text: str, model: str) -> str:
    payload = {
        "model": model,
        "stream": False,
        "keep_alive": "30m",
        "options": {"temperature": 0.1, "num_ctx": 2048, "num_predict": min(1024, max(128, int(len(text) * 1.4)))},
        "messages": [
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": text},
        ],
    }
    req = urllib.request.Request(
        OLLAMA_URL,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=120) as resp:
        out = json.loads(resp.read().decode("utf-8")).get("message", {}).get("content", "").strip()
    if not out or not CJK_RX.search(out) or BAD_SCRIPT_RX.search(out):
        return ""
    return out

def save_compact(fp: Path, obj):
    with open(fp, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))
    sz_mb = fp.stat().st_size / (1024 * 1024)
    if sz_mb > 20.0:
        print(f"  [WARN] {fp.name} is {sz_mb:.2f} MB (>20 MB Cloudflare safety threshold! Split shard before deploy.)")

def run_drugs_core(model: str, shard_filter: str | None):
    files = sorted((DATA / "shards").glob("atc_*.json"))
    if shard_filter:
        files = [f for f in files if f.stem == f"atc_{shard_filter}"]
    for fp in files:
        sh = json.load(open(fp, encoding="utf-8"))
        done = 0
        for rec in sh.values():
            for row in rec.get("dosing_table", []):
                if row.get("dose") and not row.get("dose_zh"):
                    z = translate_ollama(row["dose"], model)
                    if z: row["dose_zh"] = z; done += 1
            for row in rec.get("adj_table", []):
                if row.get("cond") and not row.get("cond_zh"):
                    z = translate_ollama(row["cond"], model)
                    if z: row["cond_zh"] = z; done += 1
                if row.get("action") and not row.get("action_zh"):
                    z = translate_ollama(row["action"], model)
                    if z: row["action_zh"] = z; done += 1
            for sb in rec.get("safety_bullets", []):
                if sb.get("text") and not sb.get("text_zh"):
                    z = translate_ollama(sb["text"], model)
                    if z: sb["text_zh"] = z; done += 1
            if done and done % 10 == 0:
                save_compact(fp, sh)
                print(f"  [{fp.name}] saved {done} core fields...", flush=True)
        if done:
            save_compact(fp, sh)
            print(f"[{fp.name}] DONE +{done} core fields")

def run_topics(model: str, shard_filter: str | None):
    files = sorted((DATA / "topics_shards").glob("spec_*.json"))
    if shard_filter:
        files = [f for f in files if f.stem == f"spec_{shard_filter}"]
    for fp in files:
        sh = json.load(open(fp, encoding="utf-8"))
        done = 0
        for rec in sh.values():
            for fld in ("overview", "evaluation", "management"):
                zf = f"{fld}_zh"
                if rec.get(fld) and not rec.get(zf):
                    z = translate_ollama(rec[fld][:1500], model)
                    if z: rec[zf] = z; done += 1
            if done and done % 10 == 0:
                save_compact(fp, sh)
                print(f"  [{fp.name}] saved {done} topic sections...", flush=True)
        if done:
            save_compact(fp, sh)
            print(f"[{fp.name}] DONE +{done} topic sections")

def run_drugs_sections(model: str, shard_filter: str | None):
    files = sorted((DATA / "shards").glob("atc_*.json"))
    if shard_filter:
        files = [f for f in files if f.stem == f"atc_{shard_filter}"]
    for fp in files:
        sh = json.load(open(fp, encoding="utf-8"))
        done = 0
        for rec in sh.values():
            for blks in (rec.get("sections") or {}).values():
                for blk in blks:
                    if blk.get("text") and not blk.get("text_zh"):
                        z = translate_ollama(blk["text"][:1500], model)
                        if z: blk["text_zh"] = z; done += 1
            if done and done % 10 == 0:
                save_compact(fp, sh)
                print(f"  [{fp.name}] saved {done} section blocks...", flush=True)
        if done:
            save_compact(fp, sh)
            print(f"[{fp.name}] DONE +{done} section blocks")

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", default="qwen2.5:14b")
    ap.add_argument("--target", choices=["drugs-core", "topics", "drugs-sections"], required=True)
    ap.add_argument("--shard", default=None)
    args = ap.parse_args()
    t0 = time.time()
    if args.target == "drugs-core":
        run_drugs_core(args.model, args.shard)
    elif args.target == "topics":
        run_topics(args.model, args.shard)
    elif args.target == "drugs-sections":
        run_drugs_sections(args.model, args.shard)
    print(f"Finished in {time.time() - t0:.1f}s")

if __name__ == "__main__":
    main()
