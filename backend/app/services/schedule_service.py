"""
Service quản lý cấu hình chu kỳ và lịch quét điểm danh AI toàn trường:
- Cấu hình khoảng tháng quét trong năm (ví dụ quét từ tháng 3 - 6, tháng 9 - 1)
- Cấu hình các ngày trong tuần (Thứ 2 - Thứ 7)
- Khung giờ ca sáng, ca chiều
- Danh sách ngày nghỉ lễ, ngày nghỉ ngoại lệ
- Cơ chế ghi đè thủ công từng ngày (quét bù hoặc nghỉ đột xuất)
"""
import json
from datetime import date, datetime
from pathlib import Path
from typing import Dict, Any, List, Tuple, Optional
from pydantic import BaseModel, Field

from config.settings import settings
from config.logging_config import logger

SCHEDULE_CONFIG_FILENAME = "schedule_calendar_config.json"

DEFAULT_HOLIDAYS = [
    {"date": "2026-01-01", "name": "Tết Dương Lịch"},
    {"date": "2026-04-30", "name": "Ngày Giải Phóng Miền Nam"},
    {"date": "2026-05-01", "name": "Ngày Quốc Tế Lao Động"},
    {"date": "2026-09-02", "name": "Ngày Quốc Khánh"},
    {"date": "2026-11-20", "name": "Ngày Nhà Giáo Việt Nam"}
]

DEFAULT_SHIFTS: List[Dict[str, Any]] = [
    {"id": "morning", "name": "Ca Sáng", "time": "06:45", "enabled": True},
    {"id": "afternoon", "name": "Ca Chiều", "time": "12:45", "enabled": True}
]

DEFAULT_SCHEDULE_CONFIG: Dict[str, Any] = {
    "auto_scan_enabled": True,
    # Danh sách tháng quét hoạt động trong năm (1-12). Mặc định quét các tháng học kỳ (bỏ qua tháng hè 7, 8)
    "active_months": [1, 2, 3, 4, 5, 6, 9, 10, 11, 12],
    # Preset kỳ học (để hiển thị trên giao diện)
    "active_presets": ["hk1", "hk2"],
    # Thứ trong tuần được quét (mon, tue, wed, thu, fri, sat)
    "schedule_days": "mon-sat",
    "scan_time_morning": "06:45",
    "morning_enabled": True,
    "scan_time_afternoon": "12:45",
    "afternoon_enabled": True,
    # Danh sách các ca quét trong ngày (có thể thêm bớt tùy ý: Sáng, Chiều, Tối, v.v.)
    "shifts": DEFAULT_SHIFTS,
    # Danh sách ngày nghỉ lễ chính thức
    "holidays": DEFAULT_HOLIDAYS,
    # Ghi đè theo ngày cụ thể (YYYY-MM-DD: {"status": "off" | "scan", "note": "..."})
    "day_overrides": {},
    # Danh sách các lịch quét đặc biệt / bổ sung do người dùng tự thêm
    "custom_schedules": []
}


class ScheduleConfigPayload(BaseModel):
    auto_scan_enabled: Optional[bool] = None
    active_months: Optional[List[int]] = None
    active_presets: Optional[List[str]] = None
    schedule_days: Optional[str] = None
    scan_time_morning: Optional[str] = None
    morning_enabled: Optional[bool] = None
    scan_time_afternoon: Optional[str] = None
    afternoon_enabled: Optional[bool] = None
    shifts: Optional[List[Dict[str, Any]]] = None
    holidays: Optional[List[Dict[str, Any]]] = None
    day_overrides: Optional[Dict[str, Any]] = None
    custom_schedules: Optional[List[Dict[str, Any]]] = None


class DayOverridePayload(BaseModel):
    date: str = Field(..., description="Ngày định dạng YYYY-MM-DD")
    status: str = Field(..., description="'scan' (quét bù) hoặc 'off' (nghỉ quét) hoặc 'default' (xóa ghi đè)")
    note: Optional[str] = ""


