# VisionHR — Hệ thống Quản trị Nhân sự

Web HRM với 4 vai trò (Admin, HR, Manager, Employee), tích hợp chấm công bằng nhận diện khuôn mặt và AI HR Agent.

## Cấu trúc dự án

```text
visionhr/
├── docs/                                   # Tài liệu dự án, sơ đồ thiết kế
│   └── diagrams/                           # Sơ đồ Use Case, Sequence, Activity
├── database/                               # Cơ sở dữ liệu MySQL
│   ├── schema.sql                          # Kịch bản khởi tạo bảng & quan hệ (DDL)
│   ├── seed.sql                            # Dữ liệu mẫu khởi tạo (DML)
│   └── diagrams/                           # Sơ đồ thực thể quan hệ ERD
│
├── server/                                 # BACKEND SERVICE (Node.js + Express + MySQL)
│   ├── .env.example                        # Mẫu cấu hình biến môi trường
│   ├── server.js                           # Điểm khởi chạy ứng dụng Express (Entry point)
│   ├── config/                             # Cấu hình hệ thống (Kết nối DB, JWT, Mailer...)
│   │   └── db.js
│   ├── models/                             # Tầng tương tác cơ sở dữ liệu (Data Access Layer)
│   ├── controllers/                        # Tầng điều khiển, xử lý logic nghiệp vụ
│   ├── routes/                             # Định tuyến API RESTful
│   │   ├── authRoutes.js                   # Xác thực, đăng nhập/đăng xuất
│   │   ├── employeeRoutes.js               # Quản lý hồ sơ nhân viên
│   │   ├── departmentRoutes.js             # Quản lý phòng ban, chức vụ
│   │   ├── attendanceRoutes.js             # Điểm danh, chấm công khuôn mặt
│   │   ├── shiftRoutes.js                  # Phân ca làm việc
│   │   ├── scheduleRoutes.js               # Lịch biểu làm việc
│   │   ├── leaveRoutes.js                  # Đơn xin nghỉ phép & phê duyệt
│   │   ├── overtimeRoutes.js               # Đăng ký & xét duyệt làm thêm giờ (OT)
│   │   ├── payrollRoutes.js                # Bảng lương & tính công tự động
│   │   ├── contractRoutes.js               # Hợp đồng lao động & email onboarding
│   │   ├── auditLogRoutes.js               # Nhật ký kiểm toán thao tác hệ thống
│   │   ├── reportRoutes.js                 # Báo cáo thống kê tổng hợp
│   │   ├── settingsRoutes.js               # Cấu hình tham số hệ thống & quy chế
│   │   ├── userRoutes.js                   # Quản lý tài khoản & phân vai trò
│   │   └── aiRoutes.js                     # Cầu nối gọi sang AI HR Agent / Vision
│   ├── middleware/                         # Middlewares (Xác thực JWT, Role-based Access, Upload...)
│   │   ├── authMiddleware.js
│   │   └── roleMiddleware.js
│   ├── services/                           # Logic nghiệp vụ cấp cao & tích hợp bên thứ ba
│   │   ├── faceRecognitionService.js       # Tích hợp FaceNet & Face Matching
│   │   ├── livenessService.js              # Tích hợp phát hiện thực thể sống (Liveness)
│   │   └── emailService.js                 # Gửi thư thông báo / Onboarding
│   ├── utils/                              # Các hàm tiện ích dùng chung (Helper, Formatters)
│   ├── uploads/                            # Thư mục lưu trữ file tạm / ảnh khuôn mặt
│   │
│   └── ai/                                 # AI SERVICE (Python FastAPI - Cổng 8001)
│       ├── service.py                      # Điểm khởi chạy FastAPI
│       ├── faceRecognition/                # Trích xuất vector khuôn mặt (FaceNet)
│       ├── liveness/                       # Kiểm tra chống giả mạo ảnh/video
│       ├── yolo/                           # Phát hiện vị trí khuôn mặt & căn chỉnh
│       └── roboflow/                       # Mô hình thị giác máy tính mở rộng
│
├── client/                                 # FRONTEND (React + Vite + TypeScript)
│   ├── index.html                          # File HTML gốc
│   ├── vite.config.js                      # Cấu hình Vite & API Proxy
│   ├── tsconfig.json                       # Cấu hình TypeScript
│   ├── src/
│   │   ├── main.tsx                        # Điểm khởi chạy React DOM
│   │   ├── App.tsx                         # Khai báo Routes & Điều hướng trang
│   │   ├── index.css                       # Global styles & Design tokens
│   │   ├── types/                          # Định nghĩa TypeScript Interfaces / Types
│   │   ├── store/                          # State management (Context / Zustand)
│   │   ├── layouts/                        # Bố cục giao diện dùng chung
│   │   │   └── DashboardLayout.tsx         # Sidebar, Header, Breadcrumbs, Notifications
│   │   ├── components/                     # Components dùng chung (Reusable UI)
│   │   │   ├── Navbar/
│   │   │   ├── Sidebar/
│   │   │   ├── CameraModal/                # Modal quét mặt chấm công
│   │   │   └── OnboardingEmailModal/       # Modal soạn & gửi thư chào đón nhân viên
│   │   ├── pages/                          # Các màn hình chức năng chính
│   │   │   ├── Dashboard/                  # Bảng điều khiển tổng quan (4 vai trò)
│   │   │   ├── Login/                      # Màn hình đăng nhập hệ thống
│   │   │   ├── Employees/                  # Danh sách & chi tiết hồ sơ nhân sự
│   │   │   ├── Departments/                # Cơ cấu tổ chức & phòng ban
│   │   │   ├── Attendance/                 # Chấm công camera & bảng chấm công
│   │   │   ├── Shifts/                     # Cấu hình ca làm việc
│   │   │   ├── MySchedule/                 # Lịch làm việc cá nhân / phòng ban
│   │   │   ├── Leave/                      # Quản lý & phê duyệt đơn nghỉ phép
│   │   │   ├── Overtime/                   # Đăng ký & xét duyệt tăng ca
│   │   │   ├── Contracts/                  # Quản lý hợp đồng lao động & phụ lục
│   │   │   ├── Payroll/                    # Bảng lương & phiếu lương cá nhân
│   │   │   ├── Reports/                    # Báo cáo thống kê nhân sự, biến động
│   │   │   ├── AIHR/                       # Trợ lý ảo AI HR Agent hỗ trợ giải đáp quy chế
│   │   │   ├── AuditLog/                   # Xem lịch sử tác vụ & bảo mật
│   │   │   ├── Settings/                   # Thiết lập cấu hình hệ thống & quy định
│   │   │   ├── Users/                      # Quản trị tài khoản & phân vai trò
│   │   │   └── MyProfile/                  # Thông tin tài khoản cá nhân
│   │   ├── services/                       # API Services (Axios gọi Backend)
│   │   └── utils/                          # Hàm format tiền tệ, ngày giờ, validation
│   └── public/                             # Tài nguyên tĩnh (Logo, favicon, icons)
│
├── Quy_Che_Luong_Ca_Lam_Viec_Va_Nghi_Phep_VisionHR.docx # Văn bản quy chế áp dụng vào AI HR
└── README.md                               # Hướng dẫn dự án
```

