/**
 * =====================================================
 * APP SHELL CONTROLLER - Sidebar, Navigation, Layout
 * =====================================================
 */

class AppShell {
  constructor() {
    this.sidebar = null;
    this.sidebarOverlay = null;
    this.toggleBtn = null;
    this.mobileMenuBtn = null;
    this.isCollapsed = this.getCollapsedState();
    this.isMobile = window.innerWidth <= 1024;

    this.init();
  }

  init() {
    this.sidebar = document.querySelector('.app-sidebar');
    this.sidebarOverlay = document.querySelector('.sidebar-overlay');
    this.toggleBtn = document.querySelector('.sidebar-toggle-btn');
    
    // Auto-create overlay if missing
    if (!this.sidebarOverlay) {
      const overlay = document.createElement('div');
      overlay.className = 'sidebar-overlay';
      document.body.appendChild(overlay);
      this.sidebarOverlay = overlay;
    }

    // Tự động tạo thanh điều hướng Mobile Topbar tiêu chuẩn (tránh che tiêu đề nội dung)
    let mobileTopbar = document.querySelector('.mobile-topbar');
    if (!mobileTopbar) {
      mobileTopbar = document.createElement('header');
      mobileTopbar.className = 'mobile-topbar';
      mobileTopbar.innerHTML = `
        <div class="mobile-topbar-left">
          <button type="button" class="mobile-menu-btn" title="Mở Menu Điều Hướng" aria-label="Mở Menu Điều Hướng">
            <i class="fa-solid fa-bars"></i>
          </button>
          <div class="mobile-topbar-brand">
            <div class="mobile-brand-logo">ĐC</div>
            <div class="mobile-brand-text">
              <span class="mobile-brand-title">THPT ĐIỀU CẢI</span>
              <span class="mobile-brand-subtitle">AI CAMERA</span>
            </div>
          </div>
        </div>
        <div class="mobile-topbar-right">
          <div class="mobile-user-avatar" id="mobileUserAvatar" title="Thông tin tài khoản">A</div>
        </div>
      `;
      document.body.prepend(mobileTopbar);
    }
    this.mobileTopbar = mobileTopbar;
    this.mobileMenuBtn = mobileTopbar.querySelector('.mobile-menu-btn');

    // Chạm vào avatar trên mobile topbar để mở nhanh menu điều hướng
    const mobileAvatar = mobileTopbar.querySelector('#mobileUserAvatar');
    if (mobileAvatar) {
      mobileAvatar.addEventListener('click', () => this.toggleMobileSidebar());
    }

    if (!this.sidebar) return;

    // Tự động render menu điều hướng từ 1 nguồn cấu hình duy nhất (Single Source of Truth)
    this.renderFullSidebar();

    // Apply initial state (sidebar luôn mở rộng đầy đủ)
    this.sidebar?.classList.remove('collapsed');
    this.isCollapsed = false;

    // Setup event listeners
    this.setupEventListeners();
    this.handleResize();
    this.setupUserNav();
  }

  renderFullSidebar() {
    if (!this.sidebar) return;

    // Gỡ bỏ hoàn toàn nút thu gọn sidebar nếu còn tồn tại
    this.sidebar.querySelectorAll('.sidebar-collapse-btn, #sidebarCollapseBtn').forEach(b => b.remove());

    const existingHeader = this.sidebar.querySelector('.sidebar-header');

    // Nếu thẻ sidebar rỗng thì tự động tạo đầy đủ cấu trúc khung
    if (!existingHeader) {
      this.sidebar.innerHTML = `
        <div class="sidebar-header">
            <div class="sidebar-logo">ĐC</div>
            <div class="sidebar-brand-text">
                <span class="brand-title">THPT ĐIỀU CẢI</span>
                <span class="brand-subtitle">AI CAMERA</span>
            </div>
        </div>
        <nav class="sidebar-nav">
            <ul class="sidebar-nav-list"></ul>
        </nav>
        <div class="sidebar-footer">
            <div class="sidebar-user-profile" id="sidebarUserProfile" title="Thông tin tài khoản">
                <div class="sidebar-user-avatar" id="sidebarUserAvatar">A</div>
                <div class="sidebar-user-info">
                    <span class="sidebar-user-name" id="sidebarUserName">Người Dùng</span>
                    <span class="sidebar-user-role" id="sidebarUserRole">---</span>
                </div>
                <button class="sidebar-logout-btn" type="button" id="sidebarLogoutBtn" title="Đăng Xuất">
                    <i class="fa-solid fa-right-from-bracket"></i>
                </button>
            </div>
        </div>
      `;
    }

    this.renderSidebarNav();
  }

