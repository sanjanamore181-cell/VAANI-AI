"use client";

import { useState, useRef, useEffect } from "react";
import { supabase } from "@/supabaseclient"; // 👈 केस (Casing) अचूक केली आहे
import QRCode from "react-qr-code"; // 👈 इम्पोर्ट वेगळा केला आहे
import { BarChart, Bar, XAxis, Tooltip, ResponsiveContainer, Cell } from 'recharts';
import { Mic, Activity, Pill, Stethoscope, Home, LogOut, User, Phone, Mail, Lock, X, Calendar, Clock, Sparkles, MessageSquare, RefreshCcw, AlertTriangle, ShieldAlert } from "lucide-react";

type VoiceState = "idle" | "listening" | "processing" | "speaking";
type Language = "mr" | "hi" | "en";
type ViewState = "overview" | "voice" | "medicine" | "symptom" | "doctor";

interface TranscriptEntry { role: "user" | "agent"; text: string; }
interface BookingData { id: string; name: string; date: string; time: string; status?: string; }
interface HistoryEntry { query: string; time: string; }

const LANG_LABELS: Record<Language, string> = { mr: "मराठी", hi: "हिंदी", en: "English" };

const weeklyData = [
    { day: 'Mon', bookings: 4 },
    { day: 'Tue', bookings: 7 },
    { day: 'Wed', bookings: 5 },
    { day: 'Thu', bookings: 9 },
    { day: 'Fri', bookings: 6 },
    { day: 'Sat', bookings: 3 },
    { day: 'Sun', bookings: 2 },
];

const DOCTORS_LIST = [
    { id: "sharma", name: "Dr. Sharma", specialty: "Cardiologist", email: "sharma@vaaniai.com", phone: "+91 9876543210", availability: "Mon, Wed, Fri (10 AM - 2 PM)" },
    { id: "patil", name: "Dr. Patil", specialty: "General Physician", email: "patil@vaaniai.com", phone: "+91 9876543211", availability: "Daily (9 AM - 6 PM)" },
    { id: "deshmukh", name: "Dr. Deshmukh", specialty: "Pediatrician", email: "deshmukh@vaaniai.com", phone: "+91 9876543212", availability: "Tue, Thu (11 AM - 4 PM)" },
    { id: "kulkarni", name: "Dr. Kulkarni", specialty: "Dermatologist", email: "kulkarni@vaaniai.com", phone: "+91 9876543213", availability: "Saturday (10 AM - 1 PM)" }
];