## Cài đặt & chạy thử

### 1. Database
```bash
mysql -u root -p < database/schema.sql
mysql -u root -p < database/seed.sql
```
Tài khoản demo (mật khẩu cho tất cả: `123456`):
- admin@visionhr.vn (role: admin)
- binh.tran@visionhr.vn (role: hr)
- manager@visionhr.vn (role: manager)
- an.nguyen@visionhr.vn (role: employee)

### 🔑 Danh sách tài khoản TEST & DEMO ĐỒ ÁN (Đồng bộ 100% với Database)

> 💡 **Tất cả tài khoản dưới đây đều dùng mật khẩu chung: `123456`**  
> Chức vụ hệ thống đã được chuẩn hóa gọn gàng thành **2 cấp**: **"Trưởng phòng"** (Quản lý) và **"Nhân viên"**.

#### 1. Tài khoản Quản trị & Trưởng các Bộ phận (Admin / HR / Manager)

| STT | Họ và tên | Phòng ban | Chức vụ | Vai trò hệ thống | Email đăng nhập | Mật khẩu |
| :---: | :--- | :--- | :---: | :---: | :--- | :---: |
| 1 | **Quản trị viên** | Toàn hệ thống | Quản trị | **admin** | `admin@visionhr.vn` | `123456` |
| 2 | **Trần Thị Bình** | Hành chính - Nhân sự (HR) | Trưởng phòng | **hr** | `binh.tran@visionhr.vn` | `123456` |
| 3 | **Nguyễn Văn An** | Kỹ thuật & Công nghệ (IT) | Trưởng phòng | **manager** | `an.nguyen@visionhr.vn` | `123456` |
| 4 | **Lê Văn Cường** | Kinh doanh (Sales) | Trưởng phòng | **manager** | `cuong.le@visionhr.vn` | `123456` |
| 5 | **Lê Hoàng Việt** | Marketing & Truyền thông | Trưởng phòng | **manager** | `ql.kinhdoanh@visionhr.vn` | `123456` |

