/**
 * ===================================================================
 * dashboard.js - Trang Tổng Quan & Giám Sát Điểm Danh AI (Modular ES6)
 * THPT Điều Cải - Attendance System
 * ===================================================================
 */

import { AttendanceAPI, showToast, escapeHtml } from './api.js';
import { progressModal } from './components/progress_modal.js';
import { ImageZoomViewer } from './shared/image-zoom-viewer.js';

// Import các sub-modules độc lập theo chuẩn ES6
import {
    updateHeaderInfo,
    updateKPIs
} from './modules/dashboard/kpi-cards.js';

import {
    extractGradeFromClassName,
    updateFilterBadgeCounts,
    renderAttendanceTable,
    openImageModal
} from './modules/dashboard/class-table.js';

import {
    loadWeeklyTrendChart,
    resizeTrendChart
} from './modules/dashboard/trend-chart.js';

const esc = (v) => escapeHtml(v);

// ==================== TRẠNG THÁI TOÀN TRANG ====================
let currentSession = null;
let currentDetails = [];
let activeGrade = 'all';       // 'all' | '10' | '11' | '12'
let activeStatus = 'all';      // 'all' | 'absent' | 'full' | 'pending'
let searchKeyword = '';
let isScanning = false;

/**
 * Khởi động ứng dụng Dashboard
 */
function initDashboard() {
    initLiveClock();
    initEventListeners();
    initZoomModal();
    loadDashboardData();
    loadWeeklyTrendChart({}, currentSession);
}

/**
 * Đồng hồ trực quan thời gian thực trên Header
 */
function initLiveClock() {
    const liveClockEl = document.getElementById('liveClockText');
    if (!liveClockEl) return;

    function updateClock() {
        const now = new Date();
        const timeStr = now.toLocaleTimeString('vi-VN', {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit'
        });
        const dateStr = now.toLocaleDateString('vi-VN', {
            weekday: 'short',
            day: '2-digit',
            month: '2-digit',
            year: 'numeric'
        });
        liveClockEl.textContent = `${timeStr} • ${dateStr}`;
    }
    updateClock();
    setInterval(updateClock, 1000);
}

/**
 * Gắn các sự kiện click, filter pills, search bar
 */