class CustomSchedulePayload(BaseModel):
    title: str = Field(..., description="Tên hoặc mục đích lịch quét (ví dụ: Quét bù Thứ 7, Thi học kỳ)")
    schedule_type: str = Field("scan", description="'scan' (bật quét bù/tăng cường) hoặc 'off' (nghỉ quét)")
    start_date: str = Field(..., description="Ngày bắt đầu (YYYY-MM-DD)")
    end_date: Optional[str] = Field(None, description="Ngày kết thúc (YYYY-MM-DD)")
    shifts: Optional[List[str]] = Field(["morning", "afternoon"], description="Các ca áp dụng: morning, afternoon")
    note: Optional[str] = Field("", description="Ghi chú chi tiết")


class ScheduleService:
    """Xử lý đọc/ghi cấu hình lịch quét và kiểm tra điều kiện kích hoạt."""

    def __init__(self):
        self._cache_config: Optional[Dict[str, Any]] = None

    def _get_config_path(self) -> Path:
        storage_dir = getattr(settings, "STORAGE_DIR", settings.BASE_DIR / "storage")
        storage_dir.mkdir(parents=True, exist_ok=True)
        return storage_dir / SCHEDULE_CONFIG_FILENAME

    def get_config(self) -> Dict[str, Any]:
        """Đọc cấu hình lịch quét từ file JSON, nếu chưa có thì khởi tạo mặc định."""
        path = self._get_config_path()
        config = dict(DEFAULT_SCHEDULE_CONFIG)

        if path.exists():
            try:
                content = path.read_text(encoding="utf-8")
                saved = json.loads(content)
                if isinstance(saved, dict):
                    config.update(saved)
            except Exception as e:
                logger.warning(f"Lỗi đọc file {SCHEDULE_CONFIG_FILENAME}, dùng cấu hình mặc định: {e}")
        else:
            # Đồng bộ với settings hiện tại nếu có
            config["auto_scan_enabled"] = bool(getattr(settings, "AUTO_SCAN_ENABLED", True))
            config["scan_time_morning"] = getattr(settings, "SCAN_TIME_MORNING", "06:45")
            config["scan_time_afternoon"] = getattr(settings, "SCAN_TIME_AFTERNOON", "12:45")
            config["schedule_days"] = getattr(settings, "SCHEDULE_DAYS", "mon-sat")
            config["afternoon_enabled"] = bool(getattr(settings, "AFTERNOON_SCAN_ENABLED", True))
            try:
                path.write_text(json.dumps(config, ensure_ascii=False, indent=2), encoding="utf-8")
            except Exception as e:
                logger.warning(f"Lỗi khởi tạo file cấu hình ban đầu: {e}")

        # Đảm bảo danh sách shifts luôn đầy đủ
        if "shifts" not in config or not isinstance(config.get("shifts"), list) or len(config["shifts"]) == 0:
            config["shifts"] = [
                {"id": "morning", "name": "Ca Sáng", "time": config.get("scan_time_morning", "06:45"), "enabled": bool(config.get("morning_enabled", True))},
                {"id": "afternoon", "name": "Ca Chiều", "time": config.get("scan_time_afternoon", "12:45"), "enabled": bool(config.get("afternoon_enabled", True))}
            ]

        self._cache_config = config
        return config

    def save_config(self, payload: Dict[str, Any], notify_scheduler: bool = True) -> Dict[str, Any]:
        """Lưu cấu hình ra file JSON và đồng bộ với scheduler runtime."""
        current = self.get_config()
        current.update({k: v for k, v in payload.items() if v is not None})

        # Đồng bộ shifts vào scan_time_morning và scan_time_afternoon để đảm bảo tương thích ngược
        if "shifts" in current and isinstance(current["shifts"], list):
            for s in current["shifts"]:
                s_name_lower = str(s.get("name", "")).lower()
                if "sáng" in s_name_lower or s.get("id") == "morning":
                    current["scan_time_morning"] = s.get("time", "06:45")
                    current["morning_enabled"] = bool(s.get("enabled", True))
                elif "chiều" in s_name_lower or s.get("id") == "afternoon":
                    current["scan_time_afternoon"] = s.get("time", "12:45")
                    current["afternoon_enabled"] = bool(s.get("enabled", True))

        path = self._get_config_path()
        try:
            path.write_text(json.dumps(current, ensure_ascii=False, indent=2), encoding="utf-8")
            self._cache_config = current
        except Exception as e:
            logger.error(f"Lỗi ghi cấu hình lịch trình {SCHEDULE_CONFIG_FILENAME}: {e}")
            raise

        # Đồng bộ cấu hình vào settings runtime
        try:
            if "auto_scan_enabled" in current:
                setattr(settings, "AUTO_SCAN_ENABLED", bool(current["auto_scan_enabled"]))
            if "scan_time_morning" in current:
                setattr(settings, "SCAN_TIME_MORNING", current["scan_time_morning"])
            if "scan_time_afternoon" in current:
                setattr(settings, "SCAN_TIME_AFTERNOON", current["scan_time_afternoon"])
            if "schedule_days" in current:
                setattr(settings, "SCHEDULE_DAYS", current["schedule_days"])
            if "afternoon_enabled" in current:
                setattr(settings, "AFTERNOON_SCAN_ENABLED", bool(current["afternoon_enabled"]))
        except Exception as e:
            logger.warning(f"Lỗi khi đồng bộ runtime settings: {e}")

        # Thông báo tới AttendanceScheduler để cập nhật ngay lập tức
        if notify_scheduler:
            try:
                from services.scheduler import attendance_scheduler
                attendance_scheduler.update_schedule(
                    morning_time=current.get("scan_time_morning", "06:45"),
                    afternoon_time=current.get("scan_time_afternoon", "12:45"),
                    days=current.get("schedule_days", "mon-sat"),
                    enabled=bool(current.get("auto_scan_enabled", True)),
                    afternoon_enabled=bool(current.get("afternoon_enabled", True)),
                    shifts=current.get("shifts")
                )
                logger.info("Đã đồng bộ lịch trình mới tới AttendanceScheduler.")
            except Exception as e:
                logger.warning(f"Lỗi cập nhật scheduler runtime: {e}")

        return current

    def set_day_override(self, date_str: str, status: str, note: str = "") -> Dict[str, Any]:
        """Ghi đè trạng thái quét cho một ngày cụ thể (off, scan, hoặc default để xóa)."""
        config = self.get_config()
        overrides = dict(config.get("day_overrides") or {})

        if status == "default":
            overrides.pop(date_str, None)
        else:
            overrides[date_str] = {
                "status": status,
                "note": note or ("Quét bù" if status == "scan" else "Nghỉ quét")
            }

        config["day_overrides"] = overrides
        return self.save_config(config, notify_scheduler=False)

    def add_custom_schedule(self, payload: Dict[str, Any]) -> Dict[str, Any]:
        """Thêm một lịch quét tùy chỉnh (áp dụng cho 1 ngày hoặc một khoảng ngày)."""
        import time
        from datetime import timedelta
        config = self.get_config()
        custom_schedules = list(config.get("custom_schedules") or [])
        day_overrides = dict(config.get("day_overrides") or {})

        title = str(payload.get("title") or "Lịch quét bổ sung").strip()
        stype = str(payload.get("schedule_type") or "scan").strip()
        start_date_str = str(payload.get("start_date") or "").strip()
        end_date_str = str(payload.get("end_date") or start_date_str).strip()
        shifts = payload.get("shifts") or ["morning", "afternoon"]
        note = str(payload.get("note") or "").strip()

        start_dt = datetime.strptime(start_date_str, "%Y-%m-%d").date()
        end_dt = datetime.strptime(end_date_str, "%Y-%m-%d").date()
        if end_dt < start_dt:
            end_dt = start_dt

        schedule_id = f"sch_{int(time.time())}_{start_date_str.replace('-', '')}"

        # Áp dụng ghi đè cho từng ngày trong khoảng
        cur_dt = start_dt
        affected_dates = []
        while cur_dt <= end_dt:
            d_str = cur_dt.strftime("%Y-%m-%d")
            day_overrides[d_str] = {
                "status": stype,
                "note": title + (f" ({note})" if note else ""),
                "schedule_id": schedule_id,
                "shifts": shifts
            }
            affected_dates.append(d_str)
            cur_dt += timedelta(days=1)

        new_schedule = {
            "id": schedule_id,
            "title": title,
            "schedule_type": stype,
            "start_date": start_date_str,
            "end_date": end_date_str,
            "shifts": shifts,
            "note": note,
            "affected_dates": affected_dates,
            "created_at": datetime.now().isoformat()
        }
        custom_schedules.insert(0, new_schedule)

        config["day_overrides"] = day_overrides
        config["custom_schedules"] = custom_schedules
        self.save_config(config, notify_scheduler=False)
        return new_schedule

    def delete_custom_schedule(self, schedule_id: str) -> bool:
        """Xóa lịch quét tùy chỉnh và khôi phục các ngày liên quan về mặc định."""
        config = self.get_config()
        custom_schedules = list(config.get("custom_schedules") or [])
        day_overrides = dict(config.get("day_overrides") or {})

        target = next((s for s in custom_schedules if s.get("id") == schedule_id), None)
        if not target:
            return False

        # Xóa các ngày thuộc schedule này trong day_overrides
        for d_str in target.get("affected_dates", []):
            if d_str in day_overrides:
                ov = day_overrides[d_str]
                if ov.get("schedule_id") == schedule_id:
                    day_overrides.pop(d_str, None)

        config["custom_schedules"] = [s for s in custom_schedules if s.get("id") != schedule_id]
        config["day_overrides"] = day_overrides
        self.save_config(config, notify_scheduler=False)
        return True

    def is_scan_active_for_date(self, target_date: date) -> Tuple[bool, str]:
        """
        Kiểm tra xem ngày target_date có được phép quét điểm danh hay không:
        1. Ưu tiên cao nhất: Ghi đè thủ công (day_overrides)
        2. Thứ hai: Ngày nghỉ lễ (holidays)
        3. Thứ ba: Tháng có nằm trong active_months không (ví dụ T3 - T6)
        4. Thứ tư: Thứ trong tuần có nằm trong schedule_days không
        """
        config = self.get_config()

        if not config.get("auto_scan_enabled", True):
            return False, "Tính năng tự động quét điểm danh đang TẮT"

        date_str = target_date.strftime("%Y-%m-%d")

        # 1. Ghi đè thủ công
        overrides = config.get("day_overrides") or {}
        if date_str in overrides:
            ov = overrides[date_str]
            st = ov.get("status")
            nt = ov.get("note", "")
            if st == "scan":
                return True, f"Ghi đè: Quét bù ({nt})"
            elif st in ["off", "holiday"]:
                return False, f"Ghi đè: Nghỉ quét ({nt})"

        # 2. Ngày nghỉ lễ
        holidays = config.get("holidays") or []
        for h in holidays:
            if h.get("date") == date_str:
                return False, f"Nghỉ lễ: {h.get('name', 'Ngày lễ')}"

        # 3. Khoảng tháng hoạt động (Active Months)
        active_months = config.get("active_months")
        if active_months and isinstance(active_months, list):
            if target_date.month not in active_months:
                return False, f"Tháng {target_date.month} nằm ngoài chu kỳ quét (Kỳ nghỉ/Tháng không hoạt động)"

        # 4. Thứ trong tuần
        # Python weekday: 0 = Mon, 1 = Tue, 2 = Wed, 3 = Thu, 4 = Fri, 5 = Sat, 6 = Sun
        weekday_map = {0: "mon", 1: "tue", 2: "wed", 3: "thu", 4: "fri", 5: "sat", 6: "sun"}
        target_wd = weekday_map.get(target_date.weekday(), "")

        schedule_days = config.get("schedule_days", "mon-sat").lower().strip()
        is_day_valid = False

        if schedule_days == "mon-sat":
            is_day_valid = target_date.weekday() in [0, 1, 2, 3, 4, 5]
        elif schedule_days == "mon-fri":
            is_day_valid = target_date.weekday() in [0, 1, 2, 3, 4]
        elif schedule_days in ["daily", "all", "mon-sun"]:
            is_day_valid = True
        else:
            # Dạng danh sách phân tách bằng dấu phẩy: "mon,tue,wed,thu,fri,sat"
            parts = [p.strip() for p in schedule_days.replace("-", ",").split(",") if p.strip()]
            is_day_valid = target_wd in parts

        if not is_day_valid:
            if target_date.weekday() == 6:
                return False, "Chủ Nhật: Ngày nghỉ cuối tuần"
            return False, f"Thứ {target_date.weekday() + 2} không nằm trong lịch quét hàng tuần"

        return True, "Nằm trong lịch quét hợp lệ"

    def get_month_matrix_data(self, year: int, month: int, db=None) -> Dict[str, Any]:
        """
        Tạo dữ liệu ma trận các ngày trong tháng phục vụ hiển thị lịch và trạng thái quét.
        Kết hợp thông tin phiên điểm danh thực tế từ cơ sở dữ liệu nếu có.
        """
        import calendar
        config = self.get_config()

        # Lấy các phiên điểm danh trong tháng từ DB (nếu có db session)
        sessions_by_date: Dict[str, List[Dict[str, Any]]] = {}
        if db is not None:
            try:
                from database.models import AttendanceSession
                month_prefix = f"{year}-{month:02d}-%"
                db_sessions = db.query(AttendanceSession).filter(AttendanceSession.scan_date.like(month_prefix)).all()
                for s in db_sessions:
                    d_key = s.scan_date
                    if d_key not in sessions_by_date:
                        sessions_by_date[d_key] = []
                    sessions_by_date[d_key].append({
                        "id": s.id,
                        "session_code": s.session_code,
                        "scan_time": s.scan_time,
                        "total_classes": s.total_classes,
                        "total_present": s.total_present,
                        "total_absent": s.total_absent,
                        "status": s.status
                    })
            except Exception as e:
                logger.warning(f"Lỗi truy vấn attendance_sessions cho tháng {month}/{year}: {e}")

        # Tính toán ma trận ngày
        num_days = calendar.monthrange(year, month)[1]
        days_data = []

        for d in range(1, num_days + 1):
            date_obj = date(year, month, d)
            date_str = date_obj.strftime("%Y-%m-%d")
            is_scan, reason = self.is_scan_active_for_date(date_obj)

            # Kiểm tra ngày lễ
            holiday_name = ""
            for h in (config.get("holidays") or []):
                if h.get("date") == date_str:
                    holiday_name = h.get("name", "")
                    break

            # Kiểm tra ghi đè
            override_info = (config.get("day_overrides") or {}).get(date_str)

            days_data.append({
                "date": date_str,
                "day": d,
                "day_of_week": date_obj.weekday(), # 0: Mon, ..., 6: Sun
                "is_scan_day": is_scan,
                "reason": reason,
                "holiday_name": holiday_name,
                "override": override_info,
                "sessions": sessions_by_date.get(date_str, [])
            })

        return {
            "success": True,
            "year": year,
            "month": month,
            "config": config,
            "days": days_data
        }


schedule_service = ScheduleService()
