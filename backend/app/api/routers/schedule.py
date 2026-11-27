"""
API Endpoints cho quản lý Lịch Quét Điểm Danh AI và Cấu hình Chu kỳ:
- GET  /api/schedule/config           : Lấy cấu hình lịch quét
- POST /api/schedule/config           : Lưu cấu hình lịch quét mới
- GET  /api/schedule/calendar-matrix   : Lấy dữ liệu ma trận ngày trong tháng
- POST /api/schedule/override-date    : Ghi đè trạng thái quét của một ngày
- POST /api/schedule/trigger-manual   : Kích hoạt quét thử nghiệm ngay lập tức
"""
from datetime import datetime
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.concurrency import run_in_threadpool
from sqlalchemy.orm import Session

from config.logging_config import logger
from database.db_session import get_db
from database.models import User
from backend.app.api.deps import require_admin
from services.schedule_service import (
    schedule_service,
    ScheduleConfigPayload,
    DayOverridePayload,
    CustomSchedulePayload
)

router = APIRouter(prefix="/schedule", tags=["Schedule Calendar & Configuration"])


@router.get("/config")
async def get_schedule_config():
    """Lấy cấu hình lịch quét điểm danh (khoảng tháng, ngày trong tuần, ca quét, ngày nghỉ)."""
    try:
        config = schedule_service.get_config()
        return {
            "success": True,
            "data": config
        }
    except Exception as e:
        logger.error(f"Lỗi lấy cấu hình lịch quét: {e}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Không thể đọc cấu hình lịch quét: {str(e)}"
        )


@router.post("/config")
async def update_schedule_config(
    payload: ScheduleConfigPayload,
    _admin: User = Depends(require_admin)
):
    """Cập nhật cấu hình lịch quét điểm danh (Yêu cầu quyền Quản trị viên)."""
    try:
        data_dict = payload.model_dump(exclude_unset=True)
        updated = schedule_service.save_config(data_dict, notify_scheduler=True)
        return {
            "success": True,
            "message": "Đã lưu và áp dụng cấu hình lịch quét thành công!",
            "data": updated
        }
    except Exception as e:
        logger.error(f"Lỗi lưu cấu hình lịch quét: {e}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Không thể lưu cấu hình lịch quét: {str(e)}"
        )


@router.get("/calendar-matrix")
async def get_calendar_matrix(
    year: Optional[int] = Query(None, description="Năm dương lịch (mặc định năm hiện tại)"),
    month: Optional[int] = Query(None, ge=1, le=12, description="Tháng dương lịch 1-12 (mặc định tháng hiện tại)"),
    db: Session = Depends(get_db)
):
    """Lấy dữ liệu ma trận ngày trong tháng kèm trạng thái quét và các phiên điểm danh thực tế."""
    try:
        now = datetime.now()
        target_year = year if year is not None else now.year
        target_month = month if month is not None else now.month

        data = schedule_service.get_month_matrix_data(target_year, target_month, db=db)
        return data
    except Exception as e:
        logger.error(f"Lỗi tạo ma trận lịch tháng {month}/{year}: {e}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Không thể tải dữ liệu lịch tháng: {str(e)}"
        )


@router.post("/override-date")
async def override_date_schedule(
    payload: DayOverridePayload,
    _admin: User = Depends(require_admin)
):
    """Ghi đè trạng thái quét của một ngày cụ thể (Bật quét bù hoặc Đánh dấu nghỉ quét)."""
    try:
        updated = schedule_service.set_day_override(
            date_str=payload.date,
            status=payload.status,
            note=payload.note or ""
        )
        return {
            "success": True,
            "message": f"Đã cập nhật trạng thái ngày {payload.date} thành công!",
            "day_overrides": updated.get("day_overrides", {})
        }
    except Exception as e:
        logger.error(f"Lỗi ghi đè trạng thái ngày {payload.date}: {e}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Lỗi ghi đè ngày: {str(e)}"
        )


@router.get("/custom-schedules")
async def get_custom_schedules():
    """Lấy danh sách các lịch quét bổ sung / đặc biệt đã thêm."""
    try:
        cfg = schedule_service.get_config()
        return {
            "success": True,
            "data": cfg.get("custom_schedules", [])
        }
    except Exception as e:
        logger.error(f"Lỗi lấy danh sách lịch quét đặc biệt: {e}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Lỗi lấy danh sách lịch: {str(e)}"
        )


@router.post("/custom-schedule")
async def add_custom_schedule(
    payload: CustomSchedulePayload,
    _admin: User = Depends(require_admin)
):
    """Thêm một lịch quét bổ sung mới (quét bù, ngày thi, hoạt động ngoại khóa)."""
    try:
        new_sched = schedule_service.add_custom_schedule(payload.model_dump())
        return {
            "success": True,
            "message": f"Đã thêm lịch quét '{payload.title}' thành công!",
            "data": new_sched
        }
    except Exception as e:
        logger.error(f"Lỗi thêm lịch quét đặc biệt: {e}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Lỗi thêm lịch quét: {str(e)}"
        )


@router.delete("/custom-schedule/{schedule_id}")
async def delete_custom_schedule(
    schedule_id: str,
    _admin: User = Depends(require_admin)
):
    """Xóa lịch quét bổ sung theo ID và khôi phục các ngày liên quan về mặc định."""
    try:
        ok = schedule_service.delete_custom_schedule(schedule_id)
        if not ok:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Không tìm thấy lịch quét với ID: {schedule_id}"
            )
        return {
            "success": True,
            "message": "Đã xóa lịch quét và khôi phục cài đặt mặc định!"
        }
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Lỗi xóa lịch quét {schedule_id}: {e}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Lỗi xóa lịch quét: {str(e)}"
        )


@router.post("/trigger-manual")
async def trigger_manual_scan(_admin: User = Depends(require_admin)):
    """Kích hoạt quét điểm danh tức thì từ giao diện trang Lịch."""
    try:
        from backend.app.core.attendance_engine import attendance_engine
        res = await run_in_threadpool(attendance_engine.run_daily_attendance, trigger_led=False)
        return {
            "success": True,
            "message": "Đã hoàn thành phiên điểm danh toàn trường!",
            "session_code": res.get("session_code"),
            "total_present": res.get("total_present"),
            "total_absent": res.get("total_absent")
        }
    except Exception as e:
        logger.error(f"Lỗi khi kích hoạt quét thủ công: {e}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Lỗi khi quét điểm danh: {str(e)}"
        )
