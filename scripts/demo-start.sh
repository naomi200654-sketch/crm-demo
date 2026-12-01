#!/bin/sh
# 示範站啟動腳本（Render / Docker / 本機模擬共用）
# 1) 只允許 data/ 或 /tmp 下的 SQLite 檔（拒絕任何其他 DB，避免誤連正式資料）
# 2) 每次啟動都刪除舊 DB、重建 schema，並以 prisma/seed.ts 產生「全新虛構資料」
# 3) 每 DEMO_RESET_HOURS 小時（預設 24；0 = 不重置）：停止 Next → 刪 DB 與上傳檔 → 重新 seed → 再啟動
#    （不在伺服器執行中原地改資料，避免 SQLite 併發鎖與半空資料庫）
# 4) PORT 由平台提供（Render 預設 10000）
set -eu
cd "$(dirname "$0")/.."
APP_ROOT="$(pwd)"
export DATABASE_URL="${DATABASE_URL:-file:${APP_ROOT}/data/demo.db}"
export DEMO_MODE="${DEMO_MODE:-true}"
export SHOW_DEMO_ACCOUNTS="${SHOW_DEMO_ACCOUNTS:-true}"
export MFA_REQUIRED=false
export CHECKPOINT_DISABLE=1
export STORAGE_DIR="${STORAGE_DIR:-${APP_ROOT}/data/storage}"
export DOC_IMPORT_ROOT="${DOC_IMPORT_ROOT:-${APP_ROOT}/data/doc-import}"

die() { echo "REFUSING: $*" >&2; exit 1; }
[ "$DEMO_MODE" = "true" ] || die "此映像僅供示範站，DEMO_MODE 必須為 true"
DB_FILE="${DATABASE_URL#file:}"; DB_FILE="${DB_FILE%%\?*}"
case "$DATABASE_URL" in file:*) ;; *) die "DATABASE_URL 必須是 file: SQLite";; esac
case "$DB_FILE" in *..*) die "DATABASE_URL 不可含 ..";; esac
case "$DB_FILE" in "${APP_ROOT}/data/"*.db|/tmp/*.db) ;; *) die "DATABASE_URL 必須是 ${APP_ROOT}/data/ 或 /tmp 下的 .db 檔";; esac
case "$DB_FILE" in *dev.db*|*sales-crm*|*backups*|*test.db*) die "DATABASE_URL 疑似正式資料庫";; esac
# 會被 rm -rf 的目錄：必須是 data/ 或 /tmp 下「至少一層」具名子目錄，不可含 . / .. 片段
check_dir() {
  d="$2"
  while [ "${d%/}" != "$d" ]; do d="${d%/}"; done
  case "$d" in *..*|*/./*|*/.|*//*) die "$1 不可含 . 、.. 或 // 片段";; esac
  case "$d" in "${APP_ROOT}/data/"?*|/tmp/?*) ;; *) die "$1 必須是 ${APP_ROOT}/data/ 或 /tmp 下的子目錄";; esac
  echo "$d"
}
STORAGE_DIR="$(check_dir STORAGE_DIR "$STORAGE_DIR")"; export STORAGE_DIR
DOC_IMPORT_ROOT="$(check_dir DOC_IMPORT_ROOT "$DOC_IMPORT_ROOT")"; export DOC_IMPORT_ROOT
if [ -z "${AUTH_SECRET:-}" ] || [ "${#AUTH_SECRET}" -lt 32 ]; then die "AUTH_SECRET 未設定或少於 32 字元"; fi

PRISMA="$APP_ROOT/node_modules/.bin/prisma"
TSX="$APP_ROOT/node_modules/.bin/tsx"
NEXT="$APP_ROOT/node_modules/next/dist/bin/next"

reseed() {
  echo "[demo] $(date '+%F %T %Z') 重建資料庫並產生虛構資料…"
  rm -f "$DB_FILE" "$DB_FILE-journal" "$DB_FILE-wal" "$DB_FILE-shm"
  rm -rf "$STORAGE_DIR"
  mkdir -p "$(dirname "$DB_FILE")" "$STORAGE_DIR" "$DOC_IMPORT_ROOT"
  "$PRISMA" db push --skip-generate >/dev/null
  "$TSX" prisma/seed.ts
}

PID=""; SLEEP_PID=""
stop_next() {
  [ -n "$PID" ] || return 0
  kill -TERM "$PID" 2>/dev/null || true
  i=0
  while kill -0 "$PID" 2>/dev/null && [ "$i" -lt 15 ]; do sleep 1; i=$((i + 1)); done
  kill -0 "$PID" 2>/dev/null && kill -KILL "$PID" 2>/dev/null || true
  wait "$PID" 2>/dev/null || true
  PID=""
}
trap '[ -n "$SLEEP_PID" ] && { kill "$SLEEP_PID" 2>/dev/null || true; }; stop_next; exit 0' TERM INT

HOURS="${DEMO_RESET_HOURS:-24}"
case "$HOURS" in ''|*[!0-9]*|0?*) HOURS=24 ;; esac   # 非數字或前導零 → 預設 24（"0" = 不重置）
CRASHES=0

while :; do
  reseed
  echo "[demo] 啟動 Next.js（port ${PORT:-10000}）"
  node "$NEXT" start -H "${HOST:-0.0.0.0}" -p "${PORT:-10000}" &
  PID=$!
  if [ "$HOURS" -eq 0 ]; then wait "$PID"; exit $?; fi
  # 分段 sleep（10 秒），讓 TERM 訊號能即時處理；Next 意外結束時重建重啟
  ELAPSED=0; REASON="reset"
  while [ "$ELAPSED" -lt $((HOURS * 3600)) ]; do
    sleep 10 & SLEEP_PID=$!; wait "$SLEEP_PID" || true; SLEEP_PID=""
    if ! kill -0 "$PID" 2>/dev/null; then REASON="crash"; break; fi
    ELAPSED=$((ELAPSED + 10))
  done
  if [ "$REASON" = "crash" ]; then
    wait "$PID" 2>/dev/null || true; PID=""
    CRASHES=$((CRASHES + 1))
    echo "[demo] Next.js 意外結束（第 ${CRASHES} 次），重建後重新啟動" >&2
    [ "$CRASHES" -ge 5 ] && die "Next.js 連續異常結束 5 次，停止（交由平台重啟）"
    sleep $((CRASHES * 5)) & SLEEP_PID=$!; wait "$SLEEP_PID" || true; SLEEP_PID=""
  else
    CRASHES=0
    echo "[demo] 定期重置（每 ${HOURS} 小時）"
    stop_next
  fi
done
