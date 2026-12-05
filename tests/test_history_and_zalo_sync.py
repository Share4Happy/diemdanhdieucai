"""Kiểm thử lọc lịch sử điểm danh theo ngày, format_storage_url và đồng bộ Zalo runtime."""
import json
import os
import time
from fastapi.testclient import TestClient

from backend.app.main import app
from backend.app.api.deps import get_current_user
from backend.app.api.routers.attendance import format_storage_url
from config import zalo_runtime_store
from config.settings import settings
from database.db_session import SessionLocal
from database.models import AttendanceDetail, AttendanceSession, Classroom, User


class FakeUser:
    id = 1
    email = "admin@truongdieucai.edu.vn"
    role = "admin"
    is_active = True


app.dependency_overrides[get_current_user] = lambda: FakeUser()
client = TestClient(app)


def test_history_endpoint_filters_by_scan_date(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "STORAGE_DIR", tmp_path)
    old_img = tmp_path / "annotated" / "2026-11-25" / "lop1.jpg"
    old_img.parent.mkdir(parents=True)
    old_img.write_bytes(b"img")

    db = SessionLocal()
    created_ids = []
    cls_id = None
    try:
        cls = db.query(Classroom).first()
        if not cls:
            cls = Classroom(code="TEST_CLS_HIST", name="Lớp Test Hist", room_number="P101", standard_count=40)
            db.add(cls)
            db.commit()
            db.refresh(cls)
            cls_id = cls.id

        s_old = AttendanceSession(
            session_code="TEST_HIST_OLD",
            scan_date="2026-11-25",
            scan_time="06:45:00",
            total_classes=1,
            total_standard=40,
            total_present=39,
            total_absent=1,
            status="COMPLETED",
        )
        s_new = AttendanceSession(
            session_code="TEST_HIST_NEW",
            scan_date="2026-12-05",
            scan_time="06:45:00",
            total_classes=1,
            total_standard=40,
            total_present=40,
            total_absent=0,
            status="COMPLETED",
        )
        db.add_all([s_old, s_new])
        db.commit()
        db.refresh(s_old)
        db.refresh(s_new)
        created_ids = [s_old.id, s_new.id]

        db.add_all([
            AttendanceDetail(
                session_id=s_old.id,
                classroom_id=cls.id,
                standard_count=40,
                present_count=39,
                absent_count=1,
                annotated_image_path=str(old_img),
            ),
            AttendanceDetail(
                session_id=s_new.id,
                classroom_id=cls.id,
                standard_count=40,
                present_count=40,
                absent_count=0,
            ),
        ])
        db.commit()

        res = client.get("/api/attendance/history?scan_date=2026-11-25")
        assert res.status_code == 200
        records = res.json()["records"]
        assert any(r["session_code"] == "TEST_HIST_OLD" for r in records)
        assert all(r["scan_date"] == "2026-11-25" for r in records)
        old_rec = next(r for r in records if r["session_code"] == "TEST_HIST_OLD")
        assert old_rec["annotated_image_path"].startswith("/storage/annotated/2026-11-25/lop1.jpg?t=")
    finally:
        if created_ids:
            db.query(AttendanceDetail).filter(AttendanceDetail.session_id.in_(created_ids)).delete(synchronize_session=False)
            db.query(AttendanceSession).filter(AttendanceSession.id.in_(created_ids)).delete(synchronize_session=False)
            db.commit()
        if cls_id is not None:
            db.query(Classroom).filter(Classroom.id == cls_id).delete(synchronize_session=False)
            db.commit()
        db.close()


def test_format_storage_url_checks_existence(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "STORAGE_DIR", tmp_path)
    existing = tmp_path / "annotated" / "2026-12-05" / "lop1.jpg"
    existing.parent.mkdir(parents=True)
    existing.write_bytes(b"img")

    assert format_storage_url(str(existing)).startswith("/storage/annotated/2026-12-05/lop1.jpg?t=")
    assert format_storage_url("D:/OldServer/storage/annotated/2026-12-05/lop1.jpg").startswith("/storage/annotated/2026-12-05/lop1.jpg?t=")
    assert format_storage_url("/storage/annotated/2026-11-01/missing.jpg") == ""


def test_sync_runtime_zalo_reloads_on_change(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "STORAGE_DIR", tmp_path)
    monkeypatch.setattr(zalo_runtime_store, "_last_loaded_mtime", None)
    orig_key = settings.ZALO_BOT_API_KEY
    try:
        runtime_file = tmp_path / zalo_runtime_store.RUNTIME_FILE
        runtime_file.write_text(json.dumps({"ZALO_BOT_API_KEY": "KEY_1"}), encoding="utf-8")
        zalo_runtime_store.sync_runtime_zalo(settings)
        assert settings.ZALO_BOT_API_KEY == "KEY_1"

        time.sleep(0.02)
        runtime_file.write_text(json.dumps({"ZALO_BOT_API_KEY": "KEY_2"}), encoding="utf-8")
        new_mtime = runtime_file.stat().st_mtime + 2
        os.utime(runtime_file, (new_mtime, new_mtime))

        zalo_runtime_store.sync_runtime_zalo(settings)
        assert settings.ZALO_BOT_API_KEY == "KEY_2"
    finally:
        settings.ZALO_BOT_API_KEY = orig_key
