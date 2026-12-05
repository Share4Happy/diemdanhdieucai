"""Kiểm thử sao lưu và khôi phục bao gồm cả ảnh gốc, ảnh AI đã phân tích và file Excel."""
import shutil
import sqlite3
import zipfile

from config.settings import settings
from services.backup_service import BackupService


def test_backup_and_restore_includes_images_and_skips_latest(tmp_path, monkeypatch):
    storage_dir = tmp_path / "storage"
    captures_dir = storage_dir / "captures"
    annotated_dir = storage_dir / "annotated"
    reports_dir = storage_dir / "reports"
    backups_dir = storage_dir / "backups"
    tokens_dir = storage_dir / "tokens"
    db_path = tmp_path / "database" / "attendance.db"

    for d in (captures_dir / "2026-12-05" / "S1", captures_dir / "latest", annotated_dir / "2026-12-05" / "S1", reports_dir, backups_dir, tokens_dir, db_path.parent):
        d.mkdir(parents=True, exist_ok=True)

    # Tạo CSDL tối thiểu hợp lệ cho backup/restore
    conn = sqlite3.connect(str(db_path))
    conn.execute("CREATE TABLE classrooms (id INTEGER PRIMARY KEY, name TEXT)")
    conn.execute("CREATE TABLE attendance_sessions (id INTEGER PRIMARY KEY, session_code TEXT)")
    conn.execute("CREATE TABLE attendance_details (id INTEGER PRIMARY KEY, session_id INTEGER)")
    conn.execute("INSERT INTO classrooms (name) VALUES ('10A1')")
    conn.commit()
    conn.close()

    cap_img = captures_dir / "2026-12-05" / "S1" / "Lop_1.jpg"
    ann_img = annotated_dir / "2026-12-05" / "S1" / "Lop_1_result.jpg"
    latest_img = captures_dir / "latest" / "Lop_1.jpg"
    excel_file = reports_dir / "BaoCao_2026-12-05.xlsx"

    cap_img.write_bytes(b"raw-jpeg-bytes")
    ann_img.write_bytes(b"annotated-jpeg-bytes")
    latest_img.write_bytes(b"latest-cache-bytes")
    excel_file.write_bytes(b"excel-bytes")

    monkeypatch.setattr(settings, "STORAGE_DIR", storage_dir)
    monkeypatch.setattr(settings, "CAPTURES_DIR", captures_dir)
    monkeypatch.setattr(settings, "ANNOTATED_DIR", annotated_dir)
    monkeypatch.setattr(settings, "REPORTS_DIR", reports_dir)
    monkeypatch.setattr(settings, "BACKUPS_DIR", backups_dir)
    monkeypatch.setattr(settings, "TOKENS_DIR", tokens_dir)
    monkeypatch.setattr(settings, "BASE_DIR", tmp_path)

    svc = BackupService()
    svc.backups_dir = backups_dir
    svc.db_path = db_path
    monkeypatch.setattr(svc, "_upload_to_drive", lambda *_args, **_kwargs: {"success": False})

    create_res = svc.create_backup(note="test with images", include_excel=True)
    assert create_res["success"] is True
    backup_name = create_res["data"]["backup_name"]
    zip_file = backups_dir / backup_name
    assert zip_file.exists()

    with zipfile.ZipFile(zip_file, "r") as zf:
        names = set(zf.namelist())
        assert "storage/captures/2026-12-05/S1/Lop_1.jpg" in names
        assert "storage/annotated/2026-12-05/S1/Lop_1_result.jpg" in names
        assert "reports/BaoCao_2026-12-05.xlsx" in names
        assert "storage/captures/latest/Lop_1.jpg" not in names

    # Xóa sạch ảnh và báo cáo hiện tại rồi khôi phục lại từ file zip
    shutil.rmtree(captures_dir)
    shutil.rmtree(annotated_dir)
    shutil.rmtree(reports_dir)

    restore_res = svc.restore_backup(filename=backup_name)
    assert restore_res["success"] is True
    assert restore_res["restored_images"] == 2
    assert cap_img.read_bytes() == b"raw-jpeg-bytes"
    assert ann_img.read_bytes() == b"annotated-jpeg-bytes"
    assert excel_file.read_bytes() == b"excel-bytes"
