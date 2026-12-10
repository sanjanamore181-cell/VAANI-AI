import os
import time
import requests
import base64
from fastapi import FastAPI, UploadFile, File, Form, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from dotenv import load_dotenv
from supabase import create_client, Client
from google import genai
from google.genai import types

load_dotenv()

# Initialize Clients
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
    allow_origins=["http://localhost:3000", "https://vaani-ai-five-iota.vercel.app"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

class ChatRequest(BaseModel):
    text: str
    language: str
    user_id: str = "demo_user"
    history: list = []
    simulate_failure: bool = False

class CancelRequest(BaseModel):
    booking_id: str

class TTSRequest(BaseModel):
    text: str
    language: str

pending_appointments = {} 
user_sessions = {} 

KNOWLEDGE_BASE = {
    "timings": "Our clinic is open from 9 AM to 6 PM, Monday to Saturday.",
    "fees": "The standard consultation fee is 500 rupees.",
    "location": "We are located at VCET Campus, Pune."
}

MEDICINES_DB = {
    "crocin": "Crocin is used for fever and mild pain. Price: 20 rupees per strip. Dosage: 1 tablet every 6 hours after food.",
    "paracetamol": "Paracetamol is used for fever and pain relief. Price: 25 rupees per strip. Dosage: 1 tablet every 6 hours.",
    "combiflam": "Combiflam is used for pain and inflammation. Price: 30 rupees per strip. Dosage: 1 tablet twice a day after food.",
    "cetirizine": "Cetirizine is used for allergies and cold. Price: 18 rupees per strip. Dosage: 1 tablet at night.",
    "omeprazole": "Omeprazole is used for acidity and gastric issues. Price: 45 rupees per strip. Dosage: 1 capsule before breakfast."
}

SYMPTOMS_DB = {
    "fever": "For fever, rest and drink plenty of fluids. You can take Crocin. If it persists over 2 days, consult a doctor.",
    "headache": "For a mild headache, rest in a dark room and stay hydrated. If severe or sudden, seek medical help.",
    "cold": "For a cold, drink warm water, take steam, and rest. Cetirizine might help.",
    "chest pain": "WARNING: Chest pain can be serious. Please call emergency services (108) immediately!",
    "cough": "For a cough, drink warm water with honey. Avoid cold drinks.",
    "stomach pain": "For stomach pain, avoid spicy food and drink warm water. If it's severe, book an appointment.",
    "body ache": "For body ache, take rest and stay hydrated. Combiflam can help with the pain.",
    "periods": "For menstrual cramps, you can use a heating pad, stay hydrated, and rest. Over-the-counter pain relievers like Ibuprofen can help if prescribed.",
    "pregnancy": "For pregnancy-related queries, please consult our gynecologist directly. We can book an appointment for you."
}

DOCTORS_DB = {
    "sharma": {
        "name": "Dr. Sharma",
        "specialty": "Cardiologist",
        "email": "sharma@vaaniai.com",
        "phone": "+91 9876543210",
        "availability": "Mon, Wed, Fri (10 AM - 2 PM)"
    },
    "patil": {
        "name": "Dr. Patil",
        "specialty": "General Physician",
        "email": "patil@vaaniai.com",
        "phone": "+91 9876543211",
        "availability": "Daily (9 AM - 6 PM)"
    },
    "deshmukh": {
        "name": "Dr. Deshmukh",
        "specialty": "Pediatrician",
        "email": "deshmukh@vaaniai.com",
        "phone": "+91 9876543212",
        "availability": "Tue, Thu (11 AM - 4 PM)"
    },
    "kulkarni": {
        "name": "Dr. Kulkarni",
        "specialty": "Dermatologist",
        "email": "kulkarni@vaaniai.com",
        "phone": "+91 9876543213",
        "availability": "Saturday (10 AM - 1 PM)"
    }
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
    start_time = time.time()
    user_id = payload.user_id
    
    log_event("USER", payload.text)
    user_text_lower = payload.text.lower()

    if payload.simulate_failure:
        log_event("SYSTEM", "Simulated API Failure triggered!")
        raise HTTPException(status_code=503, detail="Simulated API Timeout")

    if "human" in user_text_lower or "agent" in user_text_lower or "person" in user_text_lower:
        reply = "Connecting you to a human agent. Please hold on."
        return {"status": "success", "type": "text", "reply": reply, "latency": time.time() - start_time, "handoff": True}

    for key, ans in KNOWLEDGE_BASE.items():
        if key in user_text_lower:
            return {"status": "success", "type": "text", "reply": ans, "latency": time.time() - start_time}

    if "yes" in user_text_lower or "confirm" in user_text_lower or "हो" in user_text_lower or "हाँ" in user_text_lower:
        if user_id in pending_appointments:
            action = pending_appointments[user_id]
            
            if action["type"] == "book":
                args = action["args"]
                if supabase:
                    try:
                        response = supabase.table("appointments").insert({
                            "name": args.get("name", "John"),
                            "date": args.get("date", "2026-10-15"),
                            "time": args.get("time", "10:00"),
                            "user_id": user_id
                        }).execute()
                        
                        booking_id = response.data[0]["id"]
                        del pending_appointments[user_id]
                        log_event("DATABASE", f"Booking confirmed. ID: {booking_id[:8]}")
                        
                        reply = f"Confirmed! Your booking ID is {booking_id[:8]}."
                        return {"status": "success", "type": "text", "reply": reply, "booking_id": booking_id, "latency": time.time() - start_time}
                    except Exception as e:
                        log_event("ERROR", str(e))
                        return {"status": "error", "type": "text", "reply": "Database error."}
            
            elif action["type"] == "cancel":
                booking_id = action["args"]["booking_id"]
                if supabase:
                    try:
                        supabase.table("appointments").delete().eq("id", booking_id).execute()
                        del pending_appointments[user_id]
                        log_event("DATABASE", f"Cancelled {booking_id[:8]}")
                        return {"status": "success", "type": "text", "reply": f"Booking {booking_id[:8]} has been successfully cancelled.", "latency": time.time() - start_time}
                    except:
                        return {"status": "error", "type": "text", "reply": "Failed to cancel."}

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
                ),
                types.FunctionDeclaration(
                    name="get_medicine_info",
                    description="Get information about a medicine, its uses, price, and dosage.",
                    parameters=types.Schema(
                        type=types.Type.OBJECT,
                        properties={
                            "medicine_name": types.Schema(type=types.Type.STRING, description="Name of the medicine"),
                        },
                        required=["medicine_name"]
                    )
                ),
                types.FunctionDeclaration(
                    name="get_symptom_advice",
                    description="Get basic medical advice for a symptom like fever, headache, cold, periods, pregnancy, etc.",
                    parameters=types.Schema(
                        type=types.Type.OBJECT,
                        properties={
                            "symptom": types.Schema(type=types.Type.STRING, description="The symptom mentioned by the user"),
                        },
                        required=["symptom"]
                    )
                ),
                types.FunctionDeclaration(
                    name="get_all_doctors",
                    description="Get a list of all available doctors in the clinic.",
                    parameters=types.Schema(
                        type=types.Type.OBJECT,
                        properties={}
                    )
                ),
                types.FunctionDeclaration(
                    name="get_doctor_details",
                    description="Get detailed information (email, phone, schedule) for a specific doctor.",
                    parameters=types.Schema(
                        type=types.Type.OBJECT,
                        properties={
                            "doctor_name": types.Schema(type=types.Type.STRING, description="Name of the doctor (e.g. Sharma, Patil)"),
                        },
                        required=["doctor_name"]
                    )
                )
            ]
        )

        if user_id not in user_sessions:
            user_sessions[user_id] = []
            
        user_sessions[user_id].append(types.Content(role="user", parts=[types.Part.from_text(text=payload.text)]))
        if len(user_sessions[user_id]) > 10: 
            user_sessions[user_id] = user_sessions[user_id][-10:]

        response = client.models.generate_content(
            model='gemini-3.5-flash-lite', 
            contents=user_sessions[user_id], 
            config=types.GenerateContentConfig(
                system_instruction=(
                    "You are VAANI AI, an advanced AI voice assistant for a clinic. "
                    "Keep answers short and helpful. "
                    f"Reply ONLY in {payload.language}. "
                    "If they want to book, call book_appointment. "
                    "If they want to cancel, call cancel_appointment. "
                    "If they want to reschedule, call reschedule_appointment. "
                    "If they ask for medicine info, price, or dosage, call get_medicine_info. "
                    "If the user mentions any medical symptom (like fever, headache, cold, period cramps, pregnancy), use the get_symptom_advice tool. "
                    "If the user asks for a list of doctors, call get_all_doctors. "
                    "If the user asks about a specific doctor, call get_doctor_details. "
                    "You are a safe, empathetic medical advisor. Always add a short disclaimer that you are an AI and they should consult a doctor for severe issues. "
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
                pending_appointments[user_id] = {"type": "book", "args": args}
                reply = f"Draft ready: Appointment on {args.get('date')} at {args.get('time')}. Shall I confirm this?"
            
            elif tool_name == "cancel_appointment":
                pending_appointments[user_id] = {"type": "cancel", "args": args}
                reply = f"Are you sure you want to cancel booking {args.get('booking_id')[:8]}?"
            
            elif tool_name == "reschedule_appointment":
                reply = f"Rescheduling your booking to {args.get('new_date')} at {args.get('new_time')}. (Action Simulated)"
            
            elif tool_name == "get_medicine_info":
                med_name = args.get("medicine_name", "").lower()
                if med_name in MEDICINES_DB:
                    reply = MEDICINES_DB[med_name]
                else:
                    reply = f"Sorry, I don't have information about {med_name}. Please consult a doctor."
            
            elif tool_name == "get_symptom_advice":
                symptom = args.get("symptom", "").lower()
                matched = False
                for key in SYMPTOMS_DB:
                    if key in symptom:
                        reply = SYMPTOMS_DB[key]
                        matched = True
                        break
                if not matched:
                    reply = f"For {symptom}, please rest and stay hydrated. I recommend booking an appointment with a doctor."
            
            elif tool_name == "get_all_doctors":
                doc_list = ", ".join([f"{doc['name']} ({doc['specialty']})" for doc in DOCTORS_DB.values()])
                reply = f"Our available doctors are: {doc_list}."
                
            elif tool_name == "get_doctor_details":
                doc_name = args.get("doctor_name", "").lower()
                matched_doc = None
                for key, data in DOCTORS_DB.items():
                    if key in doc_name:
                        matched_doc = data
                        break
                if matched_doc:
                    reply = f"{matched_doc['name']} ({matched_doc['specialty']}). Email: {matched_doc['email']}, Phone: {matched_doc['phone']}. Available: {matched_doc['availability']}."
                else:
                    reply = f"Sorry, I couldn't find details for {doc_name}."

            log_event("GEMINI", f"Tool: {tool_name}")
            user_sessions[user_id].append(types.Content(role="model", parts=[types.Part.from_text(text=reply)]))
            return {"status": "success", "type": "text", "reply": reply, "latency": time.time() - start_time}
        else:
            reply = response.text
            user_sessions[user_id].append(types.Content(role="model", parts=[types.Part.from_text(text=reply)]))
            return {"status": "success", "type": "text", "reply": reply, "latency": time.time() - start_time}

    except Exception as e:
        log_event("ERROR", f"Gemini Error: {e}")
        return {"status": "success", "type": "text", "reply": "System currently offline.", "latency": time.time() - start_time}

@app.get("/api/appointments")
def get_appointments(user_id: str = Query(None)):
    if not supabase: return {"status": "error"}
    
    try:
        query = supabase.table("appointments").select("*")
        if user_id:
            query = query.eq("user_id", user_id)
            
        response = query.order("created_at", desc=True).limit(10).execute()
        return {"status": "success", "appointments": response.data}
    except Exception as e:
        log_event("ERROR", str(e))
        return {"status": "error", "message": "Failed to fetch appointments"}

@app.post("/api/cancel_appointment")
def cancel_appointment(payload: CancelRequest):
    if not supabase: return {"status": "error"}
    try:
        supabase.table("appointments").delete().eq("id", payload.booking_id).execute()
        log_event("DATABASE", f"Cancelled from dashboard: {payload.booking_id[:8]}")
        return {"status": "success", "message": "Cancelled successfully."}
    except Exception as e:
        return {"status": "error", "message": "Failed to cancel"}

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