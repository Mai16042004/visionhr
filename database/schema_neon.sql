-- VisionHR - Database Schema (Neon PostgreSQL)
-- Giữ nguyên file database/schema.sql gốc cho MySQL Workbench; file này dùng cho Neon PostgreSQL khi deploy.

DROP TABLE IF EXISTS nhat_ky_email CASCADE;
DROP TABLE IF EXISTS nhat_ky_he_thong CASCADE;
DROP TABLE IF EXISTS lich_lam_viec CASCADE;
DROP TABLE IF EXISTS bang_luong CASCADE;
DROP TABLE IF EXISTS don_tang_ca CASCADE;
DROP TABLE IF EXISTS don_nghi_phep CASCADE;
DROP TABLE IF EXISTS cham_cong CASCADE;
DROP TABLE IF EXISTS hop_dong_lao_dong CASCADE;
DROP TABLE IF EXISTS ca_lam_viec CASCADE;
DROP TABLE IF EXISTS tai_khoan CASCADE;
ALTER TABLE IF EXISTS phong_ban DROP CONSTRAINT IF EXISTS fk_phong_ban_truong_phong;
DROP TABLE IF EXISTS nhan_vien CASCADE;
DROP TABLE IF EXISTS phong_ban CASCADE;

-- 1. Bảng phòng ban
CREATE TABLE phong_ban (
  ma_phong_ban SERIAL PRIMARY KEY,
  ten_phong_ban VARCHAR(150) NOT NULL,
  ma_truong_phong INT NULL
);

-- 2. Bảng nhân viên
CREATE TABLE nhan_vien (
  ma_nhan_vien SERIAL PRIMARY KEY,
  ma_so VARCHAR(30) UNIQUE NOT NULL,
  ho_ten VARCHAR(150) NOT NULL,
  email VARCHAR(150) UNIQUE NOT NULL,
  so_dien_thoai VARCHAR(20),
  ma_phong_ban INT NULL REFERENCES phong_ban(ma_phong_ban) ON DELETE SET NULL,
  chuc_vu VARCHAR(100),
  bang_cap VARCHAR(100) NULL,
  chuyen_nganh VARCHAR(150) NULL,
  ngay_sinh DATE NULL,
  gioi_tinh VARCHAR(10) DEFAULT 'nam' CHECK (gioi_tinh IN ('nam', 'nu', 'khac')),
  so_cccd VARCHAR(20) NULL,
  dia_chi VARCHAR(255) NULL,
  trang_thai VARCHAR(20) DEFAULT 'dang_lam_viec' CHECK (trang_thai IN ('dang_lam_viec', 'da_nghi_viec')),
  ngay_vao_lam DATE,
  du_lieu_khuon_mat JSONB NULL
);

ALTER TABLE phong_ban
  ADD CONSTRAINT fk_phong_ban_truong_phong
  FOREIGN KEY (ma_truong_phong) REFERENCES nhan_vien(ma_nhan_vien) ON DELETE SET NULL;

