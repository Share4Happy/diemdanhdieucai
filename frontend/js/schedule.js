/**
 * =========================================================================
 * SCHEDULE CONTROLLER - Hệ Thống Lịch Quét Điểm Danh AI (THPT Điều Cải)
 * Quản lý trực quan hóa lịch quét và cấu hình chu kỳ tháng trong năm
 * =========================================================================
 */

function escapeHtml(value) {
    if (value === null || value === undefined) return '';
    return String(value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

class ScheduleController {
    constructor() {
        const today = new Date();
        this.currentYear = today.getFullYear();
        this.currentMonth = today.getMonth() + 1; // 1-12
        this.selectedDate = this.formatDate(today);

        this.config = {
            auto_scan_enabled: true,
            active_months: [1, 2, 3, 4, 5, 6, 9, 10, 11, 12],
            schedule_days: "mon-sat",
            shifts: [
                { id: "morning", name: "Ca Sáng", time: "06:45", enabled: true },
                { id: "afternoon", name: "Ca Chiều", time: "12:45", enabled: true }
            ],
            scan_time_morning: "06:45",
            morning_enabled: true,
            scan_time_afternoon: "12:45",
            afternoon_enabled: true,
            holidays: [],
            day_overrides: {}
        };

        this.matrixData = null;
        this.isLoading = false;

        this.init();
    }

    formatDate(dateObj) {
        const y = dateObj.getFullYear();
        const m = String(dateObj.getMonth() + 1).padStart(2, '0');
        const d = String(dateObj.getDate()).padStart(2, '0');
        return `${y}-${m}-${d}`;
    }

    async init() {
        this.bindEvents();
        await this.loadConfig();
        await this.loadMonthData(this.currentYear, this.currentMonth);
    }

    bindEvents() {
        // Nút chuyển tháng trước / sau
        document.getElementById('prevMonthBtn')?.addEventListener('click', () => this.navigateMonth(-1));
        document.getElementById('nextMonthBtn')?.addEventListener('click', () => this.navigateMonth(1));

        // Nút quay về Hôm nay
        document.getElementById('btnGoToday')?.addEventListener('click', () => {
            const now = new Date();
            this.currentYear = now.getFullYear();
            this.currentMonth = now.getMonth() + 1;
            this.selectedDate = this.formatDate(now);
            this.loadMonthData(this.currentYear, this.currentMonth);
        });

        // Dropdown chọn nhanh tháng / năm
        document.getElementById('selectMonth')?.addEventListener('change', (e) => {
            this.currentMonth = parseInt(e.target.value, 10);
            this.loadMonthData(this.currentYear, this.currentMonth);
        });

        document.getElementById('selectYear')?.addEventListener('change', (e) => {
            this.currentYear = parseInt(e.target.value, 10);
            this.loadMonthData(this.currentYear, this.currentMonth);
        });

        // Nút làm mới
        document.getElementById('btnRefreshSchedule')?.addEventListener('click', async () => {
            await this.loadConfig();
            await this.loadMonthData(this.currentYear, this.currentMonth);
            if (typeof showSuccess === 'function') {
                showSuccess('Đã làm mới dữ liệu lịch quét!', 'Thành Công', 1500);
            }
        });

        // Switch tự động quét
        document.getElementById('switchAutoScanEnabled')?.addEventListener('change', (e) => {
            this.config.auto_scan_enabled = e.target.checked;
            this.updateSwitchUI();
        });

        // Presets chu kỳ tháng (Học kỳ 1, Học kỳ 2, Cả năm)
        document.querySelectorAll('.preset-chip-btn').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const preset = btn.getAttribute('data-preset');
                this.applyPreset(preset);
            });
        });

        // 12 Nút tháng (Month Chips)
        document.querySelectorAll('#monthChipsGrid .month-chip').forEach(chip => {
            chip.addEventListener('click', () => {
                const monthNum = parseInt(chip.getAttribute('data-month'), 10);
                this.toggleMonth(monthNum);
            });
        });

        // Nút chọn tất cả tháng
        document.getElementById('btnToggleAllMonths')?.addEventListener('click', () => {
            if (this.config.active_months.length === 12) {
                this.config.active_months = [];
                this.config.active_presets = [];
            } else {
                this.config.active_months = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
                this.config.active_presets = ['all_year'];
            }
            this.renderMonthChipsUI();
            this.syncPresetButtonsUI();
        });

        // Nút thứ trong tuần (T2 - CN)
        document.querySelectorAll('#weekdayChipsGrid .weekday-chip').forEach(chip => {
            chip.addEventListener('click', () => {
                const dayCode = chip.getAttribute('data-day');
                this.toggleWeekday(dayCode);
            });
        });

        // Nút Thêm Ca Quét Hàng Ngày
        document.getElementById('btnAddShiftBtn')?.addEventListener('click', () => this.addNewShift());

        // Nút Lưu Cấu Hình
        document.getElementById('btnSaveSchedule')?.addEventListener('click', () => this.saveConfig());

        // Nút Ghi Đè Ngày: Nghỉ quét
        document.getElementById('btnOverrideHoliday')?.addEventListener('click', () => this.overrideCurrentDay('off'));

        // Nút Ghi Đè Ngày: Quét bù
        document.getElementById('btnOverrideScan')?.addEventListener('click', () => this.overrideCurrentDay('scan'));

        // Nút Khôi Phục Mặc Định Ghi Đè
        document.getElementById('btnResetOverride')?.addEventListener('click', () => this.overrideCurrentDay('default'));

        // Nút Quét Thử Nghiệm Ngay
        document.getElementById('btnTriggerManualScan')?.addEventListener('click', () => this.triggerManualScan());

        // Nút Mở Modal Thêm Lịch Quét (ở Banner hoặc ở Card ngày)
        document.getElementById('btnOpenAddScheduleModal')?.addEventListener('click', () => this.openAddScheduleModal());
        document.getElementById('btnOpenAddScheduleForDay')?.addEventListener('click', () => this.openAddScheduleModal(this.selectedDate));

        // Nút Đóng Modal
        document.getElementById('btnCloseAddScheduleModal')?.addEventListener('click', () => this.closeAddScheduleModal());
        document.getElementById('btnCancelAddSchedule')?.addEventListener('click', () => this.closeAddScheduleModal());
        document.getElementById('addScheduleModal')?.addEventListener('click', (e) => {
            if (e.target.id === 'addScheduleModal') this.closeAddScheduleModal();
        });

        // Toggle loại lịch trong modal (Bật quét vs Nghỉ quét)
        document.getElementById('typePillScan')?.addEventListener('click', () => this.setScheduleType('scan'));
        document.getElementById('typePillOff')?.addEventListener('click', () => this.setScheduleType('off'));

        // Toggle 1 ngày vs Khoảng ngày
        document.getElementById('tabSingleDay')?.addEventListener('click', () => this.setRangeMode(false));
        document.getElementById('tabDateRange')?.addEventListener('click', () => this.setRangeMode(true));

        // Nút Submit Lưu Lịch Quét
        document.getElementById('btnSubmitAddSchedule')?.addEventListener('click', () => this.submitAddSchedule());
    }

    async loadConfig() {
        try {
            const res = await (window.ScheduleAPI ? window.ScheduleAPI.getConfig() : fetch('/api/schedule/config', { credentials: 'include' }).then(r => r.json()));
            if (res && res.data) {
                this.config = { ...this.config, ...res.data };
                if (!this.config.shifts || !Array.isArray(this.config.shifts) || this.config.shifts.length === 0) {
                    this.config.shifts = [
                        { id: "morning", name: "Ca Sáng", time: this.config.scan_time_morning || "06:45", enabled: Boolean(this.config.morning_enabled) },
                        { id: "afternoon", name: "Ca Chiều", time: this.config.scan_time_afternoon || "12:45", enabled: Boolean(this.config.afternoon_enabled) }
                    ];
                }
                this.renderConfigPanel();
            }
        } catch (e) {
            console.error('Lỗi khi nạp cấu hình lịch quét:', e);
        }
    }

    async loadMonthData(year, month) {
        this.isLoading = true;
        try {
            const url = `/api/schedule/calendar-matrix?year=${year}&month=${month}`;
            const res = await (window.ScheduleAPI ? window.ScheduleAPI.getCalendarMatrix(year, month) : fetch(url, { credentials: 'include' }).then(r => r.json()));
            if (res && res.days) {
                this.matrixData = res;
                if (res.config) {
                    this.config = { ...this.config, ...res.config };
                    this.renderConfigPanel();
                }
                this.renderCalendar();
            }
        } catch (e) {
            console.error('Lỗi khi tải ma trận lịch tháng:', e);
            if (typeof showError === 'function') {
                showError('Không thể tải dữ liệu lịch tháng: ' + (e.message || ''));
            }
        } finally {
            this.isLoading = false;
        }
    }

    navigateMonth(delta) {
        this.currentMonth += delta;
        if (this.currentMonth > 12) {
            this.currentMonth = 1;
            this.currentYear += 1;
        } else if (this.currentMonth < 1) {
            this.currentMonth = 12;
            this.currentYear -= 1;
        }
        this.loadMonthData(this.currentYear, this.currentMonth);
    }

    renderConfigPanel() {
        // Cập nhật switch bật/tắt
        const switchEl = document.getElementById('switchAutoScanEnabled');
        if (switchEl) switchEl.checked = Boolean(this.config.auto_scan_enabled);
        this.updateSwitchUI();

        // Cập nhật danh sách các ca quét trong ngày
        this.renderShiftsUI();

        // Cập nhật 12 nút tháng
        this.renderMonthChipsUI();

        // Cập nhật nút preset đang chọn (sáng lên)
        this.syncPresetButtonsUI();

        // Cập nhật các nút thứ trong tuần
        this.renderWeekdayChipsUI();

        // Cập nhật danh sách lịch quét bổ sung
        this.renderCustomSchedulesList();
    }

    updateSwitchUI() {
        const switchEl = document.getElementById('switchAutoScanEnabled');
        const isChecked = switchEl ? switchEl.checked : Boolean(this.config.auto_scan_enabled);
        const badgeTxt = document.getElementById('schedulerStatusText');
        const badgeDot = document.querySelector('#schedulerStatusBadge .badge-dot');
        const badgeContainer = document.getElementById('schedulerStatusBadge');
        if (badgeTxt) {
            badgeTxt.textContent = isChecked ? "Tiến trình quét nền: Đang hoạt động" : "Tiến trình quét nền: Tạm dừng";
        }
        if (badgeDot) {
            badgeDot.style.background = isChecked ? "#10b981" : "#94a3b8";
        }
        if (badgeContainer) {
            badgeContainer.style.background = isChecked ? "#ecfdf5" : "#f1f5f9";
            badgeContainer.style.borderColor = isChecked ? "#a7f3d0" : "#e2e8f0";
            badgeContainer.style.color = isChecked ? "#047857" : "#64748b";
        }
    }

    renderMonthChipsUI() {
        const activeMonths = this.config.active_months || [];
        document.querySelectorAll('#monthChipsGrid .month-chip').forEach(chip => {
            const m = parseInt(chip.getAttribute('data-month'), 10);
            if (activeMonths.includes(m)) {
                chip.classList.add('active');
            } else {
                chip.classList.remove('active');
            }
        });

        // Summary text
        const summaryBadge = document.getElementById('monthSummaryBadge');
        if (summaryBadge) {
            if (activeMonths.length === 12) {
                summaryBadge.innerHTML = '<i class="fa-solid fa-check"></i> Đang chọn: Quanh năm (Cả 12 tháng)';
            } else if (activeMonths.length === 0) {
                summaryBadge.innerHTML = '<i class="fa-solid fa-triangle-exclamation"></i> Chưa chọn tháng nào (Đang tắt quét toàn năm)';
                summaryBadge.style.color = '#dc2626';
                summaryBadge.style.background = '#fef2f2';
                return;
            } else {
                const str = activeMonths.map(m => `T${m}`).join(', ');
                summaryBadge.innerHTML = `<i class="fa-solid fa-check"></i> Đang chọn: ${activeMonths.length} tháng (${str})`;
            }
            summaryBadge.style.color = '#047857';
            summaryBadge.style.background = '#ecfdf5';
        }
    }

    renderWeekdayChipsUI() {
        const days = (this.config.schedule_days || "mon-sat").toLowerCase();
        document.querySelectorAll('#weekdayChipsGrid .weekday-chip').forEach(chip => {
            const d = chip.getAttribute('data-day');
            let isActive = false;
            if (days === 'mon-sat') {
                isActive = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'].includes(d);
            } else if (days === 'mon-fri') {
                isActive = ['mon', 'tue', 'wed', 'thu', 'fri'].includes(d);
            } else if (['daily', 'all', 'mon-sun'].includes(days)) {
                isActive = true;
            } else {
                isActive = days.includes(d);
            }

            if (isActive) {
                chip.classList.add('active');
            } else {
                chip.classList.remove('active');
            }
        });
    }

    // =========================================================================
    // QUẢN LÝ CÁC CA QUÉT HÀNG NGÀY (THÊM / BỚT / CHỈNH SỬA CA)
    // =========================================================================

    addNewShift() {
        if (!Array.isArray(this.config.shifts)) this.config.shifts = [];
        const count = this.config.shifts.length;
        let defaultName = "Ca Mới";
        let defaultTime = "17:30";
        if (count === 2) {
            defaultName = "Ca Tối";
            defaultTime = "17:30";
        } else if (count === 3) {
            defaultName = "Ca Trưa";
            defaultTime = "11:30";
        } else {
            defaultName = `Ca ${count + 1}`;
            defaultTime = "18:00";
        }
        const newId = `shift_${Date.now()}`;
        this.config.shifts.push({
            id: newId,
            name: defaultName,
            time: defaultTime,
            enabled: true
        });
        this.renderShiftsUI();
        this.renderCalendar();
        if (typeof showSuccess === 'function') {
            showSuccess(`Đã thêm ${defaultName} (${defaultTime}). Hãy chỉnh sửa giờ và nhấn 'Lưu Cấu Hình'!`, 'Thông Báo', 2000);
        }
    }

    renderShiftsUI() {
        const container = document.getElementById('shiftsContainer');
        if (!container) return;

        if (!Array.isArray(this.config.shifts) || this.config.shifts.length === 0) {
            this.config.shifts = [
                { id: "morning", name: "Ca Sáng", time: this.config.scan_time_morning || "06:45", enabled: Boolean(this.config.morning_enabled) },
                { id: "afternoon", name: "Ca Chiều", time: this.config.scan_time_afternoon || "12:45", enabled: Boolean(this.config.afternoon_enabled) }
            ];
        }

        const canDelete = this.config.shifts.length > 1;

        container.innerHTML = this.config.shifts.map((shift, idx) => `
            <div class="shift-row" data-id="${shift.id}">
                <div class="shift-left">
                    <input type="checkbox" class="shift-enable-check" id="shiftCheck_${shift.id}" ${shift.enabled ? 'checked' : ''} title="Bật/tắt ca này">
                    <input type="text" class="shift-name-input" value="${escapeHtml(shift.name || ('Ca ' + (idx + 1)))}" placeholder="Tên ca..." title="Chạm để sửa tên ca">
                </div>
                <div class="shift-right">
                    <input type="time" class="shift-time-input" value="${shift.time || '06:45'}" title="Giờ quét">
                    ${canDelete ? `
                    <button type="button" class="shift-delete-btn" data-id="${shift.id}" title="Xóa ca này">
                        <i class="fa-solid fa-trash-can"></i>
                    </button>` : ''}
                </div>
            </div>
        `).join('');

        // Gán sự kiện cho từng dòng ca quét
        container.querySelectorAll('.shift-row').forEach(row => {
            const id = row.getAttribute('data-id');
            const shift = this.config.shifts.find(s => s.id === id);
            if (!shift) return;

            const check = row.querySelector('.shift-enable-check');
            const nameInput = row.querySelector('.shift-name-input');
            const timeInput = row.querySelector('.shift-time-input');
            const delBtn = row.querySelector('.shift-delete-btn');

            check?.addEventListener('change', (e) => {
                shift.enabled = e.target.checked;
                this.renderCalendar();
                this.renderModalShiftsUI();
            });

            nameInput?.addEventListener('input', (e) => {
                shift.name = e.target.value.trim() || shift.name;
                this.renderModalShiftsUI();
            });

            timeInput?.addEventListener('change', (e) => {
                shift.time = e.target.value || "06:45";
                this.renderCalendar();
                this.renderModalShiftsUI();
            });

            delBtn?.addEventListener('click', () => {
                this.config.shifts = this.config.shifts.filter(s => s.id !== id);
                this.renderShiftsUI();
                this.renderCalendar();
            });
        });

        this.renderModalShiftsUI();
    }

    renderModalShiftsUI() {
        const container = document.getElementById('modalShiftsContainer');
        if (!container) return;

        const shifts = this.config.shifts || [];
        if (shifts.length === 0) {
            container.innerHTML = '<span style="font-size:0.8rem; color:#94a3b8;">Không có ca quét nào</span>';
            return;
        }

        container.innerHTML = shifts.map(s => `
            <label style="display: inline-flex; align-items: center; gap: 6px; font-size: 0.82rem; font-weight: 500; cursor: pointer; background: #fff; padding: 4px 10px; border: 1px solid #cbd5e1; border-radius: 6px;">
                <input type="checkbox" class="modal-shift-check" value="${s.id}" ${s.enabled ? 'checked' : ''}>
                <span><strong>${escapeHtml(s.name)}</strong> (${s.time})</span>
            </label>
        `).join('');
    }

    syncPresetButtonsUI() {
        const activeMonths = [...(this.config.active_months || [])].sort((a, b) => a - b);
        const key = activeMonths.join(',');

        let matchedPreset = null;
        if (key === '3,4,5,6') {
            matchedPreset = 'hk2';
        } else if (key === '1,9,10,11,12') {
            matchedPreset = 'hk1';
        } else if (key === '1,2,3,4,5,6,9,10,11,12') {
            matchedPreset = 'school_year';
        } else if (key === '1,2,3,4,5,6,7,8,9,10,11,12') {
            matchedPreset = 'all_year';
        } else if (Array.isArray(this.config.active_presets) && this.config.active_presets.length > 0) {
            matchedPreset = this.config.active_presets[0];
        }

        document.querySelectorAll('.preset-chip-btn').forEach(btn => {
            const p = btn.getAttribute('data-preset');
            if (matchedPreset && p === matchedPreset) {
                btn.classList.add('active');
            } else {
                btn.classList.remove('active');
            }
        });
    }

    applyPreset(presetKey) {
        this.config.active_presets = [presetKey];

        if (presetKey === 'hk2') {
            // Học kỳ 2: Tháng 3 đến Tháng 6 (Yêu cầu trọng tâm của người dùng!)
            this.config.active_months = [3, 4, 5, 6];
        } else if (presetKey === 'hk1') {
            // Học kỳ 1: Tháng 9 đến Tháng 1
            this.config.active_months = [1, 9, 10, 11, 12];
        } else if (presetKey === 'school_year') {
            // Cả năm học: Tháng 9 - Tháng 6 (nghỉ hè Tháng 7 & 8)
            this.config.active_months = [1, 2, 3, 4, 5, 6, 9, 10, 11, 12];
        } else if (presetKey === 'all_year') {
            // Quanh năm: Cả 12 tháng
            this.config.active_months = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
        }

        this.renderMonthChipsUI();
        this.syncPresetButtonsUI();

        if (typeof showSuccess === 'function') {
            showSuccess(`Đã chọn preset: ${presetKey.toUpperCase()}. Hãy nhấn 'Lưu Cấu Hình' để áp dụng!`, 'Thông Báo', 1800);
        }
    }

    toggleMonth(monthNum) {
        const arr = this.config.active_months || [];
        const idx = arr.indexOf(monthNum);
        if (idx >= 0) {
            arr.splice(idx, 1);
        } else {
            arr.push(monthNum);
            arr.sort((a, b) => a - b);
        }
        this.config.active_months = arr;
        this.config.active_presets = [];
        this.renderMonthChipsUI();
        this.syncPresetButtonsUI();
    }

    toggleWeekday(dayCode) {
        // Chuyển đổi giữa mon-sat, mon-fri hoặc chuỗi custom
        const chips = Array.from(document.querySelectorAll('#weekdayChipsGrid .weekday-chip'));
        const activeCodes = [];
        chips.forEach(c => {
            const code = c.getAttribute('data-day');
            if (code === dayCode) {
                c.classList.toggle('active');
            }
            if (c.classList.contains('active')) {
                activeCodes.push(code);
            }
        });

        if (activeCodes.length === 6 && !activeCodes.includes('sun')) {
            this.config.schedule_days = 'mon-sat';
        } else if (activeCodes.length === 5 && !activeCodes.includes('sat') && !activeCodes.includes('sun')) {
            this.config.schedule_days = 'mon-fri';
        } else if (activeCodes.length === 7) {
            this.config.schedule_days = 'mon-sun';
        } else {
            this.config.schedule_days = activeCodes.join(',');
        }
    }

    renderCalendar() {
        const container = document.getElementById('calendarDaysGrid');
        if (!container) return;

        // Cập nhật tiêu đề Tháng MM - YYYY
        const titleEl = document.getElementById('calMonthTitle');
        if (titleEl) {
            titleEl.textContent = `Tháng ${String(this.currentMonth).padStart(2, '0')} - ${this.currentYear}`;
        }

        // Đồng bộ 2 dropdowns
        const selMonth = document.getElementById('selectMonth');
        if (selMonth) selMonth.value = String(this.currentMonth);
        const selYear = document.getElementById('selectYear');
        if (selYear) selYear.value = String(this.currentYear);

        container.innerHTML = '';

        // Tính toán các ngày trong tháng
        const year = this.currentYear;
        const month = this.currentMonth;

        const firstDate = new Date(year, month - 1, 1);
        let firstDayIndex = firstDate.getDay() - 1; // 0 = Mon, ..., 6 = Sun
        if (firstDayIndex === -1) firstDayIndex = 6; // Sunday is 6

        const prevLastDate = new Date(year, month - 1, 0);
        const prevDaysCount = prevLastDate.getDate();

        const currentLastDate = new Date(year, month, 0);
        const currentDaysCount = currentLastDate.getDate();

        const daysMap = {};
        if (this.matrixData && this.matrixData.days) {
            this.matrixData.days.forEach(d => {
                daysMap[d.date] = d;
            });
        }

        const todayStr = this.formatDate(new Date());

        // 1. Render các ngày của tháng trước (làm mờ)
        for (let i = firstDayIndex; i > 0; i--) {
            const dayNum = prevDaysCount - i + 1;
            const prevMonth = month === 1 ? 12 : month - 1;
            const prevYear = month === 1 ? year - 1 : year;
            const dateStr = `${prevYear}-${String(prevMonth).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;

            const cell = document.createElement('div');
            cell.className = 'cal-day-cell other-month';
            cell.innerHTML = `
                <div class="cal-day-top">
                    <span class="cal-day-number">${String(dayNum).padStart(2, '0')}</span>
                </div>
                <div class="cal-day-bottom">
                    <span class="scan-badge-off">Tháng trước</span>
                </div>
            `;
            cell.addEventListener('click', () => {
                this.navigateMonth(-1);
            });
            container.appendChild(cell);
        }

        // 2. Render các ngày của tháng hiện tại
        for (let d = 1; d <= currentDaysCount; d++) {
            const dateStr = `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
            const dayData = daysMap[dateStr] || {
                is_scan_day: false,
                reason: '',
                holiday_name: '',
                sessions: []
            };

            const cellDate = new Date(year, month - 1, d);
            const isSunday = cellDate.getDay() === 0;

            const cell = document.createElement('div');
            let cellClasses = 'cal-day-cell';
            if (isSunday) cellClasses += ' is-sunday';
            if (dateStr === todayStr) cellClasses += ' is-today';
            if (dateStr === this.selectedDate) cellClasses += ' is-selected';

            cell.className = cellClasses;
            cell.setAttribute('data-date', dateStr);

            // Nội dung nhãn và badge quét
            let badgesHtml = '';
            let holidayHtml = '';

            if (dayData.holiday_name) {
                holidayHtml = `<div class="cal-day-event" title="${dayData.holiday_name}">🏖 ${dayData.holiday_name}</div>`;
                badgesHtml += `<span class="scan-badge-holiday"><i class="fa-solid fa-flag"></i> ${dayData.holiday_name}</span>`;
            } else if (dayData.override) {
                const ov = dayData.override;
                if (ov.status === 'scan') {
                    badgesHtml += `<span class="scan-badge-override"><i class="fa-solid fa-star"></i> Quét bù</span>`;
                } else {
                    badgesHtml += `<span class="scan-badge-off"><i class="fa-solid fa-ban"></i> Nghỉ quét</span>`;
                }
            } else if (dayData.is_scan_day) {
                const activeShifts = (this.config.shifts || []).filter(s => s.enabled);
                let timeText = '';
                if (activeShifts.length > 0) {
                    timeText = activeShifts.map(s => s.time).join(' & ');
                } else if (this.config.morning_enabled || this.config.afternoon_enabled) {
                    const morning = this.config.scan_time_morning || '06:45';
                    const afternoon = this.config.scan_time_afternoon || '12:45';
                    if (this.config.morning_enabled && this.config.afternoon_enabled) {
                        timeText = `${morning} & ${afternoon}`;
                    } else if (this.config.afternoon_enabled) {
                        timeText = afternoon;
                    } else {
                        timeText = morning;
                    }
                } else {
                    timeText = '06:45';
                }
                badgesHtml += `<span class="scan-badge-active"><i class="fa-solid fa-camera"></i> ${timeText}</span>`;
            } else {
                // Ngày nghỉ quét
                const reasonText = isSunday ? 'Chủ Nhật' : (month === 7 || month === 8 ? 'Nghỉ hè' : 'Nghỉ quét');
                badgesHtml += `<span class="scan-badge-off">${reasonText}</span>`;
            }

            // Phiên điểm danh thực tế nếu có
            if (dayData.sessions && dayData.sessions.length > 0) {
                const lastSession = dayData.sessions[dayData.sessions.length - 1];
                badgesHtml += `<span class="scan-badge-done" title="Mã phiên: ${lastSession.session_code}"><i class="fa-solid fa-circle-check"></i> Đã quét (${lastSession.total_present} em)</span>`;
            }

            cell.innerHTML = `
                <div class="cal-day-top">
                    <span class="cal-day-number">${String(d).padStart(2, '0')}</span>
                </div>
                ${holidayHtml}
                <div class="cal-day-bottom">
                    ${badgesHtml}
                </div>
            `;

            // Bắt sự kiện click chọn ngày
            cell.addEventListener('click', () => {
                this.selectDay(dateStr, dayData);
            });

            container.appendChild(cell);
        }

        // 3. Render các ngày của tháng sau để làm đầy hàng cuối cùng (35 hoặc 42 ô)
        const totalRendered = firstDayIndex + currentDaysCount;
        const totalSlots = totalRendered > 35 ? 42 : 35;
        const nextDaysCount = totalSlots - totalRendered;

        for (let j = 1; j <= nextDaysCount; j++) {
            const nextMonth = month === 12 ? 1 : month + 1;
            const nextYear = month === 12 ? year + 1 : year;
            const dateStr = `${nextYear}-${String(nextMonth).padStart(2, '0')}-${String(j).padStart(2, '0')}`;

            const cell = document.createElement('div');
            cell.className = 'cal-day-cell other-month';
            cell.innerHTML = `
                <div class="cal-day-top">
                    <span class="cal-day-number">${String(j).padStart(2, '0')}</span>
                </div>
                <div class="cal-day-bottom">
                    <span class="scan-badge-off">Tháng sau</span>
                </div>
            `;
            cell.addEventListener('click', () => {
                this.navigateMonth(1);
            });
            container.appendChild(cell);
        }

        // Cập nhật card chi tiết ngày đang chọn
        const currentSelectedData = daysMap[this.selectedDate] || null;
        this.updateSelectedDayUI(this.selectedDate, currentSelectedData);
    }

    selectDay(dateStr, dayData) {
        this.selectedDate = dateStr;

        // Cập nhật class is-selected trên grid
        document.querySelectorAll('.cal-day-cell').forEach(c => {
            if (c.getAttribute('data-date') === dateStr) {
                c.classList.add('is-selected');
            } else {
                c.classList.remove('is-selected');
            }
        });

        this.updateSelectedDayUI(dateStr, dayData);
    }

    updateSelectedDayUI(dateStr, dayData) {
        const titleEl = document.getElementById('selectedDayTitle');
        const pillEl = document.getElementById('selectedDayStatusPill');
        const reasonEl = document.getElementById('selectedDayReason');
        const btnReset = document.getElementById('btnResetOverride');

        if (!titleEl) return;

        // Parse dateStr YYYY-MM-DD
        const parts = dateStr.split('-');
        const dateObj = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
        const weekdays = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
        const weekdayName = weekdays[dateObj.getDay()];

        titleEl.textContent = `${weekdayName}, ${parts[2]}/${parts[1]}/${parts[0]}`;

        if (!dayData) {
            if (pillEl) {
                pillEl.className = 'selected-day-status-pill inactive';
                pillEl.textContent = 'Chưa có thông tin';
            }
            if (reasonEl) reasonEl.textContent = '';
            if (btnReset) btnReset.style.display = 'none';
            return;
        }

        // Kiểm tra xem ngày này có ghi đè không
        const isOverridden = Boolean(dayData.override);
        if (btnReset) {
            btnReset.style.display = isOverridden ? 'flex' : 'none';
        }

        if (dayData.is_scan_day) {
            if (pillEl) {
                pillEl.className = 'selected-day-status-pill active';
                pillEl.textContent = '🟢 Có lịch quét tự động';
            }
            if (reasonEl) {
                let note = dayData.reason || 'Nằm trong chu kỳ quét hợp lệ';
                if (dayData.sessions && dayData.sessions.length > 0) {
                    note += ` | Đã có ${dayData.sessions.length} phiên điểm danh được ghi nhận.`;
                }
                reasonEl.textContent = note;
            }
        } else {
            if (pillEl) {
                pillEl.className = 'selected-day-status-pill inactive';
                pillEl.textContent = dayData.holiday_name ? `🔴 ${dayData.holiday_name}` : '⏸ Nghỉ quét';
            }
            if (reasonEl) {
                reasonEl.textContent = dayData.reason || (dateObj.getDay() === 0 ? 'Chủ Nhật (Ngày nghỉ cuối tuần)' : 'Ngày không quét');
            }
        }
    }

    async saveConfig() {
        const saveBtn = document.getElementById('btnSaveSchedule');
        const originalText = saveBtn ? saveBtn.innerHTML : '';
        if (saveBtn) {
            saveBtn.disabled = true;
            saveBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Đang lưu cấu hình...';
        }

        try {
            const payload = {
                auto_scan_enabled: Boolean(this.config.auto_scan_enabled),
                active_months: this.config.active_months,
                active_presets: this.config.active_presets || [],
                schedule_days: this.config.schedule_days,
                shifts: this.config.shifts || [],
                morning_enabled: Boolean(this.config.morning_enabled),
                scan_time_morning: this.config.scan_time_morning || '06:45',
                afternoon_enabled: Boolean(this.config.afternoon_enabled),
                scan_time_afternoon: this.config.scan_time_afternoon || '12:45'
            };

            const res = await (window.ScheduleAPI ? window.ScheduleAPI.saveConfig(payload) : fetch('/api/schedule/config', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'include',
                body: JSON.stringify(payload)
            }).then(r => r.json()));

            if (res && res.success) {
                if (typeof showSuccess === 'function') {
                    showSuccess('Đã lưu và áp dụng lịch quét mới thành công vào tiến trình nền!', 'Thành Công', 2500);
                }
                // Tải lại ma trận lịch để áp dụng ngay
                await this.loadMonthData(this.currentYear, this.currentMonth);
            } else {
                throw new Error(res?.detail || 'Lưu thất bại');
            }
        } catch (e) {
            console.error('Lỗi lưu cấu hình:', e);
            if (typeof showError === 'function') {
                showError('Có lỗi xảy ra khi lưu cấu hình lịch quét: ' + e.message);
            }
        } finally {
            if (saveBtn) {
                saveBtn.disabled = false;
                saveBtn.innerHTML = originalText;
            }
        }
    }

    async overrideCurrentDay(status) {
        if (!this.selectedDate) return;

        const actionText = status === 'scan' ? 'bật quét bù' : (status === 'off' ? 'đặt nghỉ quét' : 'khôi phục mặc định');
        if (typeof confirmAction === 'function') {
            confirmAction(`Bạn có chắc muốn ${actionText} cho ngày ${this.selectedDate}?`, async () => {
                await this.executeDayOverride(status);
            });
        } else {
            if (confirm(`Bạn có chắc muốn ${actionText} cho ngày ${this.selectedDate}?`)) {
                await this.executeDayOverride(status);
            }
        }
    }

    async executeDayOverride(status) {
        try {
            const payload = {
                date: this.selectedDate,
                status: status,
                note: status === 'scan' ? 'Quét bù' : 'Nghỉ đột xuất'
            };

            const res = await (window.ScheduleAPI ? window.ScheduleAPI.overrideDate(payload) : fetch('/api/schedule/override-date', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'include',
                body: JSON.stringify(payload)
            }).then(r => r.json()));

            if (res && res.success) {
                if (typeof showSuccess === 'function') {
                    showSuccess(`Đã cập nhật trạng thái ngày ${this.selectedDate}!`, 'Thành Công', 1800);
                }
                await this.loadMonthData(this.currentYear, this.currentMonth);
            } else {
                throw new Error(res?.detail || 'Thất bại');
            }
        } catch (e) {
            console.error('Lỗi ghi đè ngày:', e);
            if (typeof showError === 'function') {
                showError('Không thể ghi đè trạng thái ngày: ' + e.message);
            }
        }
    }

    async triggerManualScan() {
        const confirmMsg = 'Hệ thống sẽ kích hoạt quét điểm danh toàn trường ngay lập tức qua các camera lớp học. Tiếp tục?';
        const doTrigger = async () => {
            const btn = document.getElementById('btnTriggerManualScan');
            const originalText = btn ? btn.innerHTML : '';
            if (btn) {
                btn.disabled = true;
                btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Đang thực hiện quét toàn trường...';
            }

            try {
                const res = await (window.ScheduleAPI ? window.ScheduleAPI.triggerManual() : fetch('/api/schedule/trigger-manual', { method: 'POST', credentials: 'include' }).then(r => r.json()));
                if (res && res.success) {
                    if (typeof showSuccess === 'function') {
                        showSuccess(`Quét hoàn tất: ${res.total_present} học sinh có mặt (${res.session_code})`, 'Điểm Danh Thành Công', 3500);
                    }
                    await this.loadMonthData(this.currentYear, this.currentMonth);
                } else {
                    throw new Error(res?.detail || 'Lỗi quét');
                }
            } catch (e) {
                console.error('Lỗi quét thử:', e);
                if (typeof showError === 'function') {
                    showError('Lỗi khi quét điểm danh thử nghiệm: ' + e.message);
                }
            } finally {
                if (btn) {
                    btn.disabled = false;
                    btn.innerHTML = originalText;
                }
            }
        };

        if (typeof confirmAction === 'function') {
            confirmAction(confirmMsg, doTrigger);
        } else {
            if (confirm(confirmMsg)) doTrigger();
        }
    }

    // =========================================================================
    // MODAL & QUẢN LÝ LỊCH QUÉT BỔ SUNG / QUÉT BÙ
    // =========================================================================

    openAddScheduleModal(targetDate = null) {
        const modal = document.getElementById('addScheduleModal');
        if (!modal) return;

        const defaultDate = targetDate || this.selectedDate || this.formatDate(new Date());
        const startInput = document.getElementById('inputStartDate');
        const endInput = document.getElementById('inputEndDate');
        const titleInput = document.getElementById('inputScheduleTitle');
        const noteInput = document.getElementById('inputScheduleNote');

        if (startInput) startInput.value = defaultDate;
        if (endInput) endInput.value = defaultDate;
        if (titleInput) titleInput.value = '';
        if (noteInput) noteInput.value = '';

        this.setScheduleType('scan');
        this.setRangeMode(false);

        modal.classList.add('active');
        document.body.style.overflow = 'hidden';
        setTimeout(() => titleInput?.focus(), 100);
    }

    closeAddScheduleModal() {
        const modal = document.getElementById('addScheduleModal');
        if (modal) {
            modal.classList.remove('active');
            document.body.style.overflow = '';
        }
    }

    setScheduleType(type) {
        const pillScan = document.getElementById('typePillScan');
        const pillOff = document.getElementById('typePillOff');
        const radScan = pillScan?.querySelector('input[type="radio"]');
        const radOff = pillOff?.querySelector('input[type="radio"]');
        const groupShifts = document.getElementById('groupShifts');

        if (type === 'scan') {
            pillScan?.classList.add('is-active');
            pillScan?.classList.remove('is-off');
            pillOff?.classList.remove('is-active', 'is-off');
            if (radScan) radScan.checked = true;
            if (groupShifts) groupShifts.style.display = 'block';
        } else {
            pillOff?.classList.add('is-active', 'is-off');
            pillScan?.classList.remove('is-active');
            if (radOff) radOff.checked = true;
            if (groupShifts) groupShifts.style.display = 'none';
        }
    }

    setRangeMode(isRange) {
        this.isRangeMode = isRange;
        const tabSingle = document.getElementById('tabSingleDay');
        const tabRange = document.getElementById('tabDateRange');
        const colEnd = document.getElementById('colEndDate');
        const inputStart = document.getElementById('inputStartDate');
        const inputEnd = document.getElementById('inputEndDate');

        if (isRange) {
            tabRange?.classList.add('active');
            tabSingle?.classList.remove('active');
            if (colEnd) colEnd.style.display = 'block';
            if (inputEnd && inputStart && !inputEnd.value) {
                inputEnd.value = inputStart.value;
            }
        } else {
            tabSingle?.classList.add('active');
            tabRange?.classList.remove('active');
            if (colEnd) colEnd.style.display = 'none';
        }
    }

    async submitAddSchedule() {
        const titleInput = document.getElementById('inputScheduleTitle');
        const startInput = document.getElementById('inputStartDate');
        const endInput = document.getElementById('inputEndDate');
        const noteInput = document.getElementById('inputScheduleNote');
        const btnSubmit = document.getElementById('btnSubmitAddSchedule');

        const title = titleInput ? titleInput.value.trim() : '';
        const startDate = startInput ? startInput.value : '';
        const endDate = (this.isRangeMode && endInput) ? endInput.value : startDate;
        const note = noteInput ? noteInput.value.trim() : '';

        const typeInput = document.querySelector('input[name="scheduleType"]:checked');
        const scheduleType = typeInput ? typeInput.value : 'scan';

        const shifts = [];
        document.querySelectorAll('.modal-shift-check:checked').forEach(c => shifts.push(c.value));

        if (!title) {
            if (typeof showError === 'function') showError('Vui lòng nhập tên hoặc mục đích lịch quét!');
            titleInput?.focus();
            return;
        }

        if (!startDate) {
            if (typeof showError === 'function') showError('Vui lòng chọn ngày bắt đầu!');
            return;
        }

        if (this.isRangeMode && endDate && endDate < startDate) {
            if (typeof showError === 'function') showError('Ngày kết thúc không được nhỏ hơn ngày bắt đầu!');
            return;
        }

        const payload = {
            title: title,
            schedule_type: scheduleType,
            start_date: startDate,
            end_date: endDate,
            shifts: shifts.length > 0 ? shifts : ['morning', 'afternoon'],
            note: note
        };

        const originalHtml = btnSubmit ? btnSubmit.innerHTML : '';
        if (btnSubmit) {
            btnSubmit.disabled = true;
            btnSubmit.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Đang lưu...';
        }

        try {
            const res = await (window.ScheduleAPI && window.ScheduleAPI.addCustomSchedule
                ? window.ScheduleAPI.addCustomSchedule(payload)
                : fetch('/api/schedule/custom-schedule', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    credentials: 'include',
                    body: JSON.stringify(payload)
                }).then(r => r.json()));

            if (res && res.success) {
                if (typeof showSuccess === 'function') {
                    showSuccess(`Đã thêm lịch quét "${title}" thành công!`, 'Thành Công', 2500);
                }
                this.closeAddScheduleModal();
                await this.loadConfig();
                await this.loadMonthData(this.currentYear, this.currentMonth);
            } else {
                throw new Error(res?.detail || 'Không thể lưu lịch quét');
            }
        } catch (e) {
            console.error('Lỗi thêm lịch quét:', e);
            if (typeof showError === 'function') {
                showError('Lỗi thêm lịch quét: ' + e.message);
            }
        } finally {
            if (btnSubmit) {
                btnSubmit.disabled = false;
                btnSubmit.innerHTML = originalHtml;
            }
        }
    }

    renderCustomSchedulesList() {
        const container = document.getElementById('customScheduleList');
        const countBadge = document.getElementById('customSchedCount');
        if (!container) return;

        const list = this.config.custom_schedules || [];
        if (countBadge) countBadge.textContent = list.length;

        if (list.length === 0) {
            container.innerHTML = `
                <div class="empty-state-small" style="text-align:center; padding:1.2rem 0.5rem; color:#94a3b8; font-size:0.82rem;">
                    <i class="fa-regular fa-calendar-plus" style="font-size:1.6rem; margin-bottom:6px; display:block; opacity:0.5;"></i>
                    Chưa có lịch quét bổ sung nào.<br>Bấm <strong>"+ Thêm Lịch Quét"</strong> để tạo mới.
                </div>
            `;
            return;
        }

        container.innerHTML = list.map(item => {
            const isScan = item.schedule_type === 'scan';
            const badgeClass = isScan ? 'scan' : 'off';
            const badgeText = isScan ? 'Quét bù' : 'Nghỉ quét';
            const isRange = item.start_date !== item.end_date;
            const dateDisplay = isRange ? `${item.start_date} → ${item.end_date}` : item.start_date;

            return `
                <div class="custom-sched-item" data-id="${item.id}">
                    <div class="custom-sched-info">
                        <div class="custom-sched-title-row">
                            <span class="custom-sched-title" title="${item.title}">${item.title}</span>
                            <span class="custom-sched-badge ${badgeClass}">${badgeText}</span>
                        </div>
                        <div class="custom-sched-dates">
                            <i class="fa-regular fa-calendar" style="font-size:0.75rem;"></i>
                            <span>${dateDisplay}</span>
                            ${item.note ? `<span style="opacity:0.8;">• ${item.note}</span>` : ''}
                        </div>
                    </div>
                    <button type="button" class="custom-sched-delete-btn" title="Xóa lịch này" data-id="${item.id}" data-title="${item.title}">
                        <i class="fa-solid fa-trash-can"></i>
                    </button>
                </div>
            `;
        }).join('');

        // Wire delete buttons
        container.querySelectorAll('.custom-sched-delete-btn').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const id = btn.getAttribute('data-id');
                const title = btn.getAttribute('data-title');
                this.deleteCustomSchedule(id, title);
            });
        });
    }

    async deleteCustomSchedule(id, title) {
        const confirmMsg = `Bạn có chắc chắn muốn xóa lịch quét "${title}"?\nCác ngày liên quan sẽ được khôi phục về cài đặt mặc định.`;

        const doDelete = async () => {
            try {
                const res = await (window.ScheduleAPI && window.ScheduleAPI.deleteCustomSchedule
                    ? window.ScheduleAPI.deleteCustomSchedule(id)
                    : fetch(`/api/schedule/custom-schedule/${id}`, { method: 'DELETE', credentials: 'include' }).then(r => r.json()));

                if (res && res.success) {
                    if (typeof showSuccess === 'function') {
                        showSuccess('Đã xóa lịch quét và khôi phục cài đặt mặc định!', 'Thành Công', 2000);
                    }
                    await this.loadConfig();
                    await this.loadMonthData(this.currentYear, this.currentMonth);
                } else {
                    throw new Error(res?.detail || 'Lỗi khi xóa');
                }
            } catch (e) {
                console.error('Lỗi xóa lịch quét:', e);
                if (typeof showError === 'function') {
                    showError('Lỗi xóa lịch quét: ' + e.message);
                }
            }
        };

        if (typeof confirmAction === 'function') {
            confirmAction(confirmMsg, doDelete);
        } else {
            if (confirm(confirmMsg)) doDelete();
        }
    }
}

// Khởi tạo controller khi DOM sẵn sàng
document.addEventListener('DOMContentLoaded', () => {
    window.scheduleController = new ScheduleController();
});
