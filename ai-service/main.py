import os
import json
import requests
import numpy as np
import cv2
from fastapi import FastAPI, UploadFile, File, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from ultralytics import YOLO
from sklearn.ensemble import RandomForestRegressor
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity
from pypdf import PdfReader
from google import genai

app = FastAPI(title="Stockly Multi-Modal AI Engine", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# --- YAPILANDIRMA ---
DOCS_DIR = "docs"
os.makedirs(DOCS_DIR, exist_ok=True)

N8N_WEBHOOK_URL = os.getenv("N8N_WEBHOOK_URL", "http://localhost:5678/webhook/stockly-alert")
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "")  # Ortam değişkeninden okur

# YOLOv8 hafif modelini yükle (İlk çalışmada otomatik indirir)
yolo_model = YOLO("yolov8n.pt")


# --- YARDIMCI FONKSİYON: n8n OTONOM AJAN TETİKLEYİCİ ---
def trigger_n8n_agent(event_type: str, details: dict) -> bool:
    payload = {
        "system": "Stockly-AI",
        "event": event_type,
        "details": details,
    }
    try:
        res = requests.post(N8N_WEBHOOK_URL, json=payload, timeout=2.5)
        return res.status_code in (200, 201)
    except Exception:
        return False


# --- YARDIMCI FONKSİYON: RAG DOKÜMAN PARÇALAYICI (PDF + TXT + MD) ---
def load_document_chunks(chunk_size: int = 600) -> list[dict]:
    chunks = []
    for filename in os.listdir(DOCS_DIR):
        filepath = os.path.join(DOCS_DIR, filename)
        full_text = ""

        if filename.lower().endswith(".pdf"):
            try:
                reader = PdfReader(filepath)
                full_text = "\n".join(page.extract_text() or "" for page in reader.pages)
            except Exception:
                continue
        elif filename.lower().endswith((".txt", ".md")):
            try:
                with open(filepath, "r", encoding="utf-8") as f:
                    full_text = f.read()
            except Exception:
                continue

        full_text = " ".join(full_text.split())
        for i in range(0, len(full_text), chunk_size):
            piece = full_text[i : i + chunk_size]
            if piece.strip():
                chunks.append({"source": filename, "text": piece})
    return chunks


# ==============================================================================
# SAĞLIK KONTROLÜ
# ==============================================================================
@app.get("/")
def health_check():
    return {
        "status": "online",
        "modules": ["YOLOv8-Vision", "ML-Forecast", "RAG-Assistant", "n8n-Agent"],
        "loaded_docs": os.listdir(DOCS_DIR),
    }


# ==============================================================================
# 1. MODÜL: NESNE TESPİTİ & GÖRSEL STOK SAYIMI (YOLOv8 + OpenCV)
# ==============================================================================
@app.post("/api/ai/vision-count")
async def vision_count(file: UploadFile = File(...), min_threshold: int = 3):
    contents = await file.read()
    np_arr = np.frombuffer(contents, np.uint8)
    image = cv2.imdecode(np_arr, cv2.IMREAD_COLOR)

    if image is None:
        raise HTTPException(status_code=400, detail="Geçersiz görsel dosyası.")

    results = yolo_model(image, conf=0.35)[0]
    counts: dict[str, int] = {}
    detections = []

    for box in results.boxes:
        cls_id = int(box.cls[0])
        label = yolo_model.names[cls_id]
        conf = round(float(box.conf[0]), 2)
        counts[label] = counts.get(label, 0) + 1
        detections.append({"label": label, "confidence": conf})

    total_objects = sum(counts.values())
    agent_triggered = False

    if total_objects < min_threshold:
        agent_triggered = trigger_n8n_agent(
            "LOW_VISUAL_STOCK",
            {
                "detected_counts": counts,
                "total_objects": total_objects,
                "min_threshold": min_threshold,
            },
        )

    return {
        "status": "success",
        "total_detected": total_objects,
        "summary_by_class": counts,
        "detections": detections,
        "n8n_alert_sent": agent_triggered,
    }


# ==============================================================================
# 2. MODÜL: MAKİNE ÖĞRENMESİ İLE TALEP & TÜKENME TAHMİNİ
# ==============================================================================
class ForecastRequest(BaseModel):
    product_id: str
    product_name: str
    current_stock: int
    daily_sales: list[int]  # En az 5 günlük geçmiş satış verisi
    forecast_days: int = 7