---

#### 2. Tài khoản Nhân viên các Bộ phận (Role `employee`)

| STT | Mã NV | Họ và tên | Phòng ban | Chức vụ | Email đăng nhập | Mật khẩu |
| :---: | :---: | :--- | :--- | :---: | :--- | :---: |
| 1 | **NV004** | **Nguyễn Thị Hồng Mai** ⭐ | **Kinh doanh (Sales)** | **Nhân viên** | `nguyenmai2005qb@gmail.com` | `123456` |
| 2 | NV008 | Lý Thị Tuyết Mai | Kinh doanh (Sales) | Nhân viên | `mai.ltt@visionhr.vn` | `123456` |
| 3 | NV017 | Vũ Thị Mai Hương | Kinh doanh (Sales) | Nhân viên | `huong.vtm@visionhr.vn` | `123456` |
| 4 | NV018 | Hoàng Gia Huy | Kinh doanh (Sales) | Nhân viên | `huy.hg@visionhr.vn` | `123456` |
| 5 | NV019 | Ngô Thanh Tùng | Kinh doanh (Sales) | Nhân viên | `tung.nt@visionhr.vn` | `123456` |
| 6 | NV020 | Bùi Khánh Linh | Kinh doanh (Sales) | Nhân viên | `linh.bk@visionhr.vn` | `123456` |
| 7 | NV009 | Đỗ Ngọc Ánh | Kỹ thuật & Công nghệ (IT) | Nhân viên | `anh.dn@visionhr.vn` | `123456` |
| 8 | NV011 | Lê Thị Phương Thảo | Kỹ thuật & Công nghệ (IT) | Nhân viên | `thao.ltp@visionhr.vn` | `123456` |
| 9 | NV013 | Phạm Thị Dung | Kỹ thuật & Công nghệ (IT) | Nhân viên | `dungpt1@dau.edu.vn` | `123456` |
| 10 | NV014 | Nguyễn Hoàng Nam | Kỹ thuật & Công nghệ (IT) | Nhân viên | `nam.nh@visionhr.vn` | `123456` |
| 11 | NV015 | Phạm Quốc Bảo | Kỹ thuật & Công nghệ (IT) | Nhân viên | `bao.pq@visionhr.vn` | `123456` |
| 12 | NV016 | Nguyễn Tuấn Kiệt | Kỹ thuật & Công nghệ (IT) | Nhân viên | `kiet.nt@visionhr.vn` | `123456` |
| 13 | NV005 | Hồ Ngọc Bích | Hành chính - Nhân sự (HR) | Nhân viên | `bich.hn@visionhr.vn` | `123456` |
| 14 | NV021 | Nguyễn Thị Thu Hà | Hành chính - Nhân sự (HR) | Nhân viên | `ql.nhansu@visionhr.vn` | `123456` |
| 15 | NV022 | Đặng Minh Châu | Hành chính - Nhân sự (HR) | Nhân viên | `chau.dm@visionhr.vn` | `123456` |
| 16 | NV023 | Trịnh Quốc Khánh | Hành chính - Nhân sự (HR) | Nhân viên | `khanh.tq@visionhr.vn` | `123456` |
| 17 | NV024 | Phan Thanh Trúc | Hành chính - Nhân sự (HR) | Nhân viên | `truc.pt@visionhr.vn` | `123456` |
| 18 | NV006 | Nguyễn Minh Anh | Marketing & Truyền thông | Nhân viên | `anh.nm@visionhr.vn` | `123456` |