function initEventListeners() {
    // 1. Quét điểm danh nhanh
    const btnScan = document.getElementById('btnTriggerScan');
    if (btnScan) {
        btnScan.addEventListener('click', handleTriggerScan);
    }

    // 2. Làm mới dữ liệu
    const btnRefresh = document.getElementById('btnRefreshDashboard');
    if (btnRefresh) {
        btnRefresh.addEventListener('click', async () => {
            btnRefresh.classList.add('fa-spin');
            await loadDashboardData();
            await loadWeeklyTrendChart({}, currentSession);
            btnRefresh.classList.remove('fa-spin');
            showToast('Đã làm mới dữ liệu điểm danh', 'info');
        });
    }

    // 3. Bộ chuyển Khối (Stepper + Dropdown Menu)
    const gradePill = document.getElementById('gradeSwitcherPill');
    const btnGradeCurrent = document.getElementById('btnGradeCurrent');
    const gradeMenu = document.getElementById('gradeDropdownMenu');
    const currentGradeText = document.getElementById('currentGradeText');
    const gradeOptions = gradeMenu ? gradeMenu.querySelectorAll('.grade-menu-opt') : [];

    const gradeLabels = {
        'all': 'Tất Cả Lớp',
        '10': 'Khối 10',
        '11': 'Khối 11',
        '12': 'Khối 12'
    };

    function setGrade(grade) {
        activeGrade = grade;
        if (currentGradeText) {
            currentGradeText.textContent = gradeLabels[grade] || `Khối ${grade}`;
        }
        gradeOptions.forEach(opt => {
            opt.classList.toggle('active', opt.dataset.grade === grade);
        });
        if (gradePill) {
            gradePill.classList.remove('dropdown-open');
        }
        updateFilterBadgeCounts(currentDetails, activeGrade);
        renderAttendanceTable(currentDetails, activeGrade, activeStatus, searchKeyword, (id) => {
            openImageModal(id, currentDetails, async () => {
                await loadDashboardData(true);
            });
        });
    }

    // Toggle dropdown khi bấm vào nút Khối chính
    if (btnGradeCurrent && gradePill) {
        btnGradeCurrent.addEventListener('click', (e) => {
            e.stopPropagation();
            gradePill.classList.toggle('dropdown-open');
        });
    }

    // Chọn khối từ menu thả xuống
    gradeOptions.forEach(opt => {
        opt.addEventListener('click', (e) => {
            e.stopPropagation();
            const grade = opt.dataset.grade || 'all';
            setGrade(grade);
        });
    });

    // Đóng dropdown khi click ra ngoài
    document.addEventListener('click', (e) => {
        if (gradePill && !gradePill.contains(e.target)) {
            gradePill.classList.remove('dropdown-open');
        }
    });

    // Mũi tên trước / sau để chuyển khối
    const gradesList = ['all', '10', '11', '12'];
    function switchGradePrev(e) {
        if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
        const idx = gradesList.indexOf(activeGrade);
        const prev = idx > 0 ? gradesList[idx - 1] : gradesList[gradesList.length - 1];
        setGrade(prev);
    }
    function switchGradeNext(e) {
        if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
        const idx = gradesList.indexOf(activeGrade);
        const next = idx < gradesList.length - 1 ? gradesList[idx + 1] : gradesList[0];
        setGrade(next);
    }

    const btnGradePrev = document.getElementById('btnGradePrev');
    const btnGradeNext = document.getElementById('btnGradeNext');
    if (btnGradePrev) btnGradePrev.addEventListener('click', switchGradePrev);
    if (btnGradeNext) btnGradeNext.addEventListener('click', switchGradeNext);

    document.addEventListener('keydown', (e) => {
        if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
        if (e.key === 'ArrowLeft') switchGradePrev();
        else if (e.key === 'ArrowRight') switchGradeNext();
    });

    // 4. Các nút lọc trạng thái (Segmented Tabs: Tất cả, Có vắng, Chưa xử lý, Đủ sĩ số)
    const statusTabs = document.querySelectorAll('#statusFilterGroup .segmented-tab');
    statusTabs.forEach(tab => {
        tab.addEventListener('click', (e) => {
            statusTabs.forEach(t => t.classList.remove('active'));
            const target = e.currentTarget;
            target.classList.add('active');
            activeStatus = target.dataset.status || 'all';
            renderAttendanceTable(currentDetails, activeGrade, activeStatus, searchKeyword, (id) => {
                openImageModal(id, currentDetails, async () => {
                    await loadDashboardData(true);
                });
            });
        });
    });

    // 5. Ô tìm kiếm lớp học & nút xóa từ khóa (X)
    const searchInput = document.getElementById('classSearchInput');
    const btnClearSearch = document.getElementById('btnClearClassSearch');
    if (searchInput) {
        searchInput.addEventListener('input', (e) => {
            searchKeyword = e.target.value.trim().toLowerCase();
            if (btnClearSearch) {
                btnClearSearch.style.display = searchKeyword.length > 0 ? 'flex' : 'none';
            }
            renderAttendanceTable(currentDetails, activeGrade, activeStatus, searchKeyword, (id) => {
                openImageModal(id, currentDetails, async () => {
                    await loadDashboardData(true);
                });
            });
        });
    }

    if (btnClearSearch && searchInput) {
        btnClearSearch.addEventListener('click', () => {
            searchInput.value = '';
            searchKeyword = '';
            btnClearSearch.style.display = 'none';
            searchInput.focus();
            renderAttendanceTable(currentDetails, activeGrade, activeStatus, searchKeyword, (id) => {
                openImageModal(id, currentDetails, async () => {
                    await loadDashboardData(true);
                });
            });
        });
    }

    // 6. Đóng modal xem ảnh đối chứng lớp (#imageModal)
    const btnCloseModalX = document.getElementById('modalClose');
    const btnCloseModal = document.getElementById('modalCloseBtn');
    const detailModal = document.getElementById('imageModal');

    function closeDetailModal() {
        if (detailModal) {
            detailModal.classList.remove('active');
            detailModal.style.display = 'none';
            detailModal.style.opacity = '0';
            detailModal.style.visibility = 'hidden';
        }
    }
    window.closeDetailModal = closeDetailModal;

    if (btnCloseModalX) {
        btnCloseModalX.addEventListener('click', closeDetailModal);
    }
    if (btnCloseModal) {
        btnCloseModal.addEventListener('click', closeDetailModal);
    }
    if (detailModal) {
        detailModal.addEventListener('click', (e) => {
            if (e.target === detailModal) {
                closeDetailModal();
            }
        });
    }

    // Đóng modal đối chứng khi bấm phím Escape
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            const zoomModal = document.getElementById('imgModal');
            // Nếu modal zoom đang mở, ưu tiên đóng zoom trước
            if (zoomModal && (zoomModal.classList.contains('active') || zoomModal.style.display === 'flex')) {
                closeImgModal();
            } else if (detailModal && (detailModal.classList.contains('active') || detailModal.style.display === 'flex')) {
                closeDetailModal();
            }
        }
    });

    // 7. Tự động kiểm tra cập nhật mỗi 30 giây (nếu không đang quét)
    setInterval(() => {
        if (!isScanning && document.visibilityState === 'visible') {
            loadDashboardData(true);
        }
    }, 30000);
}