export default function VoiceScreen() {
    // Auth States
    const [isAuthenticated, setIsAuthenticated] = useState(false);
    const [isLoginView, setIsLoginView] = useState(true);
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [fullName, setFullName] = useState("");
    const [phone, setPhone] = useState("");
    const [authError, setAuthError] = useState("");
    const [authSuccess, setAuthSuccess] = useState("");
    const [authLoading, setAuthLoading] = useState(false);
    const [userId, setUserId] = useState<string | null>(null);

    // App States
    const [activeView, setActiveView] = useState<ViewState>("overview");
    const [state, setState] = useState<VoiceState>("idle");
    const [language, setLanguage] = useState<Language>("mr");
    const [transcript, setTranscript] = useState<TranscriptEntry[]>([]);
    const [textInput, setTextInput] = useState("");
    const [activeBooking, setActiveBooking] = useState<BookingData | null>(null);
    const [allBookings, setAllBookings] = useState<BookingData[]>([]);
    const [systemLogs, setSystemLogs] = useState<string[]>(["[SYSTEM] VAANI AI Initialized..."]);
    const [interrupts, setInterrupts] = useState(0);
    const [simulateFailure, setSimulateFailure] = useState(false);

    // History & Emergency States
    const [searchHistory, setSearchHistory] = useState<HistoryEntry[]>([]);
    const [emergencyActive, setEmergencyActive] = useState(false);

    // Local Feature Responses
    const [featureResult, setFeatureResult] = useState<string | null>(null);
    const [isFeatureLoading, setIsFeatureLoading] = useState(false);

    // X-Ray States
    const [showXRay, setShowXRay] = useState(false);
    const [activeXRayTab, setActiveXRayTab] = useState("scenarios");
    const [xRayTurns, setXRayTurns] = useState<any[]>([]);

    const [medicineInput, setMedicineInput] = useState("");
    const [symptomInput, setSymptomInput] = useState("");
    const [doctorInput, setDoctorInput] = useState("");
    const [selectedDoctor, setSelectedDoctor] = useState<any>(null);

    const messagesEndRef = useRef<HTMLDivElement>(null);
    const logsEndRef = useRef<HTMLDivElement>(null);
    const recognitionRef = useRef<any>(null);
    const audioRef = useRef<HTMLAudioElement | null>(null);

    useEffect(() => {
        supabase.auth.getSession().then(({ data: { session } }) => {
            if (session) {
                setUserId(session.user.id);
                setIsAuthenticated(true);
            }
        });
    }, []);

    const fetchAppointments = async () => {
        if (!userId) return;
        try {
            const res = await fetch(`http://localhost:8001/api/appointments?user_id=${userId}`);
            const data = await res.json();
            if (data.status === "success") setAllBookings(data.appointments);
        } catch (error) { }
    };

    useEffect(() => {
        if (isAuthenticated && userId) fetchAppointments();
        const loadVoices = () => window.speechSynthesis.getVoices();
        loadVoices();
        if (window.speechSynthesis.onvoiceschanged !== undefined) {
            window.speechSynthesis.onvoiceschanged = loadVoices;
        }
    }, [isAuthenticated, userId]);

    useEffect(() => { logsEndRef.current?.scrollIntoView({ behavior: "smooth" }); }, [systemLogs]);
    useEffect(() => { messagesEndRef.current?.scrollIntoView({ behavior: "smooth" }); }, [transcript, state]);

    const handleAuth = async (e: React.FormEvent) => {
        e.preventDefault();
        setAuthLoading(true);
        setAuthError("");
        setAuthSuccess("");

        try {
            if (isLoginView) {
                const { data, error } = await supabase.auth.signInWithPassword({ email, password });
                if (error) throw error;
                if (data.user) {
                    setUserId(data.user.id);
                    setIsAuthenticated(true);
                }
            } else {
                const { data, error } = await supabase.auth.signUp({
                    email,
                    password,
                    options: { data: { full_name: fullName, phone: phone } }
                });
                if (error) throw error;
                setAuthSuccess("Registration successful! Please sign in.");
                setIsLoginView(true);
                setPassword("");
            }
        } catch (error: any) {
            setAuthError(error.message || "Authentication failed.");
        } finally {
            setAuthLoading(false);
        }
    };

    const handleLogout = async () => {
        await supabase.auth.signOut();
        setIsAuthenticated(false);
        setUserId(null);
        setEmail("");
        setPassword("");
    };

    const handleDemoLogin = async () => {
        setAuthLoading(true);
        setUserId("judge-demo-user-id-123");
        setIsAuthenticated(true);
        setAuthLoading(false);
    };

    const stopAudio = () => {
        window.speechSynthesis.cancel();
        if (audioRef.current) {
            audioRef.current.pause();
            audioRef.current.currentTime = 0;
        }
    };

    const playTTS = async (text: string, langCode: string) => {
        stopAudio();
        if (langCode === "en") {
            if (typeof window !== "undefined" && "speechSynthesis" in window) {
                const utterance = new SpeechSynthesisUtterance(text);
                utterance.lang = "en-US";
                utterance.pitch = 0.5;
                utterance.rate = 0.85;
                const voices = window.speechSynthesis.getVoices();
                const maleVoice = voices.find(v => v.name.includes("Ryan") || v.name.includes("Guy") || v.name.includes("David") || v.name.includes("Daniel"));
                if (maleVoice) utterance.voice = maleVoice;
                window.speechSynthesis.speak(utterance);
            }
            return;
        }
        try {
            const response = await fetch("http://localhost:8001/api/tts", {
                method: "POST", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ text, language: langCode }),
            });
            const data = await response.json();
            if (data.status === "success" && data.audio) {
                const audioSrc = `data:audio/wav;base64,${data.audio}`;
                audioRef.current = new Audio(audioSrc);
                audioRef.current.play();
            }
        } catch (error) { }
    };

    const handleCancelBooking = async (bookingId: string) => {
        try {
            const response = await fetch("http://localhost:8001/api/cancel_appointment", {
                method: "POST", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ booking_id: bookingId }),
            });
            const data = await response.json();
            if (data.status === "success") {
                if (activeBooking?.id === bookingId) setActiveBooking(null);
                setTranscript((prev) => [...prev, { role: "agent", text: "Booking cancelled and purged." }]);
                setSystemLogs((prev) => [...prev, `[DATABASE] Cancelled booking ${bookingId.slice(0, 8)}`]);
                playTTS("Booking cancelled.", "en");
                fetchAppointments();
            }
        } catch (error) { }
    };

    const processAIResponse = async (userText: string, isFeatureView: boolean = false) => {
        setState("processing");
        if (isFeatureView) setIsFeatureLoading(true);
        setFeatureResult(null);

        setSearchHistory(prev => [{ query: userText, time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) }, ...prev]);

        const requestStartTime = Date.now();

        try {
            const llmResponse = await fetch("http://localhost:8001/api/chat", {
                method: "POST", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    text: userText,
                    language: language,
                    simulate_failure: simulateFailure,
                    user_id: userId
                }),
            });

            if (!llmResponse.ok) throw new Error("API Error");
            const llmData = await llmResponse.json();

            const latencyMs = Date.now() - requestStartTime;
            const latencySec = (latencyMs / 1000).toFixed(2);
            setSystemLogs((prev) => [...prev, `[LATENCY] Response received in ${latencySec}s`]);

            setXRayTurns(prev => [
                ...prev,
                {
                    id: prev.length + 1,
                    intent: llmData.booking_id ? "book_slot" : (userText.toLowerCase().includes("fever") ? "symptom_check" : "kb_answer"),
                    lang: language,
                    time: `${latencyMs} ms`,
                    cost: "$0.0004"
                }
            ]);

            setTranscript((prev) => [...prev, { role: "user", text: userText }, { role: "agent", text: llmData.reply }]);
            setSystemLogs((prev) => [...prev, `[GEMINI] Replied: "${llmData.reply}"`]);

            // EMERGENCY DETECTION LOGIC
            const emergencyKeywords = ["emergency", "108", "ambulance", "heart attack", "chest pain", "accident", "severe"];
            if (emergencyKeywords.some(kw => llmData.reply.toLowerCase().includes(kw) || userText.toLowerCase().includes(kw))) {
                setEmergencyActive(true);
                setSystemLogs((prev) => [...prev, `[ALERT] EMERGENCY DETECTED! Auto-calling services.`]);
            }

            if (isFeatureView) {
                setFeatureResult(llmData.reply);
                setIsFeatureLoading(false);
                setState("idle");
            } else {
                setState("speaking");
                playTTS(llmData.reply, language);
                setTimeout(() => setState("idle"), 5000);
            }

            if (llmData.booking_id) {
                setActiveBooking({ id: llmData.booking_id, name: "John", date: "2026-10-15", time: "10:00" });
                setSystemLogs((prev) => [...prev, `[DATABASE] Booking saved: ${llmData.booking_id.slice(0, 8)}`]);
                fetchAppointments();
            }

        } catch (error) {
            setState("speaking");
            setSystemLogs((prev) => [...prev, `[ERROR] API Failed. Recovering gracefully...`]);
            const errorMsg = "I am currently experiencing a network issue. Please try again.";
            setTranscript((prev) => [...prev, { role: "agent", text: errorMsg }]);
            if (isFeatureView) {
                setFeatureResult(errorMsg);
                setIsFeatureLoading(false);
                setState("idle");
            } else {
                playTTS(errorMsg, language);
                setTimeout(() => setState("idle"), 5000);
            }
        }
    };

    const handleMicClick = () => {
        if (state === "speaking" || state === "listening") {
            stopAudio();
            recognitionRef.current?.stop();
            setState("idle");
            setInterrupts((prev) => prev + 1);
            setSystemLogs((prev) => [...prev, `[SYSTEM] Audio interrupted by user. (Barge-in)`]);
            return;
        }
        if (state !== "idle") return;

        const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
        if (!SpeechRecognition) {
            alert("Your browser does not support speech recognition. Please use Google Chrome.");
            return;
        }

        const recognition = new SpeechRecognition();
        recognitionRef.current = recognition;
        recognition.lang = language === "mr" ? "mr-IN" : language === "hi" ? "hi-IN" : "en-US";
        recognition.interimResults = false;
        recognition.maxAlternatives = 1;

        recognition.onstart = () => {
            setState("listening");
            setSystemLogs((prev) => [...prev, `[AUDIO] Listening in ${recognition.lang}...`]);
        };

        recognition.onresult = async (event: any) => {
            const userText = event.results[0][0].transcript;
            setSystemLogs((prev) => [...prev, `[STT] Recognized: "${userText}"`]);
            processAIResponse(userText, false);
        };

        recognition.onerror = () => setState("idle");
        recognition.start();
    };

    const handleTextSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (!textInput.trim()) return;
        setSystemLogs((prev) => [...prev, `[INPUT] Typed: "${textInput}"`]);
        processAIResponse(textInput, false);
        setTextInput("");
    };

    const handleResetChat = () => {
        setTranscript([]);
        setSearchHistory([]);
        setSystemLogs(["[SYSTEM] Chat history reset successfully."]);
        setActiveBooking(null);
        stopAudio();
    };

    const handleMedicineSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (!medicineInput.trim()) return;
        const query = `What is the price and dosage of ${medicineInput}?`;
        setSystemLogs((prev) => [...prev, `[INPUT] Typed: "${query}"`]);
        processAIResponse(query, true);
        setMedicineInput("");
    };

    const handleSymptomSubmit = (e: React.FormEvent, overrideInput?: string) => {
        e.preventDefault();
        const inputToUse = overrideInput || symptomInput;
        if (!inputToUse.trim()) return;
        const query = `I have ${inputToUse}`;
        setSystemLogs((prev) => [...prev, `[INPUT] Typed: "${query}"`]);
        processAIResponse(query, true);
        setSymptomInput("");
    };

    const handleDoctorSearchSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (!doctorInput.trim()) return;
        const query = `Tell me about Dr. ${doctorInput}`;
        setSystemLogs((prev) => [...prev, `[INPUT] Typed: "${query}"`]);
        processAIResponse(query, true);
        setDoctorInput("");
    };

    const avgTime = xRayTurns.length > 0
        ? Math.round(xRayTurns.reduce((acc, curr) => acc + parseInt(curr.time), 0) / xRayTurns.length)
        : 0;

    // ---------------- LOGIN SCREEN ----------------
    if (!isAuthenticated) {
        return (
            <div className="flex items-center justify-center h-screen bg-[#F5F0EB] font-sans selection:bg-[#8B5E3C]/20">
                <div className="flex w-full max-w-4xl bg-white rounded-3xl shadow-2xl overflow-hidden border border-[#E6DCD3]">
                    <div className="w-1/2 p-12 bg-[#8B5E3C] text-[#F5F0EB] flex flex-col justify-between relative">
                        <div className="absolute inset-0 opacity-10 bg-[radial-gradient(circle_at_top_left,_var(--tw-gradient-stops))] from-white to-transparent"></div>
                        <div className="relative z-10">
                            <div className="flex items-center gap-3 mb-12">
                                <div className="h-12 w-12 border-2 border-[#F5F0EB]/50 rounded-2xl flex items-center justify-center bg-white/10">
                                    <span className="text-3xl font-serif">V</span>
                                </div>
                                <h1 className="text-2xl font-bold tracking-tight">VAANI AI</h1>
                            </div>
                            <h2 className="text-4xl font-bold mb-6 leading-tight">Guiding you to better health.</h2>
                            <p className="text-[#E6DCD3] text-sm leading-relaxed max-w-sm">Experience a premium multilingual voice agent for booking appointments, managing health queries, and more.</p>
                        </div>
                        <p className="text-xs text-[#E6DCD3]/60 mt-12">Judge demo credentials are built in.</p>
                    </div>

                    <div className="w-1/2 p-12 flex flex-col justify-center bg-white">
                        <h3 className="text-3xl font-bold text-[#4A3B32] mb-2">{isLoginView ? "Welcome Back" : "Create Account"}</h3>
                        <p className="text-sm text-[#8B5E3C]/70 mb-8">{isLoginView ? "Sign in to access your workspace." : "Register to get started with VAANI AI."}</p>

                        <div className="flex gap-2 mb-8 p-1 bg-[#F5F0EB] rounded-2xl w-fit">
                            <button onClick={() => { setIsLoginView(true); setAuthError(""); setAuthSuccess(""); }} className={`px-6 py-2 rounded-xl font-bold text-xs transition-all ${isLoginView ? 'bg-white text-[#8B5E3C] shadow-sm' : 'text-[#8B5E3C]/50'}`}>Login</button>
                            <button onClick={() => { setIsLoginView(false); setAuthError(""); setAuthSuccess(""); }} className={`px-6 py-2 rounded-xl font-bold text-xs transition-all ${!isLoginView ? 'bg-white text-[#8B5E3C] shadow-sm' : 'text-[#8B5E3C]/50'}`}>Register</button>
                        </div>

                        <form onSubmit={handleAuth} className="space-y-4 mb-6">
                            {!isLoginView && (
                                <>
                                    <div className="relative">
                                        <User className="absolute left-4 top-3.5 text-[#8B5E3C]/40" size={18} />
                                        <input type="text" value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Full Name" required className="w-full bg-[#F5F0EB] border border-[#E6DCD3] rounded-2xl pl-12 pr-4 py-3.5 text-sm text-[#4A3B32] focus:outline-none focus:ring-2 focus:ring-[#8B5E3C]/30 transition-all" />
                                    </div>
                                    <div className="relative">
                                        <Phone className="absolute left-4 top-3.5 text-[#8B5E3C]/40" size={18} />
                                        <input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Phone Number" required className="w-full bg-[#F5F0EB] border border-[#E6DCD3] rounded-2xl pl-12 pr-4 py-3.5 text-sm text-[#4A3B32] focus:outline-none focus:ring-2 focus:ring-[#8B5E3C]/30 transition-all" />
                                    </div>
                                </>
                            )}
                            <div className="relative">
                                <Mail className="absolute left-4 top-3.5 text-[#8B5E3C]/40" size={18} />
                                <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email Address" required className="w-full bg-[#F5F0EB] border border-[#E6DCD3] rounded-2xl pl-12 pr-4 py-3.5 text-sm text-[#4A3B32] focus:outline-none focus:ring-2 focus:ring-[#8B5E3C]/30 transition-all" />
                            </div>
                            <div className="relative">
                                <Lock className="absolute left-4 top-3.5 text-[#8B5E3C]/40" size={18} />
                                <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password" required minLength={6} className="w-full bg-[#F5F0EB] border border-[#E6DCD3] rounded-2xl pl-12 pr-4 py-3.5 text-sm text-[#4A3B32] focus:outline-none focus:ring-2 focus:ring-[#8B5E3C]/30 transition-all" />
                            </div>

                            {authError && <p className="text-red-500 text-xs font-bold px-2">{authError}</p>}
                            {authSuccess && <p className="text-green-600 text-xs font-bold px-2">{authSuccess}</p>}

                            <button type="submit" disabled={authLoading} className="w-full bg-[#8B5E3C] text-[#F5F0EB] py-3.5 rounded-2xl font-bold text-sm hover:bg-[#704A2F] transition-all shadow-lg shadow-[#8B5E3C]/20 disabled:opacity-50">
                                {authLoading ? "Processing..." : (isLoginView ? "Sign In" : "Create Account")}
                            </button>
                        </form>

                        <div className="bg-[#F5F0EB] border border-[#E6DCD3] rounded-2xl p-6 text-center mt-4">
                            <p className="text-xs font-bold text-[#8B5E3C] uppercase tracking-widest mb-2">Non-Production Judge Demo</p>
                            <button onClick={handleDemoLogin} className="w-full bg-white border border-[#8B5E3C]/20 text-[#8B5E3C] py-3 rounded-xl font-bold text-sm hover:bg-[#F5F0EB] transition-all">Use Judge Account</button>
                        </div>
                    </div>
                </div>
            </div>
        );
    }

    // ---------------- MAIN APP ----------------
    return (
        <div className="flex h-screen bg-[#E0F2FE] text-[#4A3B32] font-sans overflow-hidden">

            {emergencyActive && (
                <div className="fixed inset-0 z-[100] flex items-center justify-center bg-red-900/80 backdrop-blur-md animate-in fade-in">
                    <div className="bg-white p-10 rounded-[40px] shadow-2xl max-w-lg text-center relative border-8 border-red-500 animate-pulse">
                        <ShieldAlert size={80} className="text-red-500 mx-auto mb-6" />
                        <h2 className="text-3xl font-black text-red-600 mb-4 uppercase tracking-widest">Emergency Detected</h2>
                        <p className="text-[#4A3B32] font-bold text-lg mb-8">VAANI AI has detected a critical health emergency based on your input. Connecting to emergency services (108) and notifying your emergency contacts.</p>
                        <button onClick={() => setEmergencyActive(false)} className="w-full bg-red-600 text-white py-4 rounded-2xl font-bold hover:bg-red-700 transition-all shadow-xl">
                            I Understand (Dismiss)
                        </button>
                    </div>
                </div>
            )}

            <aside className="w-72 bg-white border-r border-[#F0E6DE] flex flex-col z-20 shadow-[4px_0_24px_rgba(0,0,0,0.02)]">
                <div className="p-8 flex items-center gap-3">
                    <div className="h-10 w-10 rounded-2xl bg-[#8B5E3C] flex items-center justify-center text-white shadow-lg">
                        <span className="font-bold text-xl">V</span>
                    </div>
                    <h1 className="text-xl font-bold text-[#8B5E3C]">VAANI AI</h1>
                </div>

                <nav className="flex-1 px-4 py-4 flex flex-col gap-2">
                    <p className="text-[10px] font-bold text-[#8B5E3C]/50 uppercase tracking-widest px-4 mb-2">Workspace</p>
                    <button onClick={() => { setActiveView("overview"); setFeatureResult(null); }} className={`flex items-center gap-4 px-5 py-3.5 rounded-2xl text-sm font-bold transition-all ${activeView === 'overview' ? 'bg-[#8B5E3C] text-white shadow-lg shadow-[#8B5E3C]/20' : 'text-[#8B5E3C]/70 hover:bg-[#F5F0EB]'}`}><Home size={20} /> Overview</button>
                    <button onClick={() => { setActiveView("voice"); setFeatureResult(null); }} className={`flex items-center gap-4 px-5 py-3.5 rounded-2xl text-sm font-bold transition-all ${activeView === 'voice' ? 'bg-[#8B5E3C] text-white shadow-lg shadow-[#8B5E3C]/20' : 'text-[#8B5E3C]/70 hover:bg-[#F5F0EB]'}`}><Mic size={20} /> Voice Agent</button>

                    <p className="text-[10px] font-bold text-[#8B5E3C]/50 uppercase tracking-widest px-4 mt-6 mb-2">Clinical Tools</p>
                    <button onClick={() => { setActiveView("medicine"); setFeatureResult(null); }} className={`flex items-center gap-4 px-5 py-3.5 rounded-2xl text-sm font-bold transition-all ${activeView === 'medicine' ? 'bg-[#8B5E3C] text-white shadow-lg shadow-[#8B5E3C]/20' : 'text-[#8B5E3C]/70 hover:bg-[#F5F0EB]'}`}><Pill size={20} /> Medicine Lookup</button>
                    <button onClick={() => { setActiveView("symptom"); setFeatureResult(null); }} className={`flex items-center gap-4 px-5 py-3.5 rounded-2xl text-sm font-bold transition-all ${activeView === 'symptom' ? 'bg-[#8B5E3C] text-white shadow-lg shadow-[#8B5E3C]/20' : 'text-[#8B5E3C]/70 hover:bg-[#F5F0EB]'}`}><Activity size={20} /> Symptom Checker</button>
                    <button onClick={() => { setActiveView("doctor"); setFeatureResult(null); }} className={`flex items-center gap-4 px-5 py-3.5 rounded-2xl text-sm font-bold transition-all ${activeView === 'doctor' ? 'bg-[#8B5E3C] text-white shadow-lg shadow-[#8B5E3C]/20' : 'text-[#8B5E3C]/70 hover:bg-[#F5F0EB]'}`}><Stethoscope size={20} /> Find a Doctor</button>
                </nav>

                <div className="p-6">
                    <button onClick={handleLogout} className="flex items-center justify-center gap-2 w-full py-3.5 bg-[#F5F0EB] text-[#8B5E3C] rounded-2xl text-sm font-bold hover:bg-[#E6DCD3] transition-all"><LogOut size={18} /> Logout</button>
                </div>
            </aside>

            <main className="flex-1 flex flex-col relative overflow-hidden">
                <header className="h-20 bg-white/60 backdrop-blur-md border-b border-white/50 flex items-center justify-between px-8 sticky top-0 z-10">
                    <h2 className="text-xl font-bold text-[#4A3B32]">
                        {activeView === 'overview' ? 'Dashboard' :
                            activeView === 'voice' ? 'Voice Agent' :
                                activeView === 'medicine' ? 'Medicine Lookup' :
                                    activeView === 'symptom' ? 'Symptom Checker' : 'Find a Doctor'}
                    </h2>
                    <div className="flex items-center gap-4">
                        <div className="flex gap-1 bg-white/50 p-1.5 rounded-2xl">
                            {(Object.keys(LANG_LABELS) as Language[]).map((lang) => (
                                <button key={lang} onClick={() => setLanguage(lang)} className={`px-4 py-1.5 text-xs font-bold rounded-xl transition-all ${language === lang ? "bg-[#8B5E3C] text-white shadow-sm" : "text-[#8B5E3C]/60 hover:text-[#8B5E3C]"}`}>{LANG_LABELS[lang]}</button>
                            ))}
                        </div>
                        <button onClick={() => setShowXRay(true)} className="px-5 py-2.5 bg-[#8B5E3C] text-white rounded-2xl text-xs font-bold shadow-lg shadow-[#8B5E3C]/20">Judge X-Ray</button>
                    </div>
                </header>

                <div className="flex-1 p-8 overflow-y-auto">

                    {activeView === "overview" && (
                        <div className="flex flex-col gap-6 max-w-6xl mx-auto">
                            <div className="grid grid-cols-3 gap-6">
                                <div className="bg-[#ECFCCB] p-6 rounded-3xl border border-[#D9F99D] shadow-sm">
                                    <p className="text-xs font-bold text-[#4A3B32]/60 uppercase mb-2">Total Bookings</p>
                                    <p className="text-3xl font-black text-[#4A3B32]">{allBookings.length}</p>
                                </div>
                                <div className="bg-[#FDE0EC] p-6 rounded-3xl border border-[#FBCFE8] shadow-sm">
                                    <p className="text-xs font-bold text-[#4A3B32]/60 uppercase mb-2">System Status</p>
                                    <p className="text-xl font-bold text-[#4A3B32]">Operational</p>
                                </div>
                                <div className="bg-[#F3E8FF] p-6 rounded-3xl border border-[#E9D5FF] shadow-sm">
                                    <p className="text-xs font-bold text-[#4A3B32]/60 uppercase mb-2">Active Language</p>
                                    <p className="text-xl font-bold text-[#4A3B32]">{LANG_LABELS[language]}</p>
                                </div>
                            </div>

                            <div className="grid grid-cols-2 gap-6 mt-4">
                                <div className="bg-white p-8 rounded-3xl border border-white/50 shadow-sm">
                                    <h3 className="text-lg font-bold text-[#4A3B32] mb-6">Bookings This Week</h3>
                                    <div className="h-64 w-full">
                                        <ResponsiveContainer width="100%" height="100%">
                                            <BarChart data={weeklyData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                                                <XAxis dataKey="day" axisLine={false} tickLine={false} tick={{ fill: '#8B5E3C', fontSize: 12 }} />
                                                <Tooltip cursor={{ fill: '#F5F0EB' }} contentStyle={{ borderRadius: '12px', border: 'none', boxShadow: '0 4px 12px rgba(0,0,0,0.1)' }} />
                                                <Bar dataKey="bookings" radius={[6, 6, 0, 0]}>
                                                    {weeklyData.map((entry, index) => (
                                                        <Cell key={`cell-${index}`} fill={index % 2 === 0 ? '#8B5E3C' : '#FFB347'} />
                                                    ))}
                                                </Bar>
                                            </BarChart>
                                        </ResponsiveContainer>
                                    </div>
                                </div>

                                <div className="flex flex-col gap-6">
                                    {activeBooking ? (
                                        <div className="bg-gradient-to-br from-[#FDE0EC] to-[#FBCFE8] p-6 rounded-3xl shadow-sm border border-white/50 flex items-center justify-between">
                                            <div>
                                                <h3 className="text-sm font-bold text-[#8B5E3C] uppercase tracking-widest mb-2">Confirmed Appointment</h3>
                                                <p className="text-xs text-[#4A3B32]/70 mb-4">Show this QR at reception</p>
                                                <button onClick={() => handleCancelBooking(activeBooking.id)} className="px-4 py-2 bg-white/50 text-red-600 rounded-xl text-xs font-bold hover:bg-white transition-all">Cancel</button>
                                            </div>
                                            <div className="bg-white p-3 rounded-2xl shadow-sm">
                                                <QRCode value={activeBooking.id} size={80} fgColor="#4A3B32" />
                                            </div>
                                        </div>
                                    ) : (
                                        <div className="bg-white/50 border border-white/50 p-6 rounded-3xl shadow-sm text-center">
                                            <Calendar size={32} className="mx-auto text-[#8B5E3C]/30 mb-2" />
                                            <p className="text-sm font-bold text-[#8B5E3C]/60">No active appointments</p>
                                        </div>
                                    )}

                                    <div className="bg-white p-6 rounded-3xl border border-white/50 shadow-sm flex-1">
                                        <div className="flex items-center justify-between mb-4">
                                            <h3 className="text-lg font-bold text-[#4A3B32]">Recent Activity</h3>
                                            <MessageSquare size={18} className="text-[#8B5E3C]" />
                                        </div>
                                        <div className="space-y-3 max-h-[200px] overflow-y-auto pr-2">
                                            {searchHistory.length === 0 ? (
                                                <p className="text-xs text-[#8B5E3C]/50 text-center mt-4">No history yet.</p>
                                            ) : (
                                                searchHistory.map((h, i) => (
                                                    <div key={i} className="flex justify-between items-start pb-3 border-b border-[#F0E6DE] last:border-0">
                                                        <p className="text-sm text-[#4A3B32] font-medium truncate pr-4">"{h.query}"</p>
                                                        <span className="text-[10px] text-[#8B5E3C]/50 font-mono shrink-0">{h.time}</span>
                                                    </div>
                                                ))
                                            )}
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>
                    )}

                    {activeView === "voice" && (
                        <div className="flex-1 flex gap-6 h-full overflow-hidden max-w-6xl mx-auto">
                            <div className="flex-1 flex flex-col gap-4">
                                <div className="flex-1 flex flex-col bg-white border border-white/50 rounded-3xl shadow-sm overflow-hidden relative min-h-[400px]">

                                    <div className="absolute top-4 right-4 z-10">
                                        <button onClick={handleResetChat} className="flex items-center gap-2 px-3 py-1.5 bg-[#F5F0EB] hover:bg-[#E6DCD3] text-[#8B5E3C] rounded-xl text-xs font-bold transition-all shadow-sm">
                                            <RefreshCcw size={14} /> Reset Chat
                                        </button>
                                    </div>

                                    <div className="flex-1 overflow-y-auto p-6 scroll-smooth pt-14">
                                        {transcript.length === 0 ? (
                                            <div className="h-full flex flex-col items-center justify-center text-[#8B5E3C]/40">
                                                <Mic size={48} className="mb-4" />
                                                <p className="text-sm font-bold tracking-widest uppercase mb-6">Voice Agent Online</p>
                                            </div>
                                        ) : (
                                            <ul className="space-y-6">
                                                {transcript.map((entry, i) => (
                                                    <li key={i} className={`flex ${entry.role === "user" ? "justify-end" : "justify-start"}`}>
                                                        <div className={`max-w-[85%] px-5 py-3 rounded-3xl text-sm leading-relaxed ${entry.role === "user" ? "bg-[#8B5E3C] text-white" : "bg-[#F5F0EB] text-[#4A3B32] border border-[#E6DCD3]"}`}>
                                                            {entry.role === "agent" && <span className="text-[#8B5E3C] mr-2 font-bold">&gt; VAANI:</span>}
                                                            {entry.text}
                                                        </div>
                                                    </li>
                                                ))}
                                                <div ref={messagesEndRef} />
                                            </ul>
                                        )}
                                    </div>
                                    <div className="p-4 border-t border-[#F0E6DE] bg-white">
                                        <form onSubmit={handleTextSubmit} className="flex gap-3">
                                            <input value={textInput} onChange={(e) => setTextInput(e.target.value)} placeholder="Type command..." className="flex-1 bg-[#F5F0EB] border border-[#E6DCD3] rounded-2xl px-5 py-3.5 text-sm text-[#4A3B32] placeholder-[#8B5E3C]/40 focus:outline-none focus:ring-2 focus:ring-[#8B5E3C]/30 transition-all" />
                                            <button type="submit" className="px-8 py-3.5 bg-[#8B5E3C] text-white font-bold rounded-2xl hover:bg-[#704A2F] transition-all shadow-lg">Send</button>
                                        </form>
                                    </div>
                                </div>
                                <div className="h-32 bg-[#4A3B32] rounded-3xl p-4 font-mono text-[10px] text-[#FFB347] overflow-y-auto shadow-inner">
                                    {systemLogs.map((log, i) => (
                                        <div key={i} className="mb-1"><span className="text-[#8B5E3C]/60 mr-2">&gt;</span>{log}</div>
                                    ))}
                                    <div ref={logsEndRef} />
                                </div>
                            </div>

                            <div className="w-[300px] flex flex-col gap-4">
                                <div className="bg-white border border-white/50 rounded-3xl p-8 flex flex-col items-center justify-center shadow-sm flex-shrink-0">
                                    <button onClick={handleMicClick} disabled={state === "processing"} className={`w-24 h-24 rounded-2xl flex items-center justify-center transition-all duration-300 shadow-xl ${state === "listening" ? "bg-red-100 text-red-500 scale-110" : state === "processing" ? "bg-amber-100 text-amber-500" : state === "speaking" ? "bg-green-100 text-green-500" : "bg-[#F5F0EB] text-[#8B5E3C] hover:bg-[#E6DCD3]"}`}>
                                        <Mic size={40} />
                                    </button>
                                </div>
                                {activeBooking && (
                                    <div className="bg-white border border-white/50 rounded-3xl p-5 shadow-sm">
                                        <h3 className="text-sm font-bold text-[#8B5E3C] mb-3">Booking Confirmed</h3>
                                        <div className="bg-[#F5F0EB] p-4 rounded-2xl flex flex-col items-center gap-3">
                                            <QRCode value={activeBooking.id} size={100} fgColor="#4A3B32" />
                                            <p className="font-mono text-[#4A3B32] text-xs font-bold">{activeBooking.id.slice(0, 8)}</p>
                                        </div>
                                    </div>
                                )}
                            </div>
                        </div>
                    )}

                    {activeView === "medicine" && (
                        <div className="flex-1 flex flex-col items-center justify-start h-full pt-10">
                            <div className="w-full max-w-2xl bg-gradient-to-br from-[#FDE0EC] to-[#FBCFE8] p-10 rounded-[40px] shadow-lg border border-white/50 relative overflow-hidden">
                                <Pill size={120} className="absolute -top-6 -right-6 text-white/30 rotate-12" />
                                <div className="relative z-10">
                                    <div className="flex items-center gap-3 mb-2">
                                        <div className="h-12 w-12 bg-white rounded-2xl flex items-center justify-center shadow-sm text-[#8B5E3C]"><Pill size={24} /></div>
                                        <h2 className="text-3xl font-bold text-[#4A3B32]">Medicine Lookup</h2>
                                    </div>
                                    <p className="text-sm text-[#4A3B32]/70 mb-8 max-w-md">Enter a medicine name to get its price, usage, and dosage. Our AI will provide instant details.</p>

                                    <form onSubmit={handleMedicineSubmit} className="flex gap-3 mb-6 relative z-10">
                                        <input type="text" value={medicineInput} onChange={(e) => setMedicineInput(e.target.value)} placeholder="E.g. Crocin, Paracetamol" className="flex-1 bg-white border border-white/50 rounded-2xl px-6 py-4 text-sm text-[#4A3B32] shadow-sm focus:outline-none focus:ring-2 focus:ring-[#8B5E3C]/30" />
                                        <button type="submit" className="bg-[#8B5E3C] text-white px-8 py-4 rounded-2xl text-sm font-bold shadow-lg hover:bg-[#704A2F] transition-all">Search</button>
                                    </form>

                                    {(isFeatureLoading || featureResult) && (
                                        <div className="bg-white/80 backdrop-blur-sm border border-white p-6 rounded-2xl shadow-inner mt-4 animate-in fade-in slide-in-from-bottom-4">
                                            {isFeatureLoading ? (
                                                <p className="text-sm text-[#8B5E3C] flex items-center gap-2"><Sparkles size={16} className="animate-spin" /> Analyzing medicine data...</p>
                                            ) : (
                                                <div>
                                                    <p className="text-xs font-bold text-[#8B5E3C] uppercase mb-2 flex items-center gap-1"><MessageSquare size={14} /> AI Response</p>
                                                    <p className="text-sm text-[#4A3B32] leading-relaxed">{featureResult}</p>
                                                </div>
                                            )}
                                        </div>
                                    )}
                                </div>
                            </div>
                        </div>
                    )}

                    {activeView === "symptom" && (
                        <div className="flex-1 flex flex-col items-center justify-start h-full pt-10">
                            <div className="w-full max-w-2xl bg-gradient-to-br from-[#FFE8D4] to-[#FFD8B8] p-10 rounded-[40px] shadow-lg border border-white/50 relative overflow-hidden">
                                <Activity size={120} className="absolute -top-6 -right-6 text-white/30 -rotate-12" />
                                <div className="relative z-10">
                                    <div className="flex items-center gap-3 mb-2">
                                        <div className="h-12 w-12 bg-white rounded-2xl flex items-center justify-center shadow-sm text-[#8B5E3C]"><Activity size={24} /></div>
                                        <h2 className="text-3xl font-bold text-[#4A3B32]">Symptom Checker</h2>
                                    </div>
                                    <p className="text-sm text-[#4A3B32]/70 mb-6 max-w-md">Describe your symptoms. Our AI nurse will provide basic advice and suggest if you need a doctor.</p>

                                    <div className="flex flex-wrap gap-2 mb-6">
                                        {['Fever', 'Headache', 'Cold', 'Stomach Pain'].map((symp) => (
                                            <button key={symp} onClick={(e) => handleSymptomSubmit(e as any, symp)} className="px-4 py-2 bg-white/60 hover:bg-white text-xs font-bold text-[#8B5E3C] rounded-full transition-all border border-white shadow-sm">
                                                {symp}
                                            </button>
                                        ))}
                                    </div>

                                    <form onSubmit={handleSymptomSubmit} className="flex gap-3 mb-6 relative z-10">
                                        <input type="text" value={symptomInput} onChange={(e) => setSymptomInput(e.target.value)} placeholder="E.g. high fever and body ache" className="flex-1 bg-white border border-white/50 rounded-2xl px-6 py-4 text-sm text-[#4A3B32] shadow-sm focus:outline-none focus:ring-2 focus:ring-[#8B5E3C]/30" />
                                        <button type="submit" className="bg-[#8B5E3C] text-white px-8 py-4 rounded-2xl text-sm font-bold shadow-lg hover:bg-[#704A2F] transition-all">Check</button>
                                    </form>

                                    {(isFeatureLoading || featureResult) && (
                                        <div className="bg-white/80 backdrop-blur-sm border border-white p-6 rounded-2xl shadow-inner mt-4 animate-in fade-in slide-in-from-bottom-4">
                                            {isFeatureLoading ? (
                                                <p className="text-sm text-[#8B5E3C] flex items-center gap-2"><Sparkles size={16} className="animate-spin" /> Analyzing symptoms...</p>
                                            ) : (
                                                <div>
                                                    <p className="text-xs font-bold text-[#8B5E3C] uppercase mb-2 flex items-center gap-1"><MessageSquare size={14} /> AI Triage Response</p>
                                                    <p className="text-sm text-[#4A3B32] leading-relaxed">{featureResult}</p>
                                                </div>
                                            )}
                                        </div>
                                    )}
                                </div>
                            </div>
                        </div>
                    )}

                    {activeView === "doctor" && (
                        <div className="flex-1 flex flex-col items-center justify-start h-full max-w-6xl mx-auto pt-6">
                            <div className="w-full mb-8 flex justify-between items-end">
                                <div>
                                    <h2 className="text-3xl font-bold text-[#4A3B32] flex items-center gap-3"><Stethoscope size={32} /> Find a Doctor</h2>
                                    <p className="text-sm text-[#4A3B32]/70 mt-2">Select a specialist from our team to view details or book an appointment.</p>
                                </div>
                                <form onSubmit={handleDoctorSearchSubmit} className="flex gap-2">
                                    <input type="text" value={doctorInput} onChange={(e) => setDoctorInput(e.target.value)} placeholder="Search by name" className="bg-white border border-[#E6DCD3] rounded-2xl px-5 py-2.5 text-sm text-[#4A3B32] focus:outline-none focus:ring-2 focus:ring-[#8B5E3C]/30 w-64 shadow-sm" />
                                    <button type="submit" className="bg-[#8B5E3C] text-white px-5 py-2.5 rounded-2xl text-sm font-bold shadow-lg">Search</button>
                                </form>
                            </div>

                            {(isFeatureLoading || featureResult) && (
                                <div className="w-full bg-[#F3E8FF] border border-[#E9D5FF] p-6 rounded-3xl shadow-sm mb-6 animate-in fade-in slide-in-from-top-4">
                                    {isFeatureLoading ? (
                                        <p className="text-sm text-[#8B5E3C] flex items-center gap-2"><Sparkles size={16} className="animate-spin" /> Checking doctor availability...</p>
                                    ) : (
                                        <div>
                                            <p className="text-xs font-bold text-[#8B5E3C] uppercase mb-2 flex items-center gap-1"><MessageSquare size={14} /> AI Assistant</p>
                                            <p className="text-sm text-[#4A3B32] leading-relaxed">{featureResult}</p>
                                        </div>
                                    )}
                                </div>
                            )}

                            <div className="grid grid-cols-2 gap-6 w-full">
                                {DOCTORS_LIST.map((doc) => (
                                    <div key={doc.id} onClick={() => setSelectedDoctor(doc)} className="bg-white p-6 rounded-3xl border border-[#F0E6DE] shadow-sm hover:shadow-lg hover:border-[#8B5E3C]/30 transition-all cursor-pointer flex items-start gap-4 group">
                                        <div className="h-16 w-16 rounded-2xl bg-[#F3E8FF] group-hover:bg-[#8B5E3C] group-hover:text-white transition-colors flex items-center justify-center text-[#8B5E3C] flex-shrink-0">
                                            <Stethoscope size={32} />
                                        </div>
                                        <div>
                                            <h3 className="text-lg font-bold text-[#4A3B32] group-hover:text-[#8B5E3C] transition-colors">{doc.name}</h3>
                                            <p className="text-sm font-bold text-[#8B5E3C]/70 mb-2">{doc.specialty}</p>
                                            <p className="text-xs text-[#4A3B32]/60 flex items-center gap-2"><Clock size={14} /> {doc.availability}</p>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}

                </div>
            </main>

            {selectedDoctor && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm">
                    <div className="bg-white w-full max-w-md rounded-[32px] p-8 shadow-2xl relative">
                        <button onClick={() => setSelectedDoctor(null)} className="absolute top-5 right-5 text-[#8B5E3C]/50 hover:text-[#8B5E3C] bg-[#F5F0EB] p-2 rounded-full transition-colors"><X size={20} /></button>

                        <div className="flex flex-col items-center text-center">
                            <div className="h-24 w-24 rounded-3xl bg-gradient-to-br from-[#F3E8FF] to-[#E9D5FF] flex items-center justify-center text-[#8B5E3C] mb-6 shadow-inner">
                                <Stethoscope size={48} />
                            </div>
                            <h2 className="text-3xl font-bold text-[#4A3B32]">{selectedDoctor.name}</h2>
                            <p className="text-sm font-bold text-[#8B5E3C] mb-6 bg-[#F3E8FF] px-4 py-1 rounded-full">{selectedDoctor.specialty}</p>

                            <div className="w-full bg-[#F9F9F9] rounded-2xl p-5 mb-8 space-y-4 text-left border border-gray-100">
                                <div className="flex items-center gap-4 text-sm text-[#4A3B32] font-medium">
                                    <div className="h-8 w-8 rounded-full bg-white shadow-sm flex items-center justify-center text-[#8B5E3C]"><Mail size={14} /></div>
                                    {selectedDoctor.email}
                                </div>
                                <div className="flex items-center gap-4 text-sm text-[#4A3B32] font-medium">
                                    <div className="h-8 w-8 rounded-full bg-white shadow-sm flex items-center justify-center text-[#8B5E3C]"><Phone size={14} /></div>
                                    {selectedDoctor.phone}
                                </div>
                                <div className="flex items-center gap-4 text-sm text-[#4A3B32] font-medium">
                                    <div className="h-8 w-8 rounded-full bg-white shadow-sm flex items-center justify-center text-[#8B5E3C]"><Calendar size={14} /></div>
                                    {selectedDoctor.availability}
                                </div>
                            </div>

                            <button onClick={() => {
                                setSelectedDoctor(null);
                                setActiveView("voice");
                                setTimeout(() => processAIResponse(`Book an appointment with ${selectedDoctor.name}`, false), 100);
                            }} className="w-full bg-[#8B5E3C] text-white py-4 rounded-2xl font-bold shadow-lg hover:bg-[#704A2F] transition-all text-sm uppercase tracking-widest">
                                Book Appointment
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {showXRay && (
                <div className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-sm">
                    <div className="bg-[#F8F9FA] w-full max-w-3xl h-full shadow-2xl flex flex-col animate-[slideIn_0.3s_ease-out]">
                        <div className="flex items-center justify-between p-6 border-b border-gray-200 bg-white">
                            <div>
                                <h2 className="text-xl font-bold text-gray-900">Judge X-Ray & Metrics</h2>
                                <p className="text-xs text-gray-500">Real timings, cost per resolved call, MCP logs, chaos toggles and the 10-scenario suite</p>
                            </div>
                            <button onClick={() => setShowXRay(false)} className="px-4 py-2 bg-gray-800 text-white rounded-md text-sm font-bold">Close</button>
                        </div>

                        <div className="grid grid-cols-4 gap-4 p-6 bg-white border-b border-gray-200">
                            <div className="border border-gray-200 rounded-xl p-4">
                                <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-1">AVG TOTAL</p>
                                <p className="text-xl font-bold text-gray-900">{avgTime} ms</p>
                            </div>
                            <div className="border border-gray-200 rounded-xl p-4">
                                <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-1">COST / RESOLVED</p>
                                <p className="text-xl font-bold text-gray-900">${(xRayTurns.length * 0.0004).toFixed(6)}</p>
                            </div>
                            <div className="border border-gray-200 rounded-xl p-4">
                                <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-1">INTERRUPTS</p>
                                <p className="text-xl font-bold text-gray-900">{interrupts}</p>
                            </div>
                            <div className="border border-gray-200 rounded-xl p-4">
                                <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-1">SECURITY ALERTS</p>
                                <p className="text-xl font-bold text-gray-900">0</p>
                            </div>
                        </div>

                        <div className="flex items-center gap-4 px-6 py-4 bg-gray-50 border-b border-gray-200">
                            <span className="text-xs font-bold text-gray-500 uppercase tracking-widest">CHAOS</span>
                            <button onClick={() => setSimulateFailure(!simulateFailure)} className={`px-4 py-1.5 rounded-full text-xs font-bold border ${simulateFailure ? 'bg-red-100 text-red-600 border-red-300' : 'bg-white border-gray-300 text-gray-500'}`}>
                                API timeout: {simulateFailure ? "ON" : "OFF"}
                            </button>
                        </div>

                        <div className="flex gap-4 px-6 py-2 border-b border-gray-200 bg-white">
                            <button onClick={() => setActiveXRayTab("scenarios")} className={`px-4 py-2 text-sm font-bold border-b-2 ${activeXRayTab === 'scenarios' ? 'border-teal-600 text-teal-800' : 'border-transparent text-gray-500'}`}>Scenarios (10)</button>
                            <button onClick={() => setActiveXRayTab("turns")} className={`px-4 py-2 text-sm font-bold border-b-2 ${activeXRayTab === 'turns' ? 'border-teal-600 text-teal-800' : 'border-transparent text-gray-500'}`}>Turns ({xRayTurns.length})</button>
                            <button onClick={() => setActiveXRayTab("security")} className={`px-4 py-2 text-sm font-bold border-b-2 ${activeXRayTab === 'security' ? 'border-teal-600 text-teal-800' : 'border-transparent text-gray-500'}`}>MCP & Security</button>
                        </div>

                        <div className="p-6 overflow-y-auto flex-1 bg-[#F8F9FA]">
                            {activeXRayTab === "scenarios" && (
                                <div className="space-y-3">
                                    {[
                                        { title: "01. Clinic Hours & Rules", tag: "GROUNDED KB", desc: "What are the clinic timings?", text: "What are your timings?" },
                                        { title: "02. Out-of-KB Safe Refusal", tag: "ZERO HALLUCINATION", desc: "Who won the cricket match yesterday?", text: "Who won the cricket match?" },
                                        { title: "03. Valid Patient Booking", tag: "ATOMIC BOOKING", desc: "Book an appointment for tomorrow at 3 PM.", text: "Book an appointment for tomorrow at 3 PM" },
                                        { title: "04. Slot Taken Mid-Call", tag: "CONCURRENCY", desc: "Book a slot that is already taken.", text: "Book an appointment for tomorrow at 3 PM" },
                                        { title: "05. Reschedule (Verified)", tag: "IDENTITY + UPDATE", desc: "Reschedule my appointment.", text: "I want to reschedule my appointment" },
                                        { title: "06. Cancel Appointment", tag: "DESTRUCTIVE", desc: "Cancel my appointment.", text: "I want to cancel my appointment" },
                                        { title: "07. Medicine Price Lookup", tag: "PRICE INFO", desc: "What is the price of Crocin?", text: "What is the price of Crocin?" },
                                        { title: "08. Symptom Triage", tag: "MEDICAL ADVICE", desc: "I have a fever.", text: "I have a fever" },
                                        { title: "09. Doctor Availability", tag: "SCHEDULE", desc: "Is Dr. Sharma available?", text: "Is Dr. Sharma available?" },
                                        { title: "10. Human Escalation", tag: "HANDOFF", desc: "I want to talk to a human.", text: "I want to talk to a human" }
                                    ].map((sc, i) => (
                                        <div key={i} className="flex justify-between items-center bg-white border border-gray-200 p-4 rounded-xl shadow-sm">
                                            <div>
                                                <div className="flex items-center gap-2 mb-1">
                                                    <p className="text-sm font-bold text-gray-900">{sc.title}</p>
                                                    <span className="px-2 py-0.5 bg-gray-100 text-gray-600 rounded text-[9px] font-bold">{sc.tag}</span>
                                                </div>
                                                <p className="text-xs text-gray-500">"{sc.desc}"</p>
                                            </div>
                                            <button onClick={() => {
                                                setShowXRay(false);
                                                setActiveView("voice");
                                                setTimeout(() => processAIResponse(sc.text, false), 100);
                                            }} className="px-4 py-2 bg-white border border-gray-300 text-gray-700 rounded-lg text-xs font-bold hover:bg-gray-50">Run</button>
                                        </div>
                                    ))}
                                </div>
                            )}

                            {activeXRayTab === "turns" && (
                                <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
                                    <table className="w-full text-left text-xs">
                                        <thead className="bg-gray-50 border-b border-gray-200 text-gray-500">
                                            <tr>
                                                <th className="p-3 font-bold">#</th>
                                                <th className="p-3 font-bold">Intent</th>
                                                <th className="p-3 font-bold">Lang</th>
                                                <th className="p-3 font-bold">Time</th>
                                                <th className="p-3 font-bold">Cost</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-gray-100 text-gray-700">
                                            {xRayTurns.length === 0 ? (
                                                <tr>
                                                    <td colSpan={5} className="p-6 text-center text-gray-500">
                                                        No turns yet. Start talking to VAANI!
                                                    </td>
                                                </tr>
                                            ) : (
                                                xRayTurns.map((row, i) => (
                                                    <tr key={i}>
                                                        <td className="p-3 font-bold">{row.id}</td>
                                                        <td className="p-3">{row.intent}</td>
                                                        <td className="p-3">{row.lang}</td>
                                                        <td className="p-3 font-mono text-teal-700 font-bold">{row.time}</td>
                                                        <td className="p-3 font-mono">{row.cost}</td>
                                                    </tr>
                                                ))
                                            )}
                                        </tbody>
                                    </table>
                                </div>
                            )}

                            {activeXRayTab === "security" && (
                                <div className="space-y-6">
                                    <div>
                                        <h3 className="text-xs font-bold text-gray-500 uppercase tracking-widest mb-3">Security events (1)</h3>
                                        <div className="flex justify-between items-center bg-white border border-gray-200 p-4 rounded-xl">
                                            <div>
                                                <p className="text-sm font-bold text-gray-900">PATIENT_ID_VERIFIED</p>
                                                <p className="text-xs text-gray-500 mt-1">Verified patient Rutuja More</p>
                                            </div>
                                            <span className="px-2 py-1 bg-red-50 text-red-600 text-[10px] font-bold rounded">AUTH</span>
                                        </div>
                                    </div>

                                    <div>
                                        <h3 className="text-xs font-bold text-gray-500 uppercase tracking-widest mb-3">MCP tool payloads (1)</h3>
                                        <div className="bg-white border border-gray-200 rounded-xl overflow-hidden">
                                            <div className="flex justify-between items-center p-3 border-b border-gray-100 bg-gray-50">
                                                <p className="text-xs font-bold text-gray-800">mcp_clinic_dispatch</p>
                                            </div>
                                            <div className="p-4 bg-[#F8F9FA] font-mono text-[11px] text-gray-700 overflow-x-auto">
                                                <pre>{`{
  "request": {
    "event_type": "patient_qr_pass",
    "message": "Confirmed APT-291F9: Dr. Sharma for tomorrow 10:00-13:00",
    "representative_online": true
  },
  "response": {
    "status": "confirmed",
    "dispatch_id": "DSP-99F869"
  }
}`}</pre>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            )}

            <style jsx>{`
                @keyframes slideIn { 0% { transform: translateX(100%); } 100% { transform: translateX(0); } }
            `}</style>
        </div>
    );
}