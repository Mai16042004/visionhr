import base64
import json
import os
import cv2
import numpy as np
import onnxruntime as ort
import uvicorn
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from typing import Optional, List, Dict, Any

# ─── MiniFASNetV2 ONNX (Passive PAD Anti-Spoofing) ───────────────────────────
PAD_MODEL_PATH = os.path.join(os.path.dirname(__file__), "models", "2.7_80x80_MiniFASNetV2.onnx")
PAD_THRESHOLD = 0.78
_pad_session = None
try:
    if os.path.exists(PAD_MODEL_PATH):
        _pad_session = ort.InferenceSession(PAD_MODEL_PATH, providers=["CPUExecutionProvider"])
        print(f"[VisionHR] [OK] MiniFASNetV2 PAD ONNX loaded: {PAD_MODEL_PATH}")
    else:
        print(f"[VisionHR] [WARN] MiniFASNetV2 ONNX not found at {PAD_MODEL_PATH}")
except Exception as e:
    _pad_session = None
    print(f"[VisionHR] [WARN] Failed to load MiniFASNetV2 ONNX: {e}")

# ─── InsightFace / ArcFace ───────────────────────────────────────────────────
try:
    import insightface
    from insightface.app import FaceAnalysis
    _app = FaceAnalysis(name="buffalo_sc", providers=["CPUExecutionProvider"])
    _app.prepare(ctx_id=0, det_size=(320, 320))
    USE_INSIGHTFACE = True
    print("[VisionHR] [OK] InsightFace (buffalo_sc / ArcFace) loaded successfully with det_size=(320,320)")
except Exception as e:
    USE_INSIGHTFACE = False
    print(f"[VisionHR] [WARN] InsightFace not available ({e}), falling back to OpenCV Haar+Histogram")
    _face_cascade = (
        cv2.CascadeClassifier(cv2.data.haarcascades + "haarcascade_frontalface_default.xml")
        if hasattr(cv2, "CascadeClassifier") and hasattr(cv2, "data")
        else None
    )