/**
 * ImageZoomViewer Controller cho Modal Phóng To Đối Chứng (#imgModal)
 */
let dashboardZoomViewer = null;

export function showImgModal(src, title) {
    const titleEl = document.getElementById('imgModalTitle');
    const srcEl = document.getElementById('imgModalSrc');
    const modal = document.getElementById('imgModal');
    const zoomPercent = document.getElementById('imgZoomPercent');

    if (titleEl) {
        titleEl.innerHTML = `<i class="fa-solid fa-image" style="color: var(--primary);"></i> ${esc(title || 'Ảnh Đối Chứng')}`;
    }

    if (srcEl) {
        srcEl.src = src;
    }

    if (dashboardZoomViewer) {
        dashboardZoomViewer.reset(false);
    }
    if (zoomPercent) {
        zoomPercent.textContent = '100%';
    }

    if (modal) {
        modal.classList.add('active');
        modal.style.display = 'flex';
        document.body.style.overflow = 'hidden';
    }
}

export function closeImgModal() {
    const modal = document.getElementById('imgModal');
    if (modal) {
        modal.classList.remove('active');
        modal.style.display = 'none';
        document.body.style.overflow = '';
        const modalDialog = document.getElementById('imgModalDialog');
        if (modalDialog) modalDialog.classList.remove('is-fullscreen');
        const btnFullscreen = document.getElementById('btnImgFullscreen');
        if (btnFullscreen) {
            btnFullscreen.innerHTML = '<i class="fa-solid fa-expand"></i>';
            btnFullscreen.title = 'Bật/Tắt toàn màn hình';
        }
        if (dashboardZoomViewer) {
            dashboardZoomViewer.reset(false);
        }
        const srcEl = document.getElementById('imgModalSrc');
        if (srcEl) srcEl.src = '';
    }
}