  renderSidebarNav() {
    if (!this.sidebar) return;
    const navList = this.sidebar.querySelector('.sidebar-nav-list');
    if (!navList) return;

    // CẤU HÌNH TẬP TRUNG TẤT CẢ CÁC TABS MENU CỦA HỆ THỐNG (Chỉ cần sửa tại đây sẽ tự động áp dụng mọi trang)
    const NAV_ITEMS = [
      { href: 'index.html', icon: 'fa-chart-line', text: 'Dashboard' },
      { href: 'classrooms.html', icon: 'fa-chalkboard-user', text: 'Quản lý điểm danh' },
      { href: 'classes.html', icon: 'fa-school', text: 'Quản lý lớp học' },
      { href: 'schedule.html', icon: 'fa-calendar-days', text: 'Lịch Quét' },
      { href: 'cameras.html', icon: 'fa-video', text: 'Quản lý camera' },
      { href: 'reports.html', icon: 'fa-file-excel', text: 'Báo Cáo & Dữ Liệu' },
      { href: 'notifications.html', icon: 'fa-paper-plane', text: 'Thông Báo' },
      // { href: 'stream-config.html', icon: 'fa-tower-broadcast', text: 'Cấu hình Stream' },
      // { href: 'ai-test.html', icon: 'fa-flask-vial', text: 'Thử Nghiệm AI' },
      { href: 'settings.html', icon: 'fa-gear', text: 'Cài Đặt', adminOnly: true }
    ];

    const currentPath = window.location.pathname.toLowerCase();
    const role = (window.currentUser && window.currentUser.role) || localStorage.getItem('currentUserRole');
    const isAdmin = role === 'admin';

    // Nhân viên (staff) sẽ KHÔNG hiển thị tab quản trị viên (adminOnly)
    const visibleItems = NAV_ITEMS.filter(item => !item.adminOnly || isAdmin);

    navList.innerHTML = visibleItems.map(item => {
      const pageName = item.href.replace('.html', '').toLowerCase();
      const isHome = (currentPath === '/' || currentPath === '' || currentPath.endsWith('/index.html') || currentPath.endsWith('/index')) && pageName === 'index';
      const isSettings = (pageName === 'settings') && (currentPath.includes('settings') || currentPath.includes('users'));
      const isSchedule = (pageName === 'schedule') && (currentPath.includes('schedule'));
      const isActive = isHome || isSettings || isSchedule || (pageName !== 'index' && currentPath.includes(pageName)) || currentPath.includes(item.href.toLowerCase());
      const adminClass = item.adminOnly ? ' nav-admin-only is-visible' : '';
      const activeClass = isActive ? ' active' : '';

      return `
        <li class="sidebar-nav-item${adminClass}">
            <a href="${item.href}" class="sidebar-nav-link${activeClass}" title="${item.text}">
                <span class="sidebar-nav-icon"><i class="fa-solid ${item.icon}"></i></span>
                <span class="sidebar-nav-text">${item.text}</span>
            </a>
        </li>
      `;
    }).join('');

    // Đồng bộ trạng thái ẩn/hiện cho các phần tử nav-admin-only tĩnh nếu còn trên DOM
    try {
      document.querySelectorAll('.nav-admin-only').forEach(el => {
        el.hidden = !isAdmin;
        if (isAdmin) {
          el.classList.add('is-visible');
        } else {
          el.classList.remove('is-visible');
        }
      });
    } catch (e) {}
  }

  setupUserNav() {
    // Setup logout button (sidebar and header fallback)
    const logoutBtns = document.querySelectorAll('#sidebarLogoutBtn, #headerLogoutBtn');
    logoutBtns.forEach(btn => {
      btn.addEventListener('click', () => this.handleLogout());
    });

    // Display current user info
    this.displayUserInfo();
  }

  async displayUserInfo() {
    try {
      // Get current user from global window object (set by auth-guard)
      const user = window.currentUser;
      if (!user) return;

      const nameEls = document.querySelectorAll('#sidebarUserName, #headerUserName');
      const roleEls = document.querySelectorAll('#sidebarUserRole, #headerUserRole');
      const avatarEls = document.querySelectorAll('#sidebarUserAvatar, #headerUserAvatar, #mobileUserAvatar');

      const displayName = user.full_name || user.email || (user.role === 'admin' ? 'Admin' : 'Nhân Viên');
      const displayRole = user.role === 'admin' ? 'Quản Trị Viên' : 'Nhân Viên';
      const initial = displayName.charAt(0).toUpperCase();

      nameEls.forEach(el => {
        el.textContent = displayName;
        el.title = `${displayName} (${user.email || ''})`;
      });

      roleEls.forEach(el => {
        el.textContent = displayRole;
      });

      avatarEls.forEach(el => {
        el.textContent = initial;
        el.title = `${displayName} (${displayRole})`;
      });

      // Tự động render lại sidebar nav nếu vai trò người dùng thay đổi
      this.renderSidebarNav();
    } catch (err) {
      console.error('Failed to display user info:', err);
    }
  }