# ─── FastAPI setup ────────────────────────────────────────────────────────────
app = FastAPI(title="VisionHR AI Service", version="3.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ─── Pydantic models ──────────────────────────────────────────────────────────
class ImagePayload(BaseModel):
    imageBase64: str

class LivenessPayload(BaseModel):
    imageBase64: str
    secondImageBase64: Optional[str] = None

class MatchPayload(BaseModel):
    croppedFace: str
    candidates: Optional[List[Dict[str, Any]]] = None
    embedding: Optional[List[float]] = None
    secondCroppedFace: Optional[str] = None
    secondEmbedding: Optional[List[float]] = None
    mode: Optional[str] = None
    threshold: Optional[float] = None
    margin: Optional[float] = None

class CheckDuplicatePayload(BaseModel):
    imageBase64: str
    candidates: Optional[List[Dict[str, Any]]] = None
    targetEmployeeId: Optional[int] = None

# ─── Helpers ──────────────────────────────────────────────────────────────────
def decode_base64_image(base64_str: str) -> Optional[np.ndarray]:
    """Giải mã chuỗi ảnh base64 (có hoặc không có tiền tố data URI) sang ảnh BGR OpenCV."""
    try:
        if not base64_str:
            return None
        if "," in base64_str:
            base64_str = base64_str.split(",")[1]
        image_bytes = base64.b64decode(base64_str)
        np_arr = np.frombuffer(image_bytes, np.uint8)
        return cv2.imdecode(np_arr, cv2.IMREAD_COLOR)
    except Exception:
        return None

def encode_image_base64(image: np.ndarray) -> str:
    """Mã hóa ảnh OpenCV BGR sang chuỗi Data URI JPEG base64."""
    _, buffer = cv2.imencode(".jpg", image, [int(cv2.IMWRITE_JPEG_QUALITY), 95])
    return f"data:image/jpeg;base64,{base64.b64encode(buffer).decode('utf-8')}"

def extract_faces(img: np.ndarray):
    """Phát hiện khuôn mặt đa tỷ lệ (hỗ trợ cả ảnh thẻ crop nhỏ và webcam toàn cảnh)"""
    if not USE_INSIGHTFACE or img is None:
        return []
    faces = _app.get(img)
    if not faces:
        h, w = img.shape[:2]
        if min(h, w) < 200 or max(h, w) < 320:
            scale = 320.0 / min(h, w)
            resized = cv2.resize(img, (int(w * scale), int(h * scale)))
            faces = _app.get(resized)
    return faces

def filter_valid_faces(faces, img_shape):
    """Lọc bỏ nhiễu quá nhỏ, giữ lại các khuôn mặt thực sự xuất hiện trong khung hình."""
    if not faces:
        return []
    h, w = img_shape[:2]
    min_w = max(24.0, w * 0.045)
    min_h = max(24.0, h * 0.045)
    valid = []
    for f in faces:
        score = float(getattr(f, "det_score", 1.0))
        bw = float(f.bbox[2] - f.bbox[0])
        bh = float(f.bbox[3] - f.bbox[1])
        if score >= 0.45 and bw >= min_w and bh >= min_h:
            valid.append(f)
    return valid if valid else faces

def _opencv_detect_faces(img: np.ndarray):
    """Phát hiện tất cả khuôn mặt trong chế độ dự phòng OpenCV."""
    if img is None or _face_cascade is None:
        return []
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    faces = _face_cascade.detectMultiScale(gray, 1.08, 4, minSize=(45, 45))
    return list(faces) if len(faces) > 0 else []

def enhance_low_light(img: np.ndarray) -> np.ndarray:
    """Tăng cường ánh sáng thông minh (Gamma thích ứng + CLAHE) cho phòng tối và giảm lóa kính cận."""
    if img is None or img.size == 0:
        return img
    try:
        ycrcb = cv2.cvtColor(img, cv2.COLOR_BGR2YCrCb)
        y_chan = ycrcb[:, :, 0]
        mean_y = float(np.mean(y_chan))

        # 1. Bù sáng Gamma thích ứng khi môi trường thiếu sáng (mean_y < 130)
        if mean_y < 130.0:
            gamma = float(np.clip(np.log(128.0 / 255.0) / np.log(max(mean_y, 18.0) / 255.0), 0.42, 0.92))
            lut = np.array([((i / 255.0) ** gamma) * 255 for i in range(256)]).astype("uint8")
            y_chan = cv2.LUT(y_chan, lut)

        # 2. Cân bằng tương phản cục bộ CLAHE giúp rõ nét vùng mắt đeo kính
        clahe = cv2.createCLAHE(clipLimit=2.2, tileGridSize=(8, 8))
        ycrcb[:, :, 0] = clahe.apply(y_chan)
        enhanced = cv2.cvtColor(ycrcb, cv2.COLOR_YCrCb2BGR)
        return enhanced
    except Exception:
        return img

def get_embedding(img: np.ndarray, try_enhance: bool = True) -> Optional[np.ndarray]:
    """Lấy ArcFace embedding 512-dim cho khuôn mặt lớn nhất trong ảnh."""
    if not USE_INSIGHTFACE or img is None:
        return None
    try:
        # Nếu ảnh tối (mean luminance < 110), ưu tiên cân bằng sáng trước khi trích xuất để tăng độ chính xác
        gray_check = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
        mean_lum = float(np.mean(gray_check))
        work_img = enhance_low_light(img) if (try_enhance and mean_lum < 110.0) else img

        faces = extract_faces(work_img)
        if not faces and try_enhance:
            enhanced = enhance_low_light(img)
            faces = extract_faces(enhanced)
        if not faces and work_img is not img:
            faces = extract_faces(img)
        if not faces:
            return None
        face = max(faces, key=lambda f: (f.bbox[2] - f.bbox[0]) * (f.bbox[3] - f.bbox[1]))
        return face.normed_embedding  # vector L2-normalized, shape (512,)
    except Exception:
        return None

def cosine_similarity(a: np.ndarray, b: np.ndarray) -> float:
    """Cosine similarity giữa 2 embedding đã normalize → range [-1, 1]."""
    return float(np.dot(a, b))

def get_candidate_image_str(cand: dict) -> Optional[str]:
    """Trích xuất chuỗi ảnh base64 từ trường dữ liệu khuôn mặt của ứng viên."""
    raw = cand.get("face_data") or cand.get("du_lieu_khuon_mat")
    if isinstance(raw, dict):
        return raw.get("image")
    elif isinstance(raw, str):
        try:
            return json.loads(raw).get("image")
        except Exception:
            return raw
    return None

# ─── Fallback OpenCV (khi không có InsightFace) ──────────────────────────────
def _opencv_extract_features(img: np.ndarray):
    """Trích xuất đặc trưng cục bộ OpenCV (histogram lưới, gradient, dHash) làm phương án dự phòng."""
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    resized = cv2.resize(gray, (128, 128))
    eq = cv2.equalizeHist(resized)
    cell_h, cell_w = 32, 32
    grid_hists = []
    for r in range(4):
        for c in range(4):
            cell = eq[r*cell_h:(r+1)*cell_h, c*cell_w:(c+1)*cell_w]
            hist = cv2.calcHist([cell], [0], None, [16], [0, 256])
            cv2.normalize(hist, hist, 0, 1, cv2.NORM_MINMAX)
            grid_hists.append(hist.flatten())
    spatial_vec = np.concatenate(grid_hists)
    sobelx = cv2.Sobel(eq, cv2.CV_64F, 1, 0, ksize=3)
    sobely = cv2.Sobel(eq, cv2.CV_64F, 0, 1, ksize=3)
    grad_mag = np.uint8(np.clip(cv2.magnitude(sobelx, sobely), 0, 255))
    grad_hist = cv2.calcHist([grad_mag], [0], None, [64], [0, 256])
    cv2.normalize(grad_hist, grad_hist, 0, 1, cv2.NORM_MINMAX)
    grad_vec = grad_hist.flatten()
    small = cv2.resize(gray, (9, 8))
    dhash = (small[:, 1:] > small[:, :-1]).flatten()
    return eq, spatial_vec, dhash, grad_vec

def _opencv_compare(img1, img2) -> float:
    """So sánh độ tương đồng giữa 2 ảnh khuôn mặt bằng tổ hợp chỉ số OpenCV."""
    try:
        eq1, sv1, h1, g1 = _opencv_extract_features(img1)
        eq2, sv2, h2, g2 = _opencv_extract_features(img2)
        cos = float(np.dot(sv1, sv2) / (np.linalg.norm(sv1) * np.linalg.norm(sv2) + 1e-7))
        ncc = float(cv2.matchTemplate(eq1, eq2, cv2.TM_CCOEFF_NORMED)[0][0])
        hash_sim = float(1.0 - np.count_nonzero(h1 != h2) / len(h1))
        grad_sim = float(np.dot(g1, g2) / (np.linalg.norm(g1) * np.linalg.norm(g2) + 1e-7))
        return round(0.30*max(0,cos) + 0.25*max(0,ncc) + 0.20*hash_sim + 0.25*max(0,grad_sim), 3)
    except Exception:
        return 0.0

def _opencv_extract_face(img):
    """Cắt vùng khuôn mặt lớn nhất bằng Haar Cascade (dự phòng khi thiếu InsightFace)."""
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    faces = _face_cascade.detectMultiScale(gray, 1.05, 3, minSize=(40, 40))
    if len(faces) > 0:
        x, y, w, h = max(faces, key=lambda r: r[2]*r[3])
        px, py = int(w*0.15), int(h*0.15)
        return img[max(0,y-py):min(img.shape[0],y+h+py), max(0,x-px):min(img.shape[1],x+w+px)]
    return img

# ─── Routes ───────────────────────────────────────────────────────────────────
@app.get("/health")
def health():
    """Kiểm tra trạng thái hoạt động của dịch vụ AI và mô hình nhận diện / chống giả mạo."""
    return {
        "status": "ok",
        "service": "VisionHR AI Face Recognition v3",
        "engine": "InsightFace ArcFace (buffalo_sc)" if USE_INSIGHTFACE else "OpenCV Haar+Histogram (fallback)",
        "padModel": "MiniFASNetV2 (ONNX)" if _pad_session is not None else "unavailable",
    }

@app.post("/detect-face")
def detect_face(payload: ImagePayload):
    """Phát hiện khuôn mặt chính diện trong ảnh, kiểm tra số lượng người và trích xuất vector ArcFace."""
    try:
        image = decode_base64_image(payload.imageBase64)
        if image is None:
            return {"faceDetected": False, "boundingBox": None, "croppedFace": None, "message": "Ảnh không hợp lệ"}

        if USE_INSIGHTFACE:
            gray_check = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
            mean_lum = float(np.mean(gray_check))
            work_img = enhance_low_light(image) if mean_lum < 115.0 else image

            faces = filter_valid_faces(extract_faces(work_img), work_img.shape)
            if not faces and work_img is image:
                faces = filter_valid_faces(extract_faces(enhance_low_light(image)), image.shape)
            if not faces:
                return {"faceDetected": False, "faceCount": 0, "boundingBox": None, "croppedFace": None,
                        "message": "Không phát hiện khuôn mặt. Hãy hướng thẳng mặt vào camera."}
            if len(faces) > 1:
                return {
                    "faceDetected": False,
                    "multipleFaces": True,
                    "faceCount": len(faces),
                    "boundingBox": None,
                    "croppedFace": None,
                    "message": f"Phát hiện {len(faces)} khuôn mặt trong khung hình! Vui lòng chỉ đứng 1 người duy nhất trước camera để tránh nhầm lẫn.",
                }
            face = faces[0]
            x1, y1, x2, y2 = [int(v) for v in face.bbox]
            # Thêm padding 25% để giữ đầy đủ ngữ cảnh khuôn mặt cho so khớp nâng cao
            pw, ph = int((x2-x1)*0.25), int((y2-y1)*0.25)
            x1c, y1c = max(0, x1-pw), max(0, y1-ph)
            x2c, y2c = min(image.shape[1], x2+pw), min(image.shape[0], y2+ph)
            cropped = image[y1c:y2c, x1c:x2c]
            det_score = float(face.det_score) if hasattr(face, "det_score") else 0.98
            emb = face.normed_embedding.tolist() if (hasattr(face, "normed_embedding") and face.normed_embedding is not None) else None
            return {
                "faceDetected": True,
                "faceCount": 1,
                "boundingBox": [x1, y1, x2-x1, y2-y1],
                "croppedFace": encode_image_base64(cropped),
                "confidence": round(det_score, 2),
                "embedding": emb,
            }
        else:
            cv_faces = _opencv_detect_faces(image)
            if not cv_faces:
                return {
                    "faceDetected": False,
                    "faceCount": 0,
                    "boundingBox": None,
                    "croppedFace": None,
                    "message": "Không phát hiện khuôn mặt. Hãy hướng thẳng mặt vào camera.",
                }
            if len(cv_faces) > 1:
                return {
                    "faceDetected": False,
                    "multipleFaces": True,
                    "faceCount": len(cv_faces),
                    "boundingBox": None,
                    "croppedFace": None,
                    "message": f"Phát hiện {len(cv_faces)} khuôn mặt trong khung hình! Vui lòng chỉ đứng 1 người duy nhất trước camera để tránh nhầm lẫn.",
                }
            x, y, w, h = [int(v) for v in cv_faces[0]]
            return {
                "faceDetected": True,
                "faceCount": 1,
                "boundingBox": [x, y, w, h],
                "croppedFace": encode_image_base64(image[y:y+h, x:x+w]),
                "confidence": 0.85,
                "embedding": None,
            }
    except Exception as e:
        return {"faceDetected": False, "error": str(e)}

def _softmax(logits: np.ndarray) -> np.ndarray:
    """Chuẩn hóa vector logits đầu ra thành phân phối xác suất [0, 1]."""
    """Compute numerically stable softmax probabilities."""
    e = np.exp(logits - np.max(logits))
    return e / np.sum(e)

def _crop_pad_patch(img: np.ndarray, bbox, scale: float = 2.7, out_w: int = 80, out_h: int = 80) -> np.ndarray:
    """Cắt vùng mở rộng quanh khuôn mặt theo tỷ lệ chuẩn để đưa vào mô hình MiniFASNetV2 PAD."""
    """Crop face region with Silent-Face scale (2.7x) and resize to 80x80."""
    src_h, src_w = img.shape[:2]
    x1, y1, x2, y2 = [float(v) for v in bbox]
    bw, bh = max(1.0, x2 - x1), max(1.0, y2 - y1)
    s = min((src_h - 1) / bh, min((src_w - 1) / bw, scale))
    nw, nh = bw * s, bh * s
    cx, cy = x1 + bw / 2.0, y1 + bh / 2.0
    nx1 = max(0, int(cx - nw / 2.0))
    ny1 = max(0, int(cy - nh / 2.0))
    nx2 = min(src_w - 1, int(cx + nw / 2.0))
    ny2 = min(src_h - 1, int(cy + nh / 2.0))
    crop = img[ny1 : ny2 + 1, nx1 : nx2 + 1]
    return cv2.resize(crop, (out_w, out_h))

def evaluate_pad_minifasnet(img: np.ndarray, bbox) -> Optional[float]:
    """Chạy suy luận mô hình MiniFASNetV2 ONNX PAD và trả về xác suất người thật [0, 1]."""
    if _pad_session is None or img is None:
        return None
    patch = _crop_pad_patch(img, bbox, scale=2.7, out_w=80, out_h=80)
    inp = patch.astype(np.float32).transpose(2, 0, 1)[None, ...]
    in_name = _pad_session.get_inputs()[0].name
    logits = _pad_session.run(None, {in_name: inp})[0][0]
    probs = _softmax(logits)
    return float(probs[1]) if len(probs) >= 2 else float(probs[0])

def _validate_face_in_frame(image: np.ndarray, bbox) -> Optional[str]:
    """Kiểm tra khuôn mặt nằm gọn trong khung trung tâm, không bị cắt mép hoặc quá nhỏ."""
    h, w = image.shape[:2]
    x1, y1, x2, y2 = [float(v) for v in bbox]
    face_w = x2 - x1
    face_h = y2 - y1
    cx = (x1 + x2) / 2.0
    cy = (y1 + y2) / 2.0

    margin = 8.0
    if x1 < margin or y1 < margin or x2 > (w - margin) or y2 > (h - margin):
        return "Khuôn mặt đang bị cắt mép khung hình. Vui lòng đưa toàn bộ khuôn mặt vào chính giữa khung quét."
    if face_w < (0.16 * w) or face_h < (0.18 * h):
        return "Khuôn mặt quá nhỏ hoặc đứng quá xa camera. Vui lòng tiến lại gần khung quét."
    if not (0.22 * w <= cx <= 0.78 * w and 0.15 * h <= cy <= 0.85 * h):
        return "Vui lòng đưa khuôn mặt vào chính giữa khung quét trước khi chấm công."
    return None

@app.post("/liveness-check")
def liveness_check(payload: LivenessPayload):
    """Kiểm tra thực thể sống bằng mô hình AI Passive PAD (MiniFASNetV2 ONNX), vị trí khung hình, độ nét và tính động 2 khung hình."""
    try:
        if _pad_session is None:
            return {
                "isLive": False,
                "score": 0.0,
                "message": "Mô hình chống giả mạo PAD (MiniFASNetV2) chưa sẵn sàng. Từ chối chấm công để bảo đảm an toàn.",
            }

        image = decode_base64_image(payload.imageBase64)
        if image is None:
            return {"isLive": False, "score": 0.0, "message": "Ảnh không hợp lệ"}

        faces = filter_valid_faces(extract_faces(image), image.shape)
        if not faces:
            return {
                "isLive": False,
                "score": 0.0,
                "faceCount": 0,
                "message": "Không phát hiện khuôn mặt trong khung hình. Vui lòng đứng trước camera.",
            }
        if len(faces) > 1:
            return {
                "isLive": False,
                "score": 0.0,
                "faceCount": len(faces),
                "message": f"Phát hiện {len(faces)} khuôn mặt trong khung hình! Vui lòng chỉ đứng 1 người duy nhất trước camera.",
            }

        face = faces[0]

        # 0. Kiểm tra khuôn mặt nằm gọn trong khung quét trung tâm và không bị cắt mép
        frame_err = _validate_face_in_frame(image, face.bbox)
        if frame_err:
            return {"isLive": False, "score": 0.0, "message": frame_err}
        x1, y1, x2, y2 = [max(0, int(v)) for v in face.bbox]
        gray_img = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
        face_gray = gray_img[y1:y2, x1:x2]

        # 1. Kiểm tra độ sắc nét tối thiểu của ảnh khuôn mặt (chất lượng ảnh)
        if face_gray.size == 0 or cv2.Laplacian(face_gray, cv2.CV_64F).var() < 8.0:
            return {
                "isLive": False,
                "score": 0.0,
                "message": "Hình ảnh bị mờ hoặc camera bị nhòe. Vui lòng giữ thẳng khuôn mặt.",
            }

        # 2. Kiểm tra tính động giữa 2 khung hình (chuẩn hóa cùng kích thước trước khi absdiff)
        if payload.secondImageBase64:
            img2 = decode_base64_image(payload.secondImageBase64)
            if img2 is not None:
                faces2 = filter_valid_faces(extract_faces(img2), img2.shape)
                if len(faces2) > 1:
                    return {
                        "isLive": False,
                        "score": 0.0,
                        "faceCount": len(faces2),
                        "message": f"Phát hiện {len(faces2)} khuôn mặt trong khung hình! Vui lòng chỉ đứng 1 người duy nhất trước camera.",
                    }
                if faces2:
                    face2 = faces2[0]
                    x2_1, y2_1, x2_2, y2_2 = [max(0, int(v)) for v in face2.bbox]
                    face2_gray = cv2.cvtColor(img2, cv2.COLOR_BGR2GRAY)[y2_1:y2_2, x2_1:x2_2]
                    if face2_gray.size > 0:
                        face2_resized = cv2.resize(face2_gray, (face_gray.shape[1], face_gray.shape[0]))
                        diff = float(np.mean(cv2.absdiff(face_gray, face2_resized)))
                        if diff < 1.1:
                            return {
                                "isLive": False,
                                "score": 0.0,
                                "message": "Cảnh báo: Phát hiện ảnh tĩnh bất động! Hệ thống chỉ chấp nhận người thật quét trực tiếp.",
                            }

        # 3. Đánh giá thật/giả bằng mô hình AI MiniFASNetV2 ONNX (trả về xác suất thực)
        pad_score = evaluate_pad_minifasnet(image, face.bbox)
        if pad_score is None:
            return {
                "isLive": False,
                "score": 0.0,
                "message": "Không thể đánh giá thực thể sống từ mô hình PAD. Vui lòng thử lại.",
            }

        pad_score_rounded = round(pad_score, 4)
        if pad_score < PAD_THRESHOLD:
            return {
                "isLive": False,
                "score": pad_score_rounded,
                "message": f"Cảnh báo giả mạo (PAD={pad_score_rounded:.2f} < {PAD_THRESHOLD}): Phát hiện dấu hiệu màn hình thiết bị hoặc ảnh in!",
            }

        return {
            "isLive": True,
            "score": pad_score_rounded,
            "message": "Xác thực thực thể sống (MiniFASNetV2 PAD) hợp lệ.",
        }
    except Exception as e:
        print(f"[VisionHR AI] liveness_check error: {e}")
        return {"isLive": False, "score": 0.0, "message": "Không thể xác thực tính sống khuôn mặt. Vui lòng quét lại."}

@app.post("/check-duplicate-face")
def check_duplicate_face(payload: CheckDuplicatePayload):
    """Kiểm tra khuôn mặt đăng ký mới có bị trùng với nhân viên khác trong hệ thống hay không."""
    try:
        probe_img = decode_base64_image(payload.imageBase64)
        if probe_img is None:
            return {"faceDetected": False, "isDuplicate": False, "error": "Ảnh không hợp lệ"}

        candidates = payload.candidates or []

        if USE_INSIGHTFACE:
            # ── ArcFace path ─────────────────────────────────────────────────
            faces = filter_valid_faces(extract_faces(probe_img), probe_img.shape)
            if len(faces) > 1:
                return {
                    "faceDetected": False,
                    "multipleFaces": True,
                    "faceCount": len(faces),
                    "isDuplicate": False,
                    "message": f"Phát hiện {len(faces)} khuôn mặt trong khung hình! Vui lòng chỉ đứng 1 người duy nhất khi đăng ký.",
                }
            probe_emb = get_embedding(probe_img)
            if probe_emb is None:
                return {"faceDetected": False, "isDuplicate": False,
                        "message": "Không phát hiện khuôn mặt trong ảnh."}

            DUPLICATE_THRESHOLD = 0.40  # cosine similarity >= 0.40 → trùng

            for cand in candidates:
                cand_id = cand.get("id") or cand.get("ma_nhan_vien")
                if payload.targetEmployeeId and str(cand_id) == str(payload.targetEmployeeId):
                    continue

                cand_embs = _extract_saved_embeddings(cand, allow_image_decode=True)
                if not cand_embs:
                    continue
                sim = max(cosine_similarity(probe_emb, se) for se in cand_embs)

                if sim >= DUPLICATE_THRESHOLD:
                    return {
                        "isDuplicate": True,
                        "matchedEmployeeId": cand_id,
                        "matchedEmployeeName": cand.get("name") or cand.get("ho_ten"),
                        "matchedEmployeeCode": cand.get("code") or cand.get("ma_so"),
                        "similarity": round(sim, 3),
                        "reason": "arcface_high_similarity",
                    }
            return {"isDuplicate": False}

        else:
            # ── Fallback OpenCV path ──────────────────────────────────────────
            cv_faces = _opencv_detect_faces(probe_img)
            if len(cv_faces) > 1:
                return {
                    "faceDetected": False,
                    "multipleFaces": True,
                    "faceCount": len(cv_faces),
                    "isDuplicate": False,
                    "message": f"Phát hiện {len(cv_faces)} khuôn mặt trong khung hình! Vui lòng chỉ đứng 1 người duy nhất khi đăng ký.",
                }
            probe_face = _opencv_extract_face(probe_img)
            for cand in candidates:
                cand_id = cand.get("id") or cand.get("ma_nhan_vien")
                if payload.targetEmployeeId and str(cand_id) == str(payload.targetEmployeeId):
                    continue
                cand_img_str = get_candidate_image_str(cand)
                if not cand_img_str:
                    continue
                ref_img = decode_base64_image(cand_img_str)
                if ref_img is None:
                    continue
                ref_face = _opencv_extract_face(ref_img)
                sim = _opencv_compare(probe_face, ref_face)
                if sim >= 0.62:
                    return {
                        "isDuplicate": True,
                        "matchedEmployeeId": cand_id,
                        "matchedEmployeeName": cand.get("name") or cand.get("ho_ten"),
                        "matchedEmployeeCode": cand.get("code") or cand.get("ma_so"),
                        "similarity": sim,
                        "reason": "opencv_high_similarity",
                    }
            return {"isDuplicate": False}

    except Exception as e:
        return {"isDuplicate": False, "error": str(e)}

def _normalize_emb(arr) -> Optional[np.ndarray]:
    """Chuẩn hóa vector embedding theo chuẩn L2 phục vụ tính cosine similarity."""
    if not arr:
        return None
    vec = np.array(arr, dtype=np.float32)
    norm = float(np.linalg.norm(vec))
    return (vec / norm) if norm > 0 else None

def _extract_saved_embeddings(cand: dict, allow_image_decode: bool = True, include_enhanced: bool = False) -> List[np.ndarray]:
    """Lấy danh sách vector embedding đã lưu (hoặc trích xuất lại từ ảnh gốc) của ứng viên."""
    embs: List[np.ndarray] = []
    raw = cand.get("face_data") or cand.get("du_lieu_khuon_mat")
    parsed = None
    if isinstance(raw, dict):
        parsed = raw
    elif isinstance(raw, str):
        try:
            parsed = json.loads(raw)
        except Exception:
            parsed = None

    if isinstance(parsed, dict):
        if parsed.get("embedding"):
            normed = _normalize_emb(parsed["embedding"])
            if normed is not None:
                embs.append(normed)
        if isinstance(parsed.get("embeddings"), list):
            for item in parsed["embeddings"]:
                normed = _normalize_emb(item)
                if normed is not None:
                    embs.append(normed)

    if allow_image_decode and (not embs or include_enhanced):
        cand_img_str = get_candidate_image_str(cand)
        if cand_img_str:
            cand_img = decode_base64_image(cand_img_str)
            if cand_img is not None:
                if not embs:
                    c_raw = get_embedding(cand_img, try_enhance=False)
                    if c_raw is not None:
                        embs.append(c_raw)
                if include_enhanced:
                    c_enh = get_embedding(enhance_low_light(cand_img), try_enhance=False)
                    if c_enh is not None:
                        embs.append(c_enh)
    return embs

def _rank_candidates(probe_embs: List[np.ndarray], candidates: List[Dict[str, Any]], include_enhanced: bool = False):
    """Chấm điểm tương đồng cosine và xếp hạng ứng viên giảm dần theo độ khớp cao nhất."""
    scored = []
    for cand in candidates:
        cand_embs = _extract_saved_embeddings(cand, allow_image_decode=True, include_enhanced=include_enhanced)
        if not cand_embs:
            continue
        sim = max(cosine_similarity(pe, ce) for pe in probe_embs for ce in cand_embs)
        scored.append((sim, cand))
    scored.sort(key=lambda item: item[0], reverse=True)
    return scored

def _extract_probe_embeddings(img: Optional[np.ndarray], raw_emb: Optional[List[float]], with_enhance: bool = False) -> List[np.ndarray]:
    """Trích xuất vector đặc trưng từ khung hình đầu vào (hỗ trợ cả ảnh gốc và ảnh bù sáng)."""
    embs: List[np.ndarray] = []
    normed = _normalize_emb(raw_emb)
    if normed is not None:
        embs.append(normed)
    if img is not None and (normed is None or with_enhance):
        fast_emb = get_embedding(img, try_enhance=False)
        if fast_emb is not None:
            embs.append(fast_emb)
    if with_enhance and img is not None:
        enh_emb = get_embedding(enhance_low_light(img), try_enhance=False)
        if enh_emb is not None:
            embs.append(enh_emb)
        flipped_emb = get_embedding(cv2.flip(img, 1), try_enhance=True)
        if flipped_emb is not None:
            embs.append(flipped_emb)
    return embs

@app.post("/match-face")
def match_face(payload: MatchPayload):
    """So khớp khuôn mặt khi chấm công (hỗ trợ cả 1:N Kiosk với đồng thuận 2 khung hình và 1:1 theo Mã NV)."""
    try:
        candidates = payload.candidates or []
        if not candidates:
            return {"employeeId": None, "employeeName": None, "confidence": 0.0}

        probe_img = decode_base64_image(payload.croppedFace)
        if probe_img is None and not payload.embedding:
            return {"employeeId": None, "employeeName": None, "confidence": 0.0}

        is_one_to_many = (str(payload.mode or "").upper() == "1:N") or (len(candidates) > 1)

        if USE_INSIGHTFACE:
            # 1:1 mặc định 0.35; 1:N mặc định 0.36 kèm kiểm tra chênh lệch Top-1/Top-2 >= 0.08 và đồng thuận 2 khung hình
            default_threshold = 0.36 if is_one_to_many else 0.35
            match_threshold = float(payload.threshold) if payload.threshold is not None else default_threshold
            margin_required = float(payload.margin) if payload.margin is not None else (0.08 if is_one_to_many else 0.0)

            probe_embs = _extract_probe_embeddings(probe_img, payload.embedding, with_enhance=False)
            scored = _rank_candidates(probe_embs, candidates, include_enhanced=False) if probe_embs else []

            # Tầng 2 (Fallback bù sáng Gamma/CLAHE cho cả probe và ảnh tĩnh lưu DB nếu tầng 1 chưa đạt ngưỡng)
            if (not scored or scored[0][0] < match_threshold) and probe_img is not None:
                probe_embs = _extract_probe_embeddings(probe_img, payload.embedding, with_enhance=True)
                if probe_embs:
                    scored = _rank_candidates(probe_embs, candidates, include_enhanced=True)

            if not scored:
                return {
                    "employeeId": None,
                    "employeeName": None,
                    "confidence": 0.0,
                    "reason": "no_valid_embedding",
                    "message": "Không trích xuất được đặc trưng khuôn mặt hợp lệ.",
                }

            best_score, best_match = scored[0]
            best_id = best_match.get("id") or best_match.get("ma_nhan_vien")
            best_name = best_match.get("name") or best_match.get("ho_ten")
            second_score = scored[1][0] if len(scored) >= 2 else None

            if best_score < match_threshold:
                return {
                    "employeeId": None,
                    "employeeName": None,
                    "confidence": round(max(0.0, best_score), 3),
                    "reason": "below_threshold",
                    "message": (
                        f"Chưa khớp đủ độ tin cậy 1:N ({max(0.0, best_score) * 100:.1f}% < {match_threshold * 100:.0f}%). "
                        "Vui lòng đứng một mình, nhìn thẳng chính diện, đủ sáng và thử quét lại."
                    ) if is_one_to_many else None,
                }

            # Luật cách biệt Top-1 vs Top-2 cho chế độ 1:N để tránh nhận nhầm khi 2 người mặt giống nhau
            if is_one_to_many and second_score is not None and (best_score - second_score) < margin_required:
                return {
                    "employeeId": None,
                    "employeeName": None,
                    "confidence": round(best_score, 3),
                    "secondConfidence": round(second_score, 3),
                    "ambiguous": True,
                    "reason": "ambiguous_top2",
                    "message": (
                        f"Phát hiện 2 hồ sơ có độ tương đồng sát nhau ({best_score * 100:.1f}% và {second_score * 100:.1f}%). "
                        "Để tránh chấm nhầm người, vui lòng đứng một mình, nhìn thẳng chính diện, đủ sáng và quét lại!"
                    ),
                }

            # Đồng thuận 2 khung hình liên tiếp cho chế độ 1:N
            final_conf = best_score
            if is_one_to_many and (payload.secondEmbedding or payload.secondCroppedFace):
                second_img = decode_base64_image(payload.secondCroppedFace) if payload.secondCroppedFace else None
                probe2_embs = _extract_probe_embeddings(second_img, payload.secondEmbedding, with_enhance=False)
                scored2 = _rank_candidates(probe2_embs, candidates, include_enhanced=False) if probe2_embs else []
                if (not scored2 or scored2[0][0] < match_threshold) and second_img is not None:
                    probe2_embs = _extract_probe_embeddings(second_img, payload.secondEmbedding, with_enhance=True)
                    if probe2_embs:
                        scored2 = _rank_candidates(probe2_embs, candidates, include_enhanced=True)

                if not scored2:
                    return {
                        "employeeId": None,
                        "employeeName": None,
                        "confidence": round(best_score, 3),
                        "reason": "frame_mismatch",
                        "message": "Không nhận diện ổn định ở khung hình thứ 2. Vui lòng giữ thẳng mặt trước camera!",
                    }

                top2_score, top2_match = scored2[0]
                top2_id = top2_match.get("id") or top2_match.get("ma_nhan_vien")
                if str(top2_id) != str(best_id) or top2_score < match_threshold:
                    return {
                        "employeeId": None,
                        "employeeName": None,
                        "confidence": round(best_score, 3),
                        "reason": "frame_mismatch",
                        "message": "Kết quả nhận diện giữa 2 khung hình liên tiếp chưa đồng nhất. Vui lòng giữ thẳng mặt ổn định!",
                    }
                if len(scored2) >= 2 and (top2_score - scored2[1][0]) < margin_required:
                    return {
                        "employeeId": None,
                        "employeeName": None,
                        "confidence": round(top2_score, 3),
                        "secondConfidence": round(scored2[1][0], 3),
                        "ambiguous": True,
                        "reason": "ambiguous_top2",
                        "message": (
                            f"Khung hình thứ 2 có 2 hồ sơ sát điểm ({top2_score * 100:.1f}% và {scored2[1][0] * 100:.1f}%). "
                            "Vui lòng quét lại chính diện hoặc xác minh theo Mã NV!"
                        ),
                    }
                final_conf = min(best_score, top2_score)

            return {
                "employeeId": best_id,
                "employeeName": best_name,
                "confidence": round(final_conf, 3),
                "secondConfidence": round(second_score, 3) if second_score is not None else 0.0,
                "mode": "1:N" if is_one_to_many else "1:1",
            }

        else:
            # ── Fallback OpenCV path ──────────────────────────────────────────
            probe_face = _opencv_extract_face(probe_img)
            best_match, best_score = None, -1.0
            for cand in candidates:
                cand_img_str = get_candidate_image_str(cand)
                if not cand_img_str:
                    continue
                ref_img = decode_base64_image(cand_img_str)
                if ref_img is None:
                    continue
                ref_face = _opencv_extract_face(ref_img)
                sim = _opencv_compare(probe_face, ref_face)
                if sim > best_score:
                    best_score = sim
                    best_match = cand
            if best_match and best_score >= 0.50:
                return {
                    "employeeId": best_match.get("id") or best_match.get("ma_nhan_vien"),
                    "employeeName": best_match.get("name") or best_match.get("ho_ten"),
                    "confidence": round(best_score, 2),
                }
            return {"employeeId": None, "employeeName": None, "confidence": 0.0}

    except Exception as e:
        return {"employeeId": None, "employeeName": None, "confidence": 0.0, "error": str(e)}

@app.post("/get-embedding")
def get_face_embedding(payload: ImagePayload):
    """Endpoint mới: trả về ArcFace embedding để lưu vào DB, tăng tốc match sau này."""
    try:
        image = decode_base64_image(payload.imageBase64)
        if image is None:
            return {"success": False, "embedding": None, "message": "Ảnh không hợp lệ"}
        emb = get_embedding(image)
        if emb is None:
            return {"success": False, "embedding": None, "message": "Không phát hiện khuôn mặt"}
        return {"success": True, "embedding": emb.tolist()}
    except Exception as e:
        return {"success": False, "embedding": None, "error": str(e)}

if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=8001)