function initZoomModal() {
    const modal = document.getElementById('imgModal');
    const closeBtn = document.getElementById('imgModalCloseBtn');
    const viewport = document.getElementById('imgZoomViewport');
    const layer = document.getElementById('imgZoomLayer');
    const img = document.getElementById('imgModalSrc');
    const zoomPercent = document.getElementById('imgZoomPercent');

    if (viewport && layer && img) {
        dashboardZoomViewer = new ImageZoomViewer({
            viewport,
            layer,
            img,
            minScale: 0.6,
            maxScale: 12.0,
            onZoomChange: (scale) => {
                if (zoomPercent) {
                    zoomPercent.textContent = `${Math.round(scale * 100)}%`;
                }
            }
        });

        dashboardZoomViewer.bindControls({
            btnZoomIn: document.getElementById('btnImgZoomIn'),
            btnZoomOut: document.getElementById('btnImgZoomOut'),
            btnReset: document.getElementById('btnImgZoomReset'),
            levelPill: document.getElementById('btnImgZoomLevel'),
            btnFullscreen: document.getElementById('btnImgFullscreen'),
            modalDialog: document.getElementById('imgModalDialog')
        });
    }

    if (closeBtn) {
        closeBtn.addEventListener('click', closeImgModal);
    }

    if (modal) {
        modal.addEventListener('click', (e) => {
            if (e.target === modal) {
                closeImgModal();
            }
        });
    }

    document.addEventListener('keydown', (e) => {
        if (!modal || (!modal.classList.contains('active') && modal.style.display !== 'flex')) return;
        if (e.key === 'Escape') {
            closeImgModal();
        } else if (e.key === '+' || e.key === '=') {
            dashboardZoomViewer?.zoomIn();
        } else if (e.key === '-' || e.key === '_') {
            dashboardZoomViewer?.zoomOut();
        } else if (e.key === '0') {
            dashboardZoomViewer?.reset(true);
        }
    });
}

window.showImgModal = showImgModal;
window.closeImgModal = closeImgModal;

/**
 * Tải dữ liệu phiên điểm danh mới nhất
 */
async function loadDashboardData(suppressRedirect = false) {
    try {
        const res = await AttendanceAPI.getLatestSession();

        if (res && res.session) {
            currentSession = res.session;
            currentDetails = res.details || [];
        } else {
            currentSession = null;
            currentDetails = [];
        }

        updateHeaderInfo(currentSession);
        updateKPIs(currentSession, currentDetails);
        updateFilterBadgeCounts(currentDetails, activeGrade);
        renderAttendanceTable(currentDetails, activeGrade, activeStatus, searchKeyword, (id) => {
            openImageModal(id, currentDetails, async () => {
                await loadDashboardData(true);
            });
        });

    } catch (err) {
        console.error('Lỗi khi tải dữ liệu dashboard:', err);
    }
}

/**
 * Kích hoạt quét điểm danh toàn trường
 */
async function handleTriggerScan() {
    if (isScanning) {
        showToast('Hệ thống đang trong quá trình quét điểm danh!', 'warning');
        return;
    }

    const btn = document.getElementById('btnTriggerScan');

    try {
        isScanning = true;
        if (btn) {
            btn.disabled = true;
            btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Đang quét...';
        }

        const result = await progressModal.startAttendanceScan({
            onComplete: async () => {
                await loadDashboardData();
                await loadWeeklyTrendChart({}, currentSession);
            },
            onError: (err) => {
                showToast('Lỗi khi kích hoạt quét điểm danh: ' + (err.message || err), 'danger');
            }
        });

        if (result && result.success) {
            showToast('Đã hoàn tất phiên điểm danh 30 lớp!', 'success');
            await loadDashboardData();
            await loadWeeklyTrendChart({}, currentSession);
        } else if (result) {
            showToast(result.message || 'Quét điểm danh hoàn tất', 'info');
            await loadDashboardData();
            await loadWeeklyTrendChart({}, currentSession);
        }

    } catch (err) {
        console.error('Lỗi khi quét điểm danh:', err);
    } finally {
        isScanning = false;
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = 'Quét Điểm Danh';
        }
    }
}

if (typeof window !== 'undefined') {
    window.handleTriggerScan = handleTriggerScan;
    window.triggerAttendanceScan = handleTriggerScan;
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initDashboard);
} else {
    initDashboard();
}

let dashboardWindowResizeTimer = null;
window.addEventListener('resize', () => {
    if (dashboardWindowResizeTimer) clearTimeout(dashboardWindowResizeTimer);
    dashboardWindowResizeTimer = setTimeout(() => {
        resizeTrendChart();
    }, 150);
});
