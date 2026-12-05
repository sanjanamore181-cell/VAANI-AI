"use client";

import { useState, useRef, useEffect } from "react";

// Backend URL: Vercel var NEXT_PUBLIC_API_URL set kar, local madhe localhost vaprla jaato
const API_URL = (process.env.NEXT_PUBLIC_API_URL || "https://vaani-ai-7wa7.onrender.com").replace(/\/$/, "");

type VoiceState = "idle" | "listening" | "processing" | "speaking";
type Language = "mr" | "hi" | "en";

interface TranscriptEntry { role: "user" | "agent"; text: string; }
interface BookingData { id: string; name: string; date: string; time: string; status?: string; }

const LANG_LABELS: Record<Language, string> = { mr: "मराठी", hi: "हिंदी", en: "English" };

export default function VoiceScreen() {
    const [state, setState] = useState<VoiceState>("idle");
    const [language, setLanguage] = useState<Language>("mr");
    const [transcript, setTranscript] = useState<TranscriptEntry[]>([]);
    const [textInput, setTextInput] = useState("");

    const [activeBooking, setActiveBooking] = useState<BookingData | null>(null);
    const [allBookings, setAllBookings] = useState<BookingData[]>([]);
    const [showDatabase, setShowDatabase] = useState(false);
    const [systemLogs, setSystemLogs] = useState<string[]>(["[SYSTEM] VAANI AI Initialized..."]);
    const [totalCost, setTotalCost] = useState(0);
    const [simulateFailure, setSimulateFailure] = useState(false);

    const messagesEndRef = useRef<HTMLDivElement>(null);
    const logsEndRef = useRef<HTMLDivElement>(null);
    const recognitionRef = useRef<any>(null);
    const audioRef = useRef<HTMLAudioElement | null>(null);

    const fetchAppointments = async () => {
        try {
            const res = await fetch(API_URL + "/api/appointments");
            const data = await res.json();
            if (data.status === "success") setAllBookings(data.appointments);
        } catch (error) { }
    };

    useEffect(() => {
        fetchAppointments();
        const loadVoices = () => window.speechSynthesis.getVoices();
        loadVoices();
        if (window.speechSynthesis.onvoiceschanged !== undefined) {
            window.speechSynthesis.onvoiceschanged = loadVoices;
        }
    }, []);

    useEffect(() => { logsEndRef.current?.scrollIntoView({ behavior: "smooth" }); }, [systemLogs]);
    useEffect(() => { messagesEndRef.current?.scrollIntoView({ behavior: "smooth" }); }, [transcript, state]);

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
            const response = await fetch(API_URL + "/api/tts", {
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
            const response = await fetch(API_URL + "/api/cancel_appointment", {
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

    const processAIResponse = async (userText: string) => {
        setState("processing");
        const requestStartTime = Date.now();
        setTotalCost((prev) => prev + 0.0004);

        try {
            const llmResponse = await fetch(API_URL + "/api/chat", {
                method: "POST", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ text: userText, language: language, simulate_failure: simulateFailure }),
            });

            if (!llmResponse.ok) throw new Error("API Error");
            const llmData = await llmResponse.json();

            const latency = llmData.latency ? llmData.latency.toFixed(2) : ((Date.now() - requestStartTime) / 1000).toFixed(2);
            setSystemLogs((prev) => [...prev, `[LATENCY] Response received in ${latency}s`]);

            setState("speaking");
            setTranscript((prev) => [...prev, { role: "agent", text: llmData.reply }]);
            setSystemLogs((prev) => [...prev, `[GEMINI] Replied: "${llmData.reply}"`]);

            if (llmData.booking_id) {
                setActiveBooking({ id: llmData.booking_id, name: "John", date: "2026-10-15", time: "10:00" });
                setSystemLogs((prev) => [...prev, `[DATABASE] Booking saved: ${llmData.booking_id.slice(0, 8)}`]);
                fetchAppointments();
            }
            playTTS(llmData.reply, language);
        } catch (error) {
            setState("speaking");
            setSystemLogs((prev) => [...prev, `[ERROR] API Failed. Recovering gracefully...`]);
            setTranscript((prev) => [...prev, { role: "agent", text: "I am currently experiencing a network issue. Please try again." }]);
            playTTS("I am currently experiencing a network issue.", language);
        }
        setTimeout(() => setState("idle"), 5000);
    };

    const handleMicClick = () => {
        if (state === "speaking" || state === "listening") {
            stopAudio();
            recognitionRef.current?.stop();
            setState("idle");
            setSystemLogs((prev) => [...prev, `[SYSTEM] Audio interrupted by user.`]);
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
            setTranscript((prev) => [...prev, { role: "user", text: userText }]);
            setSystemLogs((prev) => [...prev, `[STT] Recognized: "${userText}"`]);
            processAIResponse(userText);
        };

        recognition.onerror = () => setState("idle");
        recognition.start();
    };

    const handleTextSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!textInput.trim()) return;

        const userText = textInput;
        setTranscript((prev) => [...prev, { role: "user", text: userText }]);
        setTextInput("");
        setSystemLogs((prev) => [...prev, `[INPUT] Typed: "${userText}"`]);
        processAIResponse(userText);
    };

    return (
        <div className={`flex flex-col h-screen bg-[#050505] text-white font-sans overflow-hidden relative selection:bg-indigo-500/30 ${simulateFailure ? 'animate-[glitch_0.2s_ease-in-out_infinite]' : ''}`}>

            {/* Background Gradient */}
            <div className="absolute inset-0 z-0">
                <div className="absolute top-0 left-0 w-full h-full bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-blue-900/10 via-black to-black"></div>
            </div>

            {/* Header - Now using Indigo/Blue instead of Red */}
            <header className="relative z-20 flex items-center justify-between px-8 py-4 border-b border-white/10 bg-black/60 backdrop-blur-md">
                <div className="flex items-center gap-4">
                    <div className="h-10 w-10 border border-indigo-500 rounded flex items-center justify-center shadow-[0_0_15px_rgba(99,102,241,0.5)] bg-black">
                        <span className="text-indigo-400 font-black text-2xl">V</span>
                    </div>
                    <div>
                        <h1 className="text-xl font-black text-white tracking-[0.2em] uppercase">VAANI AI</h1>
                        <p className="text-[10px] text-indigo-400 tracking-widest uppercase">Enterprise Voice System</p>
                    </div>
                </div>

                <div className="flex items-center gap-4">
                    <div className="px-3 py-1 bg-zinc-900 border border-zinc-700 rounded-md text-xs font-mono text-zinc-400">
                        Est. Cost: <span className="text-green-400">${totalCost.toFixed(4)}</span>
                    </div>
                    <div className="flex gap-2 p-1 border border-white/10 rounded-lg bg-black/50 backdrop-blur-md">
                        {(Object.keys(LANG_LABELS) as Language[]).map((lang) => (
                            <button key={lang} onClick={() => setLanguage(lang)} className={`px-4 py-1.5 text-xs font-bold uppercase tracking-widest transition-all rounded-md ${language === lang ? "bg-indigo-600 text-white shadow-[0_0_15px_rgba(99,102,241,0.6)]" : "text-zinc-400 hover:text-white hover:bg-white/10"}`}>{LANG_LABELS[lang]}</button>
                        ))}
                    </div>
                </div>
            </header>

            <main className="relative z-10 flex-1 flex flex-col md:flex-row max-w-7xl w-full mx-auto p-6 gap-6 overflow-hidden">

                {/* Left Column: Chat & Logs */}
                <div className="flex-1 flex flex-col gap-4 overflow-hidden">
                    <div className="flex-1 flex flex-col bg-black/40 backdrop-blur-xl border border-white/10 rounded-2xl shadow-2xl overflow-hidden relative">
                        <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-indigo-500 via-purple-500 to-indigo-500 opacity-80"></div>

                        <div className="flex-1 overflow-y-auto p-6 scroll-smooth">
                            {transcript.length === 0 ? (
                                /* NEW: Professional Empty State */
                                <div className="h-full flex flex-col items-center justify-center text-zinc-500">
                                    <svg className="w-16 h-16 mb-4 text-indigo-500/50" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M19 11a7 7 0 01-7 7m0 0a7 7 0 01-7-7m7 7v4m0 0H8m4 0h4m-4-8a3 3 0 01-3-3V5a3 3 0 116 0v6a3 3 0 01-3 3z" />
                                    </svg>
                                    <p className="text-sm font-bold tracking-widest uppercase mb-6">Voice Agent Online</p>

                                    <div className="flex flex-col gap-2 w-full max-w-sm">
                                        <p className="text-xs text-zinc-600 uppercase tracking-widest text-center mb-2">Try saying</p>
                                        <button onClick={() => { setTextInput("Book an appointment for tomorrow at 3 PM"); }} className="text-xs text-indigo-300 border border-indigo-500/30 bg-indigo-500/10 px-4 py-2 rounded-lg hover:bg-indigo-500/20 transition-all text-left">"Book an appointment for tomorrow"</button>
                                        <button onClick={() => { setTextInput("What are your clinic timings?"); }} className="text-xs text-indigo-300 border border-indigo-500/30 bg-indigo-500/10 px-4 py-2 rounded-lg hover:bg-indigo-500/20 transition-all text-left">"What are your timings?"</button>
                                    </div>
                                </div>
                            ) : (
                                <ul className="space-y-6">
                                    {transcript.map((entry, i) => (
                                        <li key={i} className={`flex ${entry.role === "user" ? "justify-end" : "justify-start"}`}>
                                            <div className={`max-w-[85%] px-5 py-3 rounded-2xl text-sm leading-relaxed backdrop-blur-md ${entry.role === "user" ? "bg-zinc-800 border border-zinc-700 text-white" : "bg-indigo-900/30 border border-indigo-500/30 text-indigo-100"}`}>
                                                {entry.role === "agent" && <span className="text-indigo-400 mr-2 font-black">&gt; VAANI:</span>}
                                                {entry.text}
                                            </div>
                                        </li>
                                    ))}
                                    <div ref={messagesEndRef} />
                                </ul>
                            )}
                        </div>

                        <div className="p-4 border-t border-white/10 bg-black/60 flex flex-col gap-3">
                            <div className="flex gap-2 overflow-x-auto pb-1">
                                {/* Unified Dark Glass Buttons */}
                                <button onClick={() => { setTextInput("Book an appointment for tomorrow at 3 PM"); }} className="px-3 py-1.5 bg-white/5 border border-white/10 text-zinc-300 text-xs rounded-md hover:bg-white/10 transition-all whitespace-nowrap">📅 Book Now</button>
                                <button onClick={() => { setTextInput("What are your timings?"); }} className="px-3 py-1.5 bg-white/5 border border-white/10 text-zinc-300 text-xs rounded-md hover:bg-white/10 transition-all whitespace-nowrap">🕒 Timings</button>
                                <button onClick={() => setShowDatabase(!showDatabase)} className="px-3 py-1.5 bg-white/5 border border-white/10 text-zinc-300 text-xs rounded-md hover:bg-white/10 transition-all whitespace-nowrap">🔍 View Schedule</button>
                                <button onClick={() => { setTextInput("I want to talk to a human"); }} className="px-3 py-1.5 bg-white/5 border border-white/10 text-zinc-300 text-xs rounded-md hover:bg-white/10 transition-all whitespace-nowrap">👨‍💼 Human Agent</button>

                                <button onClick={() => setSimulateFailure(!simulateFailure)} className={`px-3 py-1.5 text-xs border rounded-md transition-all whitespace-nowrap ${simulateFailure ? 'bg-red-600/20 text-red-500 border-red-500 shadow-[0_0_15px_rgba(239,68,68,0.5)]' : 'bg-transparent text-zinc-500 border-zinc-700 hover:text-red-400 hover:border-red-500/50'}`}>
                                    ⚠️ {simulateFailure ? "Chaos Active" : "Simulate Fail"}
                                </button>
                            </div>
                            <form onSubmit={handleTextSubmit} className="flex gap-3">
                                <input value={textInput} onChange={(e) => setTextInput(e.target.value)} placeholder="Type command..." className="flex-1 bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-indigo-500 transition-all" />
                                <button type="submit" className="px-6 py-3 bg-indigo-600 text-white font-bold uppercase tracking-widest text-xs rounded-xl hover:bg-indigo-700 transition-all shadow-[0_0_20px_rgba(99,102,241,0.4)]">Transmit</button>
                            </form>
                        </div>
                    </div>

                    <div className="h-32 bg-[#050505] border border-green-500/30 rounded-xl p-3 font-mono text-[10px] text-green-400 overflow-y-auto shadow-[inset_0_0_20px_rgba(0,255,0,0.05)]">
                        <div className="flex items-center justify-between border-b border-green-500/20 pb-1 mb-2">
                            <span className="text-green-500/70 font-bold uppercase tracking-widest">System Audit Log</span>
                            <span className="w-2 h-2 rounded-full bg-green-500 animate-pulse"></span>
                        </div>
                        {systemLogs.map((log, i) => (
                            <div key={i} className="mb-1"><span className="text-green-700 mr-2">&gt;</span>{log}</div>
                        ))}
                        <div ref={logsEndRef} />
                    </div>
                </div>

                {/* Right Column: Voice Core */}
                <div className="w-full md:w-[380px] flex flex-col gap-4">
                    <div className="border border-white/10 bg-black/50 backdrop-blur-xl rounded-2xl p-6 flex flex-col items-center justify-center relative shadow-2xl flex-1 min-h-[300px]">
                        <div className={`absolute top-4 text-xs font-bold tracking-[0.3em] uppercase transition-all duration-300 ${state === "listening" ? "text-red-500 animate-pulse" : state === "processing" ? "text-amber-500 animate-pulse" : state === "speaking" ? "text-green-500 animate-pulse" : "text-zinc-500"}`}>
                            {state === "listening" ? "Listening..." : state === "processing" ? "Processing..." : state === "speaking" ? "Speaking (Click to Stop)" : "System Idle"}
                        </div>

                        <div className="relative flex items-center justify-center mt-6">
                            <div className={`absolute w-48 h-48 rounded-full border-2 border-dashed transition-all duration-700 ${state !== "idle" ? "border-indigo-500/60 animate-[spin_4s_linear_infinite]" : "border-white/5"}`}></div>
                            <div className={`absolute w-36 h-36 rounded-full border transition-all duration-700 ${state !== "idle" ? "border-indigo-400/60 animate-[spin_2s_linear_infinite_reverse]" : "border-white/10"}`}></div>
                            {state !== "idle" && <div className={`absolute w-32 h-32 rounded-full blur-xl animate-pulse ${state === "listening" ? "bg-red-500/40" : state === "processing" ? "bg-amber-500/40" : "bg-green-500/40"}`}></div>}

                            <button onClick={handleMicClick} disabled={state === "processing"} className={`relative z-10 w-28 h-28 rounded-full flex items-center justify-center transition-all duration-300 border-4 ${state === "listening" ? "bg-red-900/50 border-red-500 shadow-[0_0_50px_#ef4444]" : state === "processing" ? "bg-amber-900/50 border-amber-500 shadow-[0_0_50px_#f59e0b]" : state === "speaking" ? "bg-green-900/50 border-green-500 shadow-[0_0_50px_#22c55e]" : "bg-[#0a0a0a] border-indigo-500 hover:border-indigo-400 hover:shadow-[0_0_40px_rgba(99,102,241,0.4)]"}`}>
                                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className={`w-12 h-12 transition-colors duration-300 ${state === "listening" ? "text-white" : state === "processing" ? "text-white" : state === "speaking" ? "text-green-400" : "text-indigo-400"}`}>
                                    {state === "speaking" ? (
                                        <path d="M6 6h12v12H6z" />
                                    ) : (
                                        <>
                                            <path d="M12 14a3 3 0 0 0 3-3V5a3 3 0 1 0-6 0v6a3 3 0 0 0 3 3Z" />
                                            <path d="M19 11a7 7 0 0 1-14 0H3a9 9 0 0 0 8 8.94V23h2v-3.06A9 9 0 0 0 21 11h-2Z" />
                                        </>
                                    )}
                                </svg>
                            </button>
                        </div>
                    </div>

                    {activeBooking && (
                        <div className="border border-green-500/50 bg-black/70 backdrop-blur-xl rounded-2xl p-4 relative overflow-hidden shadow-[0_0_40px_rgba(34,197,94,0.2)] animate-[float_4s_ease-in-out_infinite]">
                            <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-green-400 to-emerald-600"></div>
                            <div className="flex flex-col gap-2">
                                <h3 className="text-green-400 font-black tracking-widest uppercase text-xs flex items-center gap-2">
                                    <span className="animate-ping w-2 h-2 rounded-full bg-green-400"></span> Booking Confirmed
                                </h3>
                                <p className="text-[10px] text-zinc-500 tracking-widest">SECURE ID</p>
                                <p className="font-mono text-white text-xs truncate mb-2">{activeBooking.id}</p>
                                <button onClick={() => handleCancelBooking(activeBooking.id)} className="w-full py-2 bg-red-600/20 border border-red-500/50 text-red-500 font-black uppercase tracking-widest text-[10px] rounded-lg hover:bg-red-600 hover:text-white transition-all shadow-[0_0_20px_rgba(239,68,68,0.2)]">Cancel Appointment</button>
                            </div>
                        </div>
                    )}

                    {showDatabase && (
                        <div className="border border-blue-500/30 bg-black/60 backdrop-blur-xl rounded-2xl p-4 overflow-hidden flex flex-col shadow-2xl h-full max-h-[250px]">
                            <div className="flex items-center justify-between mb-3 border-b border-blue-500/20 pb-2">
                                <h3 className="text-blue-400 font-black tracking-widest uppercase text-xs">Live Database</h3>
                                <button onClick={fetchAppointments} className="text-[10px] text-zinc-400 hover:text-white uppercase font-bold">Refresh</button>
                            </div>
                            <div className="overflow-y-auto flex-1 space-y-2 pr-1">
                                {allBookings.length === 0 ? (
                                    <p className="text-xs text-zinc-500 text-center mt-4">No appointments found.</p>
                                ) : (
                                    allBookings.map((b) => (
                                        <div key={b.id} className="bg-white/5 border border-white/10 rounded-lg p-3 text-xs flex flex-col gap-1 relative group">
                                            <div className="flex justify-between items-center"><span className="font-bold text-white">{b.name}</span><span className="text-[10px] text-green-400 uppercase">{b.status || "confirmed"}</span></div>
                                            <div className="text-zinc-400 flex gap-3"><span>📅 {b.date}</span><span>⏰ {b.time}</span></div>
                                            <div className="text-zinc-600 font-mono text-[9px] truncate mt-1">ID: {b.id}</div>
                                            <button onClick={() => handleCancelBooking(b.id)} className="absolute right-2 bottom-2 opacity-0 group-hover:opacity-100 transition-opacity bg-red-600/20 text-red-400 border border-red-500/50 px-2 py-1 rounded text-[10px] hover:bg-red-600 hover:text-white">Cancel</button>
                                        </div>
                                    ))
                                )}
                            </div>
                        </div>
                    )}
                </div>
            </main>
            <style jsx>{`
                @keyframes float { 0% { transform: translateY(0px); } 50% { transform: translateY(-8px); } 100% { transform: translateY(0px); } }
                @keyframes glitch { 
                    0% { transform: translate(0) }
                    20% { transform: translate(-2px, 2px) }
                    40% { transform: translate(-2px, -2px) }
                    60% { transform: translate(2px, 2px) }
                    80% { transform: translate(2px, -2px) }
                    100% { transform: translate(0) }
                }
            `}</style>
        </div>
    );
}