@app.post("/api/ai/forecast")
def forecast_stock(req: ForecastRequest):
    if len(req.daily_sales) < 3:
        raise HTTPException(status_code=400, detail="Tahmin için en az 3 günlük satış verisi gerekir.")

    X = np.arange(len(req.daily_sales)).reshape(-1, 1)
    y = np.array(req.daily_sales, dtype=float)

    model = RandomForestRegressor(n_estimators=100, random_state=42)
    model.fit(X, y)

    future_X = np.arange(len(req.daily_sales), len(req.daily_sales) + req.forecast_days).reshape(-1, 1)
    daily_predictions = [max(0, round(float(val), 1)) for val in model.predict(future_X)]
    total_predicted_demand = int(round(sum(daily_predictions)))

    avg_daily_need = max(0.1, total_predicted_demand / req.forecast_days)
    estimated_days_left = round(req.current_stock / avg_daily_need, 1)
    recommended_order = max(0, total_predicted_demand - req.current_stock)

    agent_triggered = False
    if estimated_days_left <= 3.0 or recommended_order > 0:
        agent_triggered = trigger_n8n_agent(
            "STOCK_FORECAST_WARNING",
            {
                "product_id": req.product_id,
                "product_name": req.product_name,
                "current_stock": req.current_stock,
                "predicted_demand": total_predicted_demand,
                "estimated_days_left": estimated_days_left,
                "recommended_order_qty": recommended_order,
            },
        )

    return {
        "product_id": req.product_id,
        "product_name": req.product_name,
        "daily_predictions": daily_predictions,
        "total_predicted_demand": total_predicted_demand,
        "estimated_days_left": estimated_days_left,
        "recommended_order_qty": recommended_order,
        "n8n_alert_sent": agent_triggered,
    }


# ==============================================================================
# 3. MODÜL: RAG KURUMSAL PROSEDÜR & CANLI STOK ASİSTANI
# ==============================================================================
@app.post("/api/ai/upload-doc")
async def upload_knowledge_doc(file: UploadFile = File(...)):
    if not file.filename.lower().endswith((".pdf", ".txt", ".md")):
        raise HTTPException(status_code=400, detail="Sadece PDF, TXT veya MD yüklenebilir.")

    save_path = os.path.join(DOCS_DIR, file.filename)
    with open(save_path, "wb") as f:
        f.write(await file.read())

    return {"status": "uploaded", "filename": file.filename}


class ChatRequest(BaseModel):
    question: str
    live_inventory: list[dict] = []  # Örn: [{"urun": "Laptop", "stok": 4}]


@app.post("/api/ai/chat")
def rag_assistant(req: ChatRequest):
    chunks = load_document_chunks()
    retrieved_context = "Yüklü kurumsal doküman bulunamadı."
    sources = []

    if chunks:
        corpus = [c["text"] for c in chunks] + [req.question]
        vectorizer = TfidfVectorizer()
        tfidf_matrix = vectorizer.fit_transform(corpus)
        similarities = cosine_similarity(tfidf_matrix[-1], tfidf_matrix[:-1]).flatten()

        top_indices = similarities.argsort()[-3:][::-1]
        selected = [chunks[i] for i in top_indices if similarities[i] > 0.05]

        if selected:
            retrieved_context = "\n\n".join(f"[{c['source']}]: {c['text']}" for c in selected)
            sources = list({c["source"] for c in selected})

    inventory_text = json.dumps(req.live_inventory, ensure_ascii=False) if req.live_inventory else "Canlı stok bilgisi gönderilmedi."

    # Eğer GEMINI_API_KEY tanımlıysa gerçek LLM yanıtı üretir; değilse yerel RAG özetini döner
    if GEMINI_API_KEY:
        client = genai.Client(api_key=GEMINI_API_KEY)
        prompt = (
            "Sen Stockly Kurumsal Depo ve Muhasebe Asistanısın. "
            "Sadece verilen şirket dokümanlarına ve canlı stok verisine dayanarak kısa, net Türkçe yanıt ver. "
            "Veride olmayan bir bilgi sorulursa bilmediğini belirt.\n\n"
            f"--- ŞİRKET PROSEDÜRLERİ ---\n{retrieved_context}\n\n"
            f"--- CANLI STOK VERİSİ ---\n{inventory_text}\n\n"
            f"Kullanıcı Sorusu: {req.question}"
        )
        response = client.models.generate_content(model="gemini-2.5-flash", contents=prompt)
        answer = response.text
    else:
        answer = (
            f"İlgili Doküman Kaynakları ({', '.join(sources) if sources else 'Yok'}):\n"
            f"{retrieved_context}\n\n"
            f"Canlı Stok Özeti: {inventory_text}\n"
            "(Not: Doğal dilde özet yanıt için GEMINI_API_KEY ortam değişkenini tanımlayın.)"
        )

    return {
        "answer": answer,
        "sources": sources,
    }


# ==============================================================================
# 4. MODÜL: MANUEL n8n OTONOM AJAN TETİKLEME ENDPOINT'İ
# ==============================================================================
class AgentActionRequest(BaseModel):
    action_type: str
    payload: dict


@app.post("/api/ai/trigger-agent")
def manual_agent_trigger(req: AgentActionRequest):
    sent = trigger_n8n_agent(req.action_type, req.payload)
    return {
        "status": "dispatched" if sent else "n8n_offline_queued",
        "webhook_url": N8N_WEBHOOK_URL,
        "sent": sent,
    }
