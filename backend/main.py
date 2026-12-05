import os
import time
import requests
import base64
from fastapi import FastAPI, UploadFile, File, Form, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from dotenv import load_dotenv
from supabase import create_client, Client
from google import genai
from google.genai import types

load_dotenv()

client = genai.Client(api_key=os.getenv("GEMINI_API_KEY"))

supabase_url = os.getenv("SUPABASE_URL")
supabase_key = os.getenv("SUPABASE_SERVICE_ROLE_KEY")
supabase = None
if supabase_url and supabase_key:
    supabase = create_client(supabase_url, supabase_key)
    print("\n--> Supabase connected successfully!\n")

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:3000",
        "https://vaani-ai-five-iota.vercel.app",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
  

class ChatRequest(BaseModel):
    text: str
    language: str
    history: list = []
    simulate_failure: bool = False

class CancelRequest(BaseModel):
    booking_id: str

class TTSRequest(BaseModel):
    text: str
    language: str

pending_appointments = {}
session_history = []

KNOWLEDGE_BASE = {
    "timings": "Our clinic is open from 9 AM to 6 PM, Monday to Saturday.",
    "fees": "The standard consultation fee is 500 rupees.",
    "location": "We are located at VCET Campus, Pune."
}

def log_event(action: str, details: str):
    print(f"[{action}] {details}")
    if supabase:
        try:
            supabase.table("audit_logs").insert({"action": action, "details": details}).execute()
        except:
            pass

@app.get("/health")
def health_check():
    return {"status": "ok"}

@app.post("/api/voice/stt")
async def speech_to_text(audio: UploadFile = File(...), language: str = Form("mr")):
    await audio.read()
    return {"status": "success", "text": "", "language": language}

