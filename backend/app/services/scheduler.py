
import functools
from datetime import datetime
from typing import Optional, List, Dict, Any
from apscheduler.schedulers.background import BackgroundScheduler
from apscheduler.triggers.cron import CronTrigger
from config.settings import settings
from config.logging_config import logger
from backend.app.core.attendance_engine import attendance_engine
from backend.app.core.timezone_utils import get_app_timezone

class AttendanceScheduler:
    """
    Tiến trình chạy ngầm (Cronjob / Task Scheduler):
    Tự động kích hoạt chu trình điểm danh theo múi giờ Việt Nam (GMT+7) bất kể VPS ở nước nào.
    """

    def __init__(self):
        tz = get_app_timezone()
        self.scheduler = BackgroundScheduler(timezone=tz)
        self.is_running = False

    def start(self):
        if self.is_running:
            return

        # Nạp cấu hình từ schedule_service
        try:
            from services.schedule_service import schedule_service
            cfg = schedule_service.get_config()
            days = cfg.get("schedule_days", getattr(settings, "SCHEDULE_DAYS", "mon-sat"))
            m_time = cfg.get("scan_time_morning", getattr(settings, "SCAN_TIME_MORNING", "06:45"))
            a_time = cfg.get("scan_time_afternoon", getattr(settings, "SCAN_TIME_AFTERNOON", "12:45"))
            is_enabled = cfg.get("auto_scan_enabled", getattr(settings, "AUTO_SCAN_ENABLED", True))
            afternoon_enabled = cfg.get("afternoon_enabled", getattr(settings, "AFTERNOON_SCAN_ENABLED", True))
            shifts = cfg.get("shifts")
        except Exception as e:
            logger.warning(f"Không thể đọc cấu hình từ schedule_service, fallback settings: {e}")
            days = getattr(settings, "SCHEDULE_DAYS", "mon-sat")
            m_time = getattr(settings, "SCAN_TIME_MORNING", "06:45")
            a_time = getattr(settings, "SCAN_TIME_AFTERNOON", "12:45")
            is_enabled = getattr(settings, "AUTO_SCAN_ENABLED", True)
            afternoon_enabled = getattr(settings, "AFTERNOON_SCAN_ENABLED", True)
            shifts = None

        self.scheduler.start()
        self.is_running = True
        logger.info("Đã khởi động bộ lập lịch điểm danh tự động.")
        self.update_schedule(
            morning_time=m_time,
            afternoon_time=a_time,
            days=days,
            enabled=is_enabled,
            afternoon_enabled=afternoon_enabled,
            shifts=shifts
        )

        # Lập lịch tự động sao lưu dữ liệu toàn hệ thống và Google Drive
        b_time = getattr(settings, "AUTO_BACKUP_TIME", "23:00")
        b_enabled = getattr(settings, "AUTO_BACKUP_ENABLED", True)
        self.update_backup_schedule(backup_time=b_time, enabled=b_enabled)

    def run_scheduled_job(self, shift: str = "morning"):
        logger.info(f"=== [CRON] TỰ ĐỘNG KÍCH HOẠT CHU TRÌNH ĐIỂM DANH ({shift.upper()}) ===")
        try:
            from services.schedule_service import schedule_service
            tz = get_app_timezone()
            now_dt = datetime.now(tz)
            is_active, reason = schedule_service.is_scan_active_for_date(now_dt.date())
            if not is_active:
                logger.info(f"[CRON] Hôm nay {now_dt.strftime('%d/%m/%Y')} KHÔNG quét điểm danh ({reason}). Bỏ qua tác vụ.")
                return

            res = attendance_engine.run_daily_attendance(trigger_led=False)
            logger.info(f"Hoàn thành tác vụ lập lịch ({shift}): {res.get('session_code')}")
        except Exception as e:
            logger.error(f"Lỗi khi thực thi tác vụ lập lịch ({shift}): {e}")

    def run_daily_backup_job(self):
        """Tác vụ tự động sao lưu dữ liệu và cấu hình hàng đêm (23:00 hàng ngày)."""
        logger.info("=== [CRON] TỰ ĐỘNG SAO LƯU DỮ LIỆU HỆ THỐNG ===")
        try:
            from services.backup_service import backup_service
            res = backup_service.create_backup(note="Tự động sao lưu định kỳ hàng ngày (23:00)", backup_type="AUTO_DAILY")
            backup_service.cleanup_old_backups(keep_count=15)
            logger.info(f"Hoàn thành tự động sao lưu: {res.get('message')}")
        except Exception as e:
            logger.error(f"Lỗi khi thực thi tự động sao lưu: {e}")

    def trigger_now(self):
        """Kích hoạt chạy ngay lập tức (phục vụ kiểm thử hoặc bấm thủ công từ Dashboard)."""
        logger.info("Người dùng kích hoạt chạy điểm danh thủ công...")
        return attendance_engine.run_daily_attendance(trigger_led=False)

    def update_schedule(
        self,
        morning_time: str = "06:45",
        afternoon_time: str = "12:45",
        days: str = "mon-sat",
        enabled: bool = True,
        afternoon_enabled: bool = True,
        shifts: Optional[list] = None
    ):
        """Cập nhật giờ quét tự động và ngày chạy theo cấu hình điều chỉnh (hỗ trợ nhiều ca quét động)."""
        if not self.is_running:
            return

        # 1. Hủy bỏ toàn bộ các job quét cũ
        for j in self.scheduler.get_jobs():
            if j.id.startswith("attendance_shift_") or j.id in ["daily_attendance_job", "afternoon_attendance_job"]:
                try:
                    self.scheduler.remove_job(j.id)
                except Exception:
                    pass

        if not enabled:
            logger.info("Đã tạm dừng các tác vụ quét tự động theo lịch.")
            return

        tz = get_app_timezone()
        schedule_days = days or getattr(settings, "SCHEDULE_DAYS", "mon-sat")

        # 2. Nếu có danh sách shifts tùy chỉnh
        if shifts and isinstance(shifts, list) and len(shifts) > 0:
            scheduled_count = 0
            for s in shifts:
                if not s.get("enabled", True):
                    continue
                s_id = str(s.get("id") or f"shift_{s.get('time', '06:45').replace(':', '')}")
                s_name = str(s.get("name") or "Ca Quét")
                s_time = str(s.get("time") or "06:45")
                try:
                    parts = s_time.split(":")
                    h, m = int(parts[0]), int(parts[1])
                    trigger = CronTrigger(hour=h, minute=m, day_of_week=schedule_days, timezone=tz)
                    job_id = f"attendance_shift_{s_id}"
                    self.scheduler.add_job(
                        func=functools.partial(self.run_scheduled_job, s_name),
                        trigger=trigger,
                        id=job_id,
                        name=f"Quét Điểm Danh {s_name}",
                        replace_existing=True
                    )
                    scheduled_count += 1
                    logger.info(f"Đã lập lịch quét {s_name}: {h:02d}:{m:02d} ({schedule_days}) [Timezone: {tz.key}]")
                except Exception as e:
                    logger.warning(f"Lỗi lập lịch cho ca {s_name} ({s_time}): {e}")
            logger.info(f"Đã cập nhật {scheduled_count} ca quét tự động trong ngày.")
            return

        # 3. Fallback cho 2 ca mặc định nếu không có danh sách shifts
        # Ca sáng
        try:
            m_parts = (morning_time or "06:45").split(":")
            m_h, m_m = int(m_parts[0]), int(m_parts[1])
            trigger_m = CronTrigger(hour=m_h, minute=m_m, day_of_week=schedule_days, timezone=tz)
            self.scheduler.add_job(
                func=functools.partial(self.run_scheduled_job, "morning"),
                trigger=trigger_m,
                id="daily_attendance_job",
                name="Quét Điểm Danh Ca Sáng",
                replace_existing=True
            )
            logger.info(f"Đã cập nhật lịch quét ca sáng: {m_h:02d}:{m_m:02d} ({schedule_days}) [Timezone: {tz.key}]")
        except Exception as e:
            logger.warning(f"Lỗi cập nhật lịch ca sáng: {e}")

        # Ca chiều
        if not afternoon_enabled:
            try:
                self.scheduler.remove_job("afternoon_attendance_job")
            except Exception:
                pass
            logger.info("Đã tắt tác vụ quét ca chiều.")
        else:
            try:
                a_parts = (afternoon_time or "12:45").split(":")
                a_h, a_m = int(a_parts[0]), int(a_parts[1])
                trigger_a = CronTrigger(hour=a_h, minute=a_m, day_of_week=schedule_days, timezone=tz)
                self.scheduler.add_job(
                    func=functools.partial(self.run_scheduled_job, "afternoon"),
                    trigger=trigger_a,
                    id="afternoon_attendance_job",
                    name="Quét Điểm Danh Ca Chiều",
                    replace_existing=True
                )
                logger.info(f"Đã cập nhật lịch quét ca chiều: {a_h:02d}:{a_m:02d} ({schedule_days}) [Timezone: {tz.key}]")
            except Exception as e:
                logger.warning(f"Lỗi cập nhật lịch ca chiều: {e}")

    def update_backup_schedule(self, backup_time: str = "23:00", enabled: bool = True):
        """Cập nhật giờ tự động sao lưu dữ liệu toàn hệ thống và đồng bộ Google Drive."""
        if not self.is_running:
            return

        if not enabled:
            try:
                self.scheduler.remove_job("daily_system_backup_job")
                logger.info("Đã tạm dừng tiến trình tự động sao lưu định kỳ.")
            except Exception:
                pass
            return

        try:
            tz = get_app_timezone()
            b_parts = (backup_time or "23:00").split(":")
            b_h, b_m = int(b_parts[0]), int(b_parts[1])
            trigger_backup = CronTrigger(hour=b_h, minute=b_m, timezone=tz)
            self.scheduler.add_job(
                func=self.run_daily_backup_job,
                trigger=trigger_backup,
                id="daily_system_backup_job",
                name="Tự Động Sao Lưu Dữ Liệu Hàng Ngày",
                replace_existing=True
            )
            logger.info(f"Đã cập nhật lịch tự động sao lưu hệ thống: {b_h:02d}:{b_m:02d} [Timezone: {tz.key}].")
        except Exception as e:
            logger.warning(f"Lỗi cập nhật lịch sao lưu tự động: {e}")

    def shutdown(self):
        if self.is_running:
            self.scheduler.shutdown()
            self.is_running = False
            logger.info("Đã dừng bộ lập lịch.")

attendance_scheduler = AttendanceScheduler()