> Nhân viên do bạn tự thêm trên giao diện sẽ dùng mật khẩu được sinh ở form "Thêm nhân viên" (dạng `VisionHR@xxxx`) và được gửi qua email — không nằm trong bảng này.

### 2. Server (backend)
```bash
cd server
cp .env.example .env|| copy .env.example .env   # rồi chỉnh thông tin DB_HOST/DB_USER/DB_PASSWORD cho đúng máy bạn
npm install
npm run dev             # chạy tại http://localhost:5000
```

### 3. Client (frontend)
```bash
cd client
npm install
npm run dev              # chạy tại http://localhost:5173, tự proxy /api sang server:5000
```

## Bộ 3 Công Nghệ AI Điểm Danh (FaceNet, Face Matching, Liveness Detection)

`server/services/faceRecognitionService.js` và `livenessService.js` gọi sang **AI service Python FastAPI** (biến `AI_SERVICE_URL` trong `.env`, mặc định `http://localhost:8001`):

- **FaceNet**: Trích xuất vector đặc trưng hình học khuôn mặt chuẩn hóa 128/512 chiều.
- **Face Matching**: Tính độ tương đồng Cosine Similarity giữa vector khuôn mặt quét với hồ sơ nhân viên trong cơ sở dữ liệu.
- **Liveness Detection**: Kiểm tra tính sống (người thật đang đứng trước camera) để chống giả mạo ảnh in, màn hình điện thoại hoặc video.

Các API endpoint chính của AI Service (`server/ai/service.py`):
- `POST /detect-face` → Phát hiện khuôn mặt trong khung hình camera.
- `POST /match-face` → So khớp vector khuôn mặt với danh sách nhân viên.
- `POST /liveness-check` → Xác thực thực thể sống chống gian lận.
- `POST /check-duplicate-face` → Kiểm tra khuôn mặt đã được gán cho nhân viên khác chưa khi đăng ký.

## Phân quyền

Xem chi tiết ma trận quyền theo module trong tài liệu kiến trúc đã gửi trước đó.
Phân quyền được kiểm tra ở **cả 2 lớp**:
- Frontend: ẩn/hiện menu & route (`Sidebar.jsx`, `ProtectedRoute.jsx`)
- Backend: `roleMiddleware.js` chặn API theo role — đây mới là lớp bảo mật thật sự


 "127.0.0.1",     // Máy cá nhân của bạn (Localhost IPv4 - để luôn test được trên máy tính)
    "::1",           // Máy cá nhân của bạn (Localhost IPv6)
    "localhost",     // Tên miền nội bộ máy dev
    "192.168.1.",    // Dải Wifi phổ biến nhất ở Việt Nam (Modem Viettel, FPT, VNPT)
    "192.168.0.",    // Dải Wifi phổ biến thứ 2 (Modem TP-Link, Tenda)
    "192.168.43.",   // Dải Wifi khi điện thoại Android (Samsung, Xiaomi, Oppo...) phát 4G
    "172.20.10.",    // Dải Wifi khi điện thoại iPhone phát 4G (Personal Hotspot)
    "192.168.137.",  // Dải Wifi khi máy tính Windows phát Mobile Hotspot
    "10.0.0.",       // Dải mạng nội bộ doanh nghiệp lớn (Class A)
    "172.16."        // Dải mạng nội bộ văn phòng công ty (Class B)

mã kích hoạt
    VISIONHR-GATE-KIOSK-2026 