@app.post("/api/chat")
def chat_with_llm(payload: ChatRequest):
    global session_history
    start_time = time.time()
    
    log_event("USER", payload.text)
    user_text_lower = payload.text.lower()

    # Chaos Mode Test
    if payload.simulate_failure:
        log_event("SYSTEM", "Simulated API Failure triggered!")
        raise HTTPException(status_code=503, detail="Simulated API Timeout")

    # Human Handoff
    if "human" in user_text_lower or "agent" in user_text_lower or "person" in user_text_lower:
        reply = "Connecting you to a human agent. Please hold on."
        return {"status": "success", "type": "text", "reply": reply, "latency": time.time() - start_time, "handoff": True}

    # Knowledge Base
    for key, ans in KNOWLEDGE_BASE.items():
        if key in user_text_lower:
            return {"status": "success", "type": "text", "reply": ans, "latency": time.time() - start_time}

    # DB Execution
    if "yes" in user_text_lower or "confirm" in user_text_lower or "हो" in user_text_lower or "हाँ" in user_text_lower:
        if "pending" in pending_appointments:
            action = pending_appointments["pending"]
            
            if action["type"] == "book":
                args = action["args"]
                if supabase:
                    try:
                        response = supabase.table("appointments").insert({
                            "name": args.get("name", "John"),
                            "date": args.get("date", "2026-10-15"),
                            "time": args.get("time", "10:00")
                        }).execute()
                        
                        booking_id = response.data[0]["id"]
                        del pending_appointments["pending"]
                        log_event("DATABASE", f"Booking confirmed. ID: {booking_id[:8]}")
                        
                        reply = f"Confirmed! Your booking ID is {booking_id[:8]}."
                        session_history.append(types.Content(role="user", parts=[types.Part.from_text(text=payload.text)]))
                        session_history.append(types.Content(role="model", parts=[types.Part.from_text(text=reply)]))
                        
                        return {"status": "success", "type": "text", "reply": reply, "booking_id": booking_id, "latency": time.time() - start_time}
                    except Exception as e:
                        log_event("ERROR", str(e))
                        return {"status": "error", "type": "text", "reply": "Database error."}
            
            elif action["type"] == "cancel":
                booking_id = action["args"]["booking_id"]
                if supabase:
                    try:
                        supabase.table("appointments").delete().eq("id", booking_id).execute()
                        del pending_appointments["pending"]
                        log_event("DATABASE", f"Cancelled {booking_id[:8]}")
                        return {"status": "success", "type": "text", "reply": f"Booking {booking_id[:8]} has been successfully cancelled.", "latency": time.time() - start_time}
                    except:
                        return {"status": "error", "type": "text", "reply": "Failed to cancel."}

    # Gemini Logic
    try:
        tools = types.Tool(
            function_declarations=[
                types.FunctionDeclaration(
                    name="book_appointment",
                    description="Prepare a draft for a new appointment.",
                    parameters=types.Schema(
                        type=types.Type.OBJECT,
                        properties={
                            "date": types.Schema(type=types.Type.STRING, description="ISO date"),
                            "time": types.Schema(type=types.Type.STRING, description="Time"),
                            "name": types.Schema(type=types.Type.STRING, description="Patient name"),
                        },
                        required=["date", "time", "name"]
                    )
                ),
                types.FunctionDeclaration(
                    name="cancel_appointment",
                    description="Cancel an existing appointment using its ID.",
                    parameters=types.Schema(
                        type=types.Type.OBJECT,
                        properties={
                            "booking_id": types.Schema(type=types.Type.STRING, description="The UUID of the booking"),
                        },
                        required=["booking_id"]
                    )
                ),
                types.FunctionDeclaration(
                    name="reschedule_appointment",
                    description="Reschedule an existing appointment.",
                    parameters=types.Schema(
                        type=types.Type.OBJECT,
                        properties={
                            "booking_id": types.Schema(type=types.Type.STRING, description="The UUID of the booking"),
                            "new_date": types.Schema(type=types.Type.STRING, description="New ISO date"),
                            "new_time": types.Schema(type=types.Type.STRING, description="New Time"),
                        },
                        required=["booking_id", "new_date", "new_time"]
                    )
                )
            ]
        )

        session_history.append(types.Content(role="user", parts=[types.Part.from_text(text=payload.text)]))
        if len(session_history) > 10: session_history = session_history[-10:]

        response = client.models.generate_content(
            model='gemini-3.8-flash',
            contents=session_history, 
            config=types.GenerateContentConfig(
                system_instruction=(
                    "You are VAANI AI, an advanced AI voice assistant for a clinic. "
                    "Keep answers short and helpful. "
                    f"Reply ONLY in {payload.language}. "
                    "If they want to book, call book_appointment. "
                    "If they want to cancel, call cancel_appointment. "
                    "If they want to reschedule, call reschedule_appointment. "
                    "If unsure, say 'I don't know'."
                ),
                tools=[tools]
            )
        )

        if response.function_calls:
            function_call = response.function_calls[0]
            tool_name = function_call.name
            args = dict(function_call.args)
            
            if tool_name == "book_appointment":
                pending_appointments["pending"] = {"type": "book", "args": args}
                reply = f"Draft ready: Appointment on {args.get('date')} at {args.get('time')}. Shall I confirm this?"
            elif tool_name == "cancel_appointment":
                pending_appointments["pending"] = {"type": "cancel", "args": args}
                reply = f"Are you sure you want to cancel booking {args.get('booking_id')[:8]}?"
            elif tool_name == "reschedule_appointment":
                reply = f"Rescheduling your booking to {args.get('new_date')} at {args.get('new_time')}. (Action Simulated)"

            log_event("GEMINI", f"Tool: {tool_name}")
            session_history.append(types.Content(role="model", parts=[types.Part.from_text(text=reply)]))
            return {"status": "success", "type": "text", "reply": reply, "latency": time.time() - start_time}
        else:
            reply = response.text
            session_history.append(types.Content(role="model", parts=[types.Part.from_text(text=reply)]))
            return {"status": "success", "type": "text", "reply": reply, "latency": time.time() - start_time}

    except Exception as e:
        log_event("ERROR", f"Gemini Error: {e}")
        return {"status": "success", "type": "text", "reply": "System currently offline.", "latency": time.time() - start_time}

@app.get("/api/appointments")
def get_appointments():
    if not supabase: return {"status": "error"}
    response = supabase.table("appointments").select("*").order("created_at", desc=True).limit(10).execute()
    return {"status": "success", "appointments": response.data}

@app.post("/api/cancel_appointment")
def cancel_appointment(payload: CancelRequest):
    supabase.table("appointments").delete().eq("id", payload.booking_id).execute()
    log_event("DATABASE", f"Cancelled from dashboard: {payload.booking_id[:8]}")
    return {"status": "success", "message": "Cancelled successfully."}

@app.post("/api/tts")
def generate_tts(payload: TTSRequest):
    api_key = os.getenv("GNANI_API_KEY")
    if not api_key: return {"status": "error"}

    lang_code = "mr-IN" if payload.language == "mr" else "hi-IN" if payload.language == "hi" else "en-IN"
    url = "https://api.vachana.ai/api/v1/tts/inference"
    headers = {"Content-Type": "application/json", "X-API-Key-ID": api_key}
    data = {"text": payload.text, "voice": "Nalini", "model": "timbre-v2.5", "language": lang_code, "audio_config": {"container": "wav"}}

    try:
        response = requests.post(url, headers=headers, json=data)
        response.raise_for_status()
        audio_base64 = base64.b64encode(response.content).decode("utf-8")
        return {"status": "success", "audio": audio_base64}
    except Exception as e:
        return {"status": "error", "message": "TTS generation failed"}