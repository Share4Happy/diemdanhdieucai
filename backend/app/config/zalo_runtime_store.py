"""Luu/doc runtime config Zalo ra file JSON de giu cau hinh qua moi lan khoi dong server."""
import json
from pathlib import Path

RUNTIME_FILE = "zalo_runtime_config.json"
_last_loaded_mtime = None

FIELDS = (
    "ENABLE_ZALO_NOTIFICATION",
    "ZALO_NOTIFICATION_TYPE",
    "ZALO_WEBHOOK_URL",
    "ZALO_OA_ACCESS_TOKEN",
    "ZALO_RECIPIENT_USER_ID",
    "ZALO_BOT_API_BASE_URL",
    "ZALO_BOT_ID",
    "ZALO_BOT_API_KEY",
    "ZALO_RECIPIENT_PHONES",
    "ZALO_RECIPIENTS_JSON",
)


def _get_zalo_path(settings) -> Path:
    target = getattr(settings, "STORAGE_DIR", settings.BASE_DIR / "storage") / RUNTIME_FILE
    if not target.exists():
        legacy = settings.BASE_DIR / "storage" / RUNTIME_FILE
        if legacy.exists():
            return legacy
    return target


def _apply_runtime_file(settings, path: Path) -> None:
    global _last_loaded_mtime
    try:
        mtime = path.stat().st_mtime
        data = json.loads(path.read_text(encoding="utf-8"))
    except (json.JSONDecodeError, OSError):
        return
    for field in FIELDS:
        value = data.get(field)
        if value in (None, ""):
            continue
        if field == "ZALO_BOT_API_BASE_URL" and isinstance(value, str) and "localhost:3000" in value:
            value = "https://sms-service.talab.io.vn/api/gateway/v1.0"
        setattr(settings, field, value if not isinstance(value, str) else value.strip())
    _last_loaded_mtime = mtime


def load_runtime_zalo(settings) -> None:
    """Ghi de cau hinh Zalo trong settings bang gia tri da luu runtime (neu co)."""
    path = _get_zalo_path(settings)
    if not path.exists():
        return
    _apply_runtime_file(settings, path)


def sync_runtime_zalo(settings) -> None:
    """Nap lai cau hinh Zalo neu file runtime thay doi (dong bo giua cac worker)."""
    path = _get_zalo_path(settings)
    if not path.exists():
        return
    try:
        mtime = path.stat().st_mtime
    except OSError:
        return
    if _last_loaded_mtime is None or mtime != _last_loaded_mtime:
        _apply_runtime_file(settings, path)


def save_runtime_zalo(settings) -> None:
    """Ghi cau hinh Zalo hien tai ra file JSON de khoi phuc sau khi khoi dong lai."""
    global _last_loaded_mtime
    path = getattr(settings, "STORAGE_DIR", settings.BASE_DIR / "storage") / RUNTIME_FILE
    payload = {
        field: getattr(settings, field)
        for field in FIELDS
        if getattr(settings, field) not in (None, "")
    }
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    try:
        _last_loaded_mtime = path.stat().st_mtime
    except OSError:
        pass