  async handleLogout() {
    if (!confirm('Bạn có chắc chắn muốn đăng xuất?')) return;

    try {
      const response = await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'include',
      });

      try {
        localStorage.removeItem('currentUserRole');
        localStorage.removeItem('currentUser');
      } catch (e) {}

      if (response.ok) {
        window.location.href = '/login.html';
      } else {
        alert('Không thể đăng xuất. Vui lòng thử lại.');
      }
    } catch (err) {
      console.error('Logout error:', err);
      try {
        localStorage.removeItem('currentUserRole');
        localStorage.removeItem('currentUser');
      } catch (e) {}
      alert('Lỗi kết nối. Vui lòng thử lại.');
    }
  }

  setupEventListeners() {
    // Toggle button (hỗ trợ cả nút collapse trong header và toggle button ngoài)
    const handleToggle = (e) => {
      if (e) e.stopPropagation();
      this.toggleSidebar();
    };

    if (this.toggleBtn) {
      this.toggleBtn.addEventListener('click', handleToggle);
    }

    const collapseBtns = document.querySelectorAll('.sidebar-collapse-btn, #sidebarCollapseBtn');
    collapseBtns.forEach(btn => btn.addEventListener('click', handleToggle));

    // Mở rộng sidebar khi click vào logo hoặc header lúc đang collapsed
    const sHeader = this.sidebar?.querySelector('.sidebar-header');
    if (sHeader) {
      sHeader.addEventListener('click', (e) => {
        if (this.isCollapsed && !this.isMobile && !e.target.closest('.sidebar-collapse-btn')) {
          this.toggleSidebar();
        }
      });
    }

    // Mobile menu button
    if (this.mobileMenuBtn) {
      this.mobileMenuBtn.addEventListener('click', () => this.toggleMobileSidebar());
    }

    // Overlay click (mobile)
    if (this.sidebarOverlay) {
      this.sidebarOverlay.addEventListener('click', () => this.closeMobileSidebar());
    }

    // Window resize
    window.addEventListener('resize', () => this.handleResize());

    // Close mobile sidebar on nav link click
    const navLinks = this.sidebar?.querySelectorAll('.sidebar-nav-link');
    navLinks?.forEach(link => {
      link.addEventListener('click', () => {
        if (this.isMobile) {
          this.closeMobileSidebar();
        }
      });
    });
  }

  toggleSidebar() {
    if (this.isMobile) {
      this.toggleMobileSidebar();
    } else {
      this.isCollapsed = !this.isCollapsed;
      this.sidebar?.classList.toggle('collapsed');
      this.saveCollapsedState(this.isCollapsed);
    }
  }

  toggleMobileSidebar() {
    this.sidebar?.classList.toggle('mobile-open');
    this.sidebarOverlay?.classList.toggle('active');
    document.body.style.overflow = this.sidebar?.classList.contains('mobile-open') ? 'hidden' : '';
  }

  closeMobileSidebar() {
    this.sidebar?.classList.remove('mobile-open');
    this.sidebarOverlay?.classList.remove('active');
    document.body.style.overflow = '';
  }

  handleResize() {
    const wasMobile = this.isMobile;
    this.isMobile = window.innerWidth <= 1024;

    if (wasMobile !== this.isMobile) {
      // Reset states when switching between mobile/desktop
      if (this.isMobile) {
        this.sidebar?.classList.remove('collapsed');
        this.closeMobileSidebar();
      } else {
        this.closeMobileSidebar();
        if (this.isCollapsed) {
          this.sidebar?.classList.add('collapsed');
        }
      }
    }
  }

  setActiveNavItem() {
    const currentPath = window.location.pathname;
    const navLinks = document.querySelectorAll('.sidebar-nav-link');

    navLinks.forEach(link => {
      const href = link.getAttribute('href');
      if (!href) return;
      const pageName = href.replace('.html', '');
      const isHome = (currentPath === '/' || currentPath === '' || currentPath.endsWith('/index.html')) && pageName === 'index';
      const isSettings = (pageName === 'settings') && (currentPath.includes('settings') || currentPath.includes('users'));
      const isSchedule = (pageName === 'schedule') && (currentPath.includes('schedule'));
      if (isHome || isSettings || isSchedule || (pageName !== 'index' && currentPath.includes(pageName)) || currentPath.includes(href)) {
        link.classList.add('active');
      } else {
        link.classList.remove('active');
      }
    });
  }

  getCollapsedState() {
    try {
      localStorage.removeItem('sidebar-collapsed');
    } catch (e) {}
    return false;
  }

  saveCollapsedState(isCollapsed) {
    // Không lưu trạng thái thu gọn - sidebar luôn mở
  }
}

// Auto-initialize when DOM is ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    window.appShell = new AppShell();
  });
} else {
  window.appShell = new AppShell();
}
// Attach to window for global access
window.AppShell = AppShell;