-- 3. Tài khoản đăng nhập
CREATE TABLE tai_khoan (
  ma_tai_khoan SERIAL PRIMARY KEY,
  ho_ten VARCHAR(150) NOT NULL,
  email VARCHAR(150) UNIQUE NOT NULL,
  mat_khau_hash VARCHAR(255) NOT NULL,
  vai_tro VARCHAR(20) NOT NULL DEFAULT 'employee' CHECK (vai_tro IN ('admin', 'hr', 'manager', 'employee')),
  ma_nhan_vien INT NULL UNIQUE REFERENCES nhan_vien(ma_nhan_vien) ON DELETE SET NULL,
  ngay_tao TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 4. Bảng ca làm việc
CREATE TABLE ca_lam_viec (
  ma_ca SERIAL PRIMARY KEY,
  ten_ca VARCHAR(100) NOT NULL,
  gio_bat_dau TIME NOT NULL,
  gio_ket_thuc TIME NOT NULL,
  ma_phong_ban INT NULL REFERENCES phong_ban(ma_phong_ban) ON DELETE SET NULL
);

-- 5. Bảng chấm công
CREATE TABLE cham_cong (
  ma_cham_cong SERIAL PRIMARY KEY,
  ma_nhan_vien INT NOT NULL REFERENCES nhan_vien(ma_nhan_vien) ON DELETE CASCADE,
  ngay DATE NOT NULL,
  gio_vao TIME NULL,
  gio_ra TIME NULL,
  trang_thai VARCHAR(20) DEFAULT 'dung_gio' CHECK (trang_thai IN ('dung_gio', 'di_muon', 'vang_mat')),
  phuong_thuc VARCHAR(30) DEFAULT 'nhan_dien_khuon_mat' CHECK (phuong_thuc IN ('nhan_dien_khuon_mat', 'thu_cong')),
  anh_vao VARCHAR(255) NULL,
  anh_ra VARCHAR(255) NULL
);

-- 6. Bảng đơn nghỉ phép
CREATE TABLE don_nghi_phep (
  ma_don SERIAL PRIMARY KEY,
  ma_nhan_vien INT NOT NULL REFERENCES nhan_vien(ma_nhan_vien) ON DELETE CASCADE,
  loai_phep VARCHAR(50) NOT NULL,
  tu_ngay DATE NOT NULL,
  den_ngay DATE NOT NULL,
  ly_do VARCHAR(255),
  trang_thai VARCHAR(20) DEFAULT 'cho_duyet' CHECK (trang_thai IN ('cho_duyet', 'da_duyet', 'tu_choi')),
  ly_do_tu_choi TEXT NULL,
  ngay_tao TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 7. Bảng đơn đăng ký tăng ca (OT)
CREATE TABLE don_tang_ca (
  ma_don SERIAL PRIMARY KEY,
  ma_nhan_vien INT NOT NULL REFERENCES nhan_vien(ma_nhan_vien) ON DELETE CASCADE,
  ngay DATE NOT NULL,
  so_gio NUMERIC(4,1) NOT NULL,
  ly_do VARCHAR(255),
  trang_thai VARCHAR(20) DEFAULT 'cho_duyet' CHECK (trang_thai IN ('cho_duyet', 'da_duyet', 'tu_choi')),
  ly_do_tu_choi TEXT NULL,
  ngay_tao TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 8. Bảng lương
CREATE TABLE bang_luong (
  ma_bang_luong SERIAL PRIMARY KEY,
  ma_nhan_vien INT NOT NULL REFERENCES nhan_vien(ma_nhan_vien) ON DELETE CASCADE,
  thang VARCHAR(7) NOT NULL,
  luong_co_ban NUMERIC(12,2) NOT NULL,
  luong_tang_ca NUMERIC(12,2) DEFAULT 0,
  luong_thuc_nhan NUMERIC(12,2) NOT NULL,
  so_ngay_cong NUMERIC(4,1) DEFAULT 26.0,
  so_gio_ot NUMERIC(4,1) DEFAULT 0.0,
  khau_tru_bhxh NUMERIC(12,2) DEFAULT 0.00,
  phu_cap NUMERIC(12,2) DEFAULT 0.00,
  CONSTRAINT uq_emp_month UNIQUE (ma_nhan_vien, thang)
);

-- 9. Bảng lịch làm việc (phân ca)
CREATE TABLE lich_lam_viec (
  id SERIAL PRIMARY KEY,
  ma_nhan_vien INT NOT NULL REFERENCES nhan_vien(ma_nhan_vien) ON DELETE CASCADE,
  ma_ca INT NOT NULL REFERENCES ca_lam_viec(ma_ca) ON DELETE CASCADE,
  ngay_lam_viec DATE NOT NULL,
  ghi_chu VARCHAR(255) NULL,
  trang_thai VARCHAR(50) DEFAULT 'da_phan_cong',
  nguoi_phan_cong INT NULL,
  ngay_tao TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uk_emp_date_shift UNIQUE (ma_nhan_vien, ngay_lam_viec, ma_ca)
);

-- 10. Bảng hợp đồng lao động
CREATE TABLE hop_dong_lao_dong (
  ma_hop_dong SERIAL PRIMARY KEY,
  so_hop_dong VARCHAR(50) UNIQUE NOT NULL,
  ma_nhan_vien INT NOT NULL REFERENCES nhan_vien(ma_nhan_vien) ON DELETE CASCADE,
  loai_hop_dong VARCHAR(40) NOT NULL DEFAULT 'xac_dinh_thoi_han' CHECK (loai_hop_dong IN ('thu_viec', 'xac_dinh_thoi_han', 'khong_xac_dinh_thoi_han', 'thoi_vu')),
  ngay_ky DATE NOT NULL,
  ngay_hieu_luc DATE NOT NULL,
  ngay_het_han DATE NULL,
  luong_co_ban NUMERIC(12,2) NOT NULL DEFAULT 0,
  luong_dong_bao_hiem NUMERIC(12,2) NOT NULL DEFAULT 0,
  so_cong_chuan INT NOT NULL DEFAULT 26,
  so_ngay_phep_nam INT NOT NULL DEFAULT 12,
  phan_tram_luong INT NOT NULL DEFAULT 100,
  ma_ca INT NULL REFERENCES ca_lam_viec(ma_ca) ON DELETE SET NULL,
  chuc_danh VARCHAR(150) NULL,
  dia_diem_lam_viec VARCHAR(255) DEFAULT 'Trụ sở chính VisionHR',
  ghi_chu TEXT NULL,
  trang_thai VARCHAR(20) NOT NULL DEFAULT 'hieu_luc' CHECK (trang_thai IN ('hieu_luc', 'sap_het_han', 'het_han', 'da_cham_dut')),
  ngay_tao TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  ngay_cap_nhat TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 11. Nhật ký hệ thống (Audit log)
CREATE TABLE nhat_ky_he_thong (
  ma_nhat_ky SERIAL PRIMARY KEY,
  ma_tai_khoan INT NULL REFERENCES tai_khoan(ma_tai_khoan) ON DELETE SET NULL,
  hanh_dong VARCHAR(150) NOT NULL,
  chuc_nang VARCHAR(100) NOT NULL,
  ngay_tao TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 12. Nhật ký gửi Email
CREATE TABLE nhat_ky_email (
  ma_nhat_ky SERIAL PRIMARY KEY,
  nguoi_nhan VARCHAR(255) NOT NULL,
  tieu_de VARCHAR(255) NOT NULL,
  noi_dung TEXT NULL,
  loai_email VARCHAR(100) DEFAULT 'thong_bao',
  trang_thai VARCHAR(20) DEFAULT 'thanh_cong' CHECK (trang_thai IN ('thanh_cong', 'that_bai')),
  loi VARCHAR(255) NULL,
  ngay_gui TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

