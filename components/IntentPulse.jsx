import { useState, useRef, useEffect } from "react";

const TIERS = [
  { min: 0,  max: 25,  label: "Browsing",    color: "#71717A", adType: "No ads eligible", cpm: 0,     note: "No signal yet"              },
  { min: 26, max: 50,  label: "Considering", color: "#2563EB", adType: "Awareness ads",   cpm: 0.80,  note: "Category interest detected"  },
  { min: 51, max: 70,  label: "Researching", color: "#059669", adType: "Consideration",   cpm: 2.50,  note: "Actively comparing options"  },
  { min: 71, max: 85,  label: "Planning",    color: "#D97706", adType: "Intent-based",    cpm: 6.20,  note: "High purchase likelihood"    },
  { min: 86, max: 100, label: "Ready to buy",color: "#DC2626", adType: "Transactional",   cpm: 12.00, note: "Imminent decision"           },
];

const DEMO = [
  "thinking about going on holiday somewhere warm",
  "probably Spain or the Canaries, flying from London",
  "July, around a week, two adults",
  "budget around £2,500 all-in, 4-star hotels",
  "need to book by this weekend — comparing Mallorca vs Tenerife right now",
];

export default function IntentPulse() {
  const [messages,     setMessages]  = useState([]);
  const [input,        setInput]     = useState("");
  const [intent,       setIntent]    = useState(null);
  const [loading,      setLoading]   = useState(false);
  const [history,      setHistory]   = useState([]);
  const [scores,       setScores]    = useState([]);
  const [displayScore, setDisplay]   = useState(0);
  const [demoIdx,      setDemoIdx]   = useState(0);
  const [error,        setError]     = useState("");
  const [groundingData,    setGroundingData]    = useState([]);
  const [groundingLoading, setGroundingLoading] = useState(false);
  const [activeTab,        setActiveTab]         = useState("dashboard");
  const [displayCpm,       setDisplayCpm]        = useState(0);
  const animRef = useRef(null);
  const cpmAnimRef = useRef(null);
  const chatRef = useRef(null);
  const dashRef = useRef(null);
  const nextDemoRef = useRef(null);
  const resetRef = useRef(null);

  useEffect(() => {
    if (!intent) return;
    const from = displayScore, to = intent.score, dur = 700, t0 = Date.now();
    cancelAnimationFrame(animRef.current);
    const tick = () => {
      const p = Math.min((Date.now() - t0) / dur, 1);
      const e = 1 - (1 - p) ** 3;
      setDisplay(Math.round(from + (to - from) * e));
      if (p < 1) animRef.current = requestAnimationFrame(tick);
    };
    animRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(animRef.current);
  }, [intent?.score]);

  // Animate the CPM value counting up (same cubic ease-out as the score, 600ms).
  useEffect(() => {
    if (!intent) return;
    const target = TIERS.find(t => intent.score >= t.min && intent.score <= t.max) ?? TIERS[0];
    const from = displayCpm, to = target.cpm, dur = 600, t0 = Date.now();
    cancelAnimationFrame(cpmAnimRef.current);
    const tick = () => {
      const p = Math.min((Date.now() - t0) / dur, 1);
      const e = 1 - (1 - p) ** 3;
      setDisplayCpm(from + (to - from) * e);
      if (p < 1) cpmAnimRef.current = requestAnimationFrame(tick);
    };
    cpmAnimRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(cpmAnimRef.current);
  }, [intent?.score]);

  useEffect(() => {
    chatRef.current?.scrollTo({ top: chatRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, loading]);

  const getTier = (s) => s == null ? null : TIERS.find(t => s >= t.min && s <= t.max) ?? TIERS[0];

  const hostOf = (u) => {
    try { return new URL(u).hostname.replace(/^www\./, ""); }
    catch { return u; }
  };

  const fetchGrounding = async (category) => {
    if (!category) return;
    setGroundingLoading(true);
    try {
      const res = await fetch("/api/ground", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category }),
      });
      if (!res.ok) throw new Error(`Ground API ${res.status}`);
      const d = await res.json();
      setGroundingData(d.results ?? []);
    } catch (e) {
      console.error(e);
    }
    setGroundingLoading(false);
  };

  const scorePrompt = async (msg, hist) => {
    const ctx = hist.map((m, i) => `[${i + 1}] "${m}"`).join("\n");

    const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${process.env.NEXT_PUBLIC_GROQ_API_KEY}`
      },
      body: JSON.stringify({
        model: "llama-3.3-70b-versatile",
        max_tokens: 400,
        messages: [
          {
            role: "system",
            content: `You are a real-time purchase intent scoring engine for conversational advertising.
Return ONLY a raw JSON object — no markdown fences, no backticks, no prose before or after.

Schema:
{"score":0,"category":"","urgency":0,"budget_signal":0,"specificity":0,"reasoning":"","key_signals":[""]}

All numeric fields are integers 0–100.
key_signals: array of 2–3 short phrases (≤ 4 words each) that most influenced the score.

Scoring rubric:
0–25   Browsing: vague, exploratory, no clear need
26–50  Considering: category interest, early stage
51–70  Researching: comparing options, needs specifics
71–85  Planning: near-term, budget identified
86–100 Ready to buy: deciding between final options`
          },
          {
            role: "user",
            content: `${ctx ? `Prior turns:\n${ctx}\n\n` : ""}Latest message: "${msg}"\n\nReturn intent JSON.`
          }
        ]
      })
    });
    if (!res.ok) throw new Error(`Groq API ${res.status}`);
    const d = await res.json();
    const txt = (d.choices[0]?.message?.content ?? "{}").replace(/```(?:json)?/g, "").trim();
    return JSON.parse(txt);
  };

  const send = async (override) => {
    const msg = (override ?? input).trim();
    if (!msg || loading) return;
    setInput(""); setError("");
    setLoading(true);
    setMessages(prev => [...prev, { text: msg, score: null }]);
    try {
      const result = await scorePrompt(msg, history);
      setIntent(result);
      if (result.category) fetchGrounding(result.category);
      setHistory(prev => [...prev, msg]);
      setScores(prev => [...prev, result.score]);
      setMessages(prev => {
        const next = [...prev];
        next[next.length - 1] = { ...next[next.length - 1], score: result.score };
        return next;
      });
    } catch (e) {
      setError("Scoring failed — check API access or try again.");
      console.error(e);
    }
    setLoading(false);
  };

  const reset = () => {
    cancelAnimationFrame(animRef.current);
    cancelAnimationFrame(cpmAnimRef.current);
    setMessages([]); setIntent(null); setHistory([]);
    setScores([]); setDisplay(0); setDisplayCpm(0); setDemoIdx(0); setError("");
    setGroundingData([]); setGroundingLoading(false); setActiveTab("dashboard");
  };

  const nextDemo = () => {
    if (demoIdx < DEMO.length && !loading) {
      send(DEMO[demoIdx]);
      setDemoIdx(i => i + 1);
    }
  };

  const screenshot = async () => {
    if (!dashRef.current) return;
    try {
      const html2canvas = (await import("html2canvas")).default;
      const canvas = await html2canvas(dashRef.current, {
        backgroundColor: getComputedStyle(document.body).backgroundColor || "#ffffff",
        scale: 2,
      });
      const link = document.createElement("a");
      link.download = "intentpulse-demo.png";
      link.href = canvas.toDataURL("image/png");
      link.click();
    } catch (e) {
      console.error(e);
    }
  };

  // Keep refs pointed at the latest handlers so the keyboard listener (bound once) never goes stale.
  nextDemoRef.current = nextDemo;
  resetRef.current = reset;

  useEffect(() => {
    const onKey = (e) => {
      const tag = (e.target?.tagName || "").toLowerCase();
      if (tag === "input" || tag === "textarea") return;
      if (e.code === "Space" || e.key === " ") {
        e.preventDefault();
        nextDemoRef.current?.();
      } else if (e.key === "r" || e.key === "R") {
        e.preventDefault();
        resetRef.current?.();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const tier      = getTier(intent ? displayScore : null);
  const prevScore = scores.length > 1 ? scores[scores.length - 2] : null;
  const delta     = intent && prevScore != null ? intent.score - prevScore : null;
  const accentCol = tier?.color ?? "#6B7280";

  return (
    <>
      <link
        href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500&family=IBM+Plex+Sans:wght@400;500&display=swap"
        rel="stylesheet"
      />
      <style>{`
        *{box-sizing:border-box;margin:0;padding:0}
        .ip-root{font-family:'IBM Plex Sans',sans-serif;padding:0.75rem 0;color:var(--color-text-primary)}
        .mono{font-family:'IBM Plex Mono',monospace}
        .ip-header{display:flex;align-items:center;justify-content:space-between;margin-bottom:14px}
        .ip-logo{display:flex;align-items:center;gap:10px}
        .ip-dot{width:10px;height:10px;border-radius:50%;background:#10B981;box-shadow:0 0 0 3px #10B98122;flex-shrink:0}
        .ip-title{font-size:15px;font-weight:500}
        .ip-sub{font-size:11px;color:var(--color-text-secondary);margin-top:1px}
        .ip-actions{display:flex;gap:8px;align-items:center}
        .ip-grid{display:grid;grid-template-columns:1fr 1fr;gap:14px;height:510px}
        /* Chat */
        .chat-panel{display:flex;flex-direction:column;border:0.5px solid var(--color-border-tertiary);border-radius:var(--border-radius-lg);overflow:hidden}
        .chat-topbar{padding:10px 14px;border-bottom:0.5px solid var(--color-border-tertiary);display:flex;align-items:center;justify-content:space-between;flex-shrink:0}
        .chat-label{font-size:11px;color:var(--color-text-secondary);display:flex;align-items:center;gap:6px}
        .chat-messages{flex:1;overflow-y:auto;padding:12px;display:flex;flex-direction:column;gap:10px}
        .chat-empty{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;opacity:0.5}
        .chat-empty i{font-size:28px}
        .chat-empty p{font-size:12px;color:var(--color-text-secondary);text-align:center;max-width:180px;line-height:1.5}
        .chat-msg{align-self:flex-end;max-width:88%}
        .chat-bubble{background:var(--color-background-info);color:var(--color-text-info);padding:8px 12px;border-radius:12px 12px 2px 12px;font-size:13px;line-height:1.5}
        .chat-score-badge{text-align:right;margin-top:3px;font-size:10px;font-family:'IBM Plex Mono',monospace}
        .chat-typing{display:flex;align-items:center;gap:6px;padding:4px 0}
        .dot-pulse{display:flex;gap:3px}
        .dot-pulse span{width:5px;height:5px;border-radius:50%;background:var(--color-text-secondary);opacity:0.5;animation:pulse-dot 1.2s infinite}
        .dot-pulse span:nth-child(2){animation-delay:.2s}
        .dot-pulse span:nth-child(3){animation-delay:.4s}
        @keyframes pulse-dot{0%,100%{opacity:.3;transform:scale(.8)}50%{opacity:1;transform:scale(1)}}
        .chat-inputbar{padding:10px 12px;border-top:0.5px solid var(--color-border-tertiary);display:flex;gap:8px;flex-shrink:0}
        .chat-inputbar input{flex:1;font-size:13px;font-family:'IBM Plex Sans',sans-serif}
        .chat-inputbar button{padding:0 14px;font-size:13px}
        /* Dashboard */
        .dash{display:flex;flex-direction:column;gap:12px;overflow-y:auto}
        .score-card{background:var(--color-background-primary);border-radius:var(--border-radius-lg);border:2px solid var(--color-border-tertiary);padding:16px;transition:border-color .4s}
        .score-top{display:flex;align-items:flex-start;justify-content:space-between;margin-bottom:12px}
        .score-label{font-size:10px;color:var(--color-text-secondary);text-transform:uppercase;letter-spacing:.06em;margin-bottom:4px}
        .score-num{font-family:'IBM Plex Mono',monospace;font-size:52px;font-weight:500;line-height:1;transition:color .4s}
        .score-delta{font-size:13px;font-weight:500;font-family:'IBM Plex Mono',monospace;margin-left:6px;vertical-align:middle}
        .score-right{text-align:right}
        .score-tier{font-size:13px;font-weight:500;margin-bottom:3px;transition:color .4s}
        .cpm-row{display:flex;align-items:baseline;gap:4px;justify-content:flex-end}
        .cpm-val{font-family:'IBM Plex Mono',monospace;font-size:22px;font-weight:500;transition:color .4s}
        .cpm-label{font-size:10px;color:var(--color-text-secondary)}
        .score-bar-track{height:5px;background:var(--color-background-secondary);border-radius:99px;overflow:hidden;margin-bottom:8px}
        .score-bar-fill{height:100%;border-radius:99px;transition:width .6s ease,background .4s}
        .score-reasoning{font-size:12px;color:var(--color-text-secondary);line-height:1.55;margin-top:0}
        /* Eligibility */
        .elig-card{background:var(--color-background-primary);border:0.5px solid var(--color-border-tertiary);border-radius:var(--border-radius-lg);padding:12px 14px}
        .card-title{font-size:10px;font-weight:500;color:var(--color-text-secondary);text-transform:uppercase;letter-spacing:.06em;margin-bottom:10px}
        .elig-row{display:flex;align-items:center;gap:9px;padding:6px 0;border-bottom:0.5px solid var(--color-border-tertiary);transition:opacity .3s}
        .elig-row:last-child{border-bottom:none}
        .elig-dot{width:7px;height:7px;border-radius:50%;flex-shrink:0;transition:background .3s}
        .elig-info{flex:1;min-width:0}
        .elig-name{font-size:12px;transition:font-weight .2s}
        .elig-range{font-size:10px;color:var(--color-text-secondary);font-family:'IBM Plex Mono',monospace}
        .elig-cpm{font-family:'IBM Plex Mono',monospace;font-size:12px;font-weight:500;transition:color .3s}
        .elig-badge{font-size:9px;font-weight:500;padding:2px 7px;border-radius:99px}
        /* Dimensions */
        .dim-card{background:var(--color-background-primary);border:0.5px solid var(--color-border-tertiary);border-radius:var(--border-radius-lg);padding:12px 14px}
        .dim-row{margin-bottom:10px}
        .dim-row:last-child{margin-bottom:0}
        .dim-header{display:flex;justify-content:space-between;align-items:center;margin-bottom:4px}
        .dim-key{font-size:11px;color:var(--color-text-secondary);display:flex;align-items:center;gap:5px}
        .dim-key i{font-size:13px}
        .dim-val{font-size:11px;font-weight:500;font-family:'IBM Plex Mono',monospace}
        .dim-track{height:3px;background:var(--color-background-secondary);border-radius:99px;overflow:hidden}
        .dim-fill{height:100%;border-radius:99px;transition:width .5s ease,background .4s}
        .signals{display:flex;flex-wrap:wrap;gap:5px;margin-top:10px;padding-top:10px;border-top:0.5px solid var(--color-border-tertiary)}
        .signal{font-size:10px;color:var(--color-text-secondary);background:var(--color-background-secondary);border:0.5px solid var(--color-border-tertiary);padding:3px 8px;border-radius:99px;font-family:'IBM Plex Mono',monospace}
        /* Score history sparkline */
        .spark-card{background:var(--color-background-primary);border:0.5px solid var(--color-border-tertiary);border-radius:var(--border-radius-lg);padding:12px 14px}
        .spark-inner{display:flex;align-items:flex-end;gap:4px;height:32px;margin-top:8px}
        .spark-bar{flex:1;border-radius:3px 3px 0 0;min-height:4px;transition:height .4s,background .4s}
        /* Tabs */
        .dash-tabhead{display:flex;justify-content:flex-end;margin-bottom:2px}
        .dash-tabs{display:inline-flex;gap:2px;background:var(--color-background-secondary);border:0.5px solid var(--color-border-tertiary);border-radius:99px;padding:2px}
        .dash-tab{font-size:11px;padding:4px 12px;border-radius:99px;border:none;background:transparent;color:var(--color-text-secondary);cursor:pointer;display:flex;align-items:center;gap:5px}
        .dash-tab.active{background:var(--color-background-primary);color:var(--color-text-primary);box-shadow:0 1px 2px rgba(0,0,0,0.06)}
        .dash-tab-count{font-family:'IBM Plex Mono',monospace;font-size:9px;background:#10B98122;color:#059669;padding:0 5px;border-radius:99px}
        /* Market intel */
        .intel-card{display:block;text-decoration:none;background:var(--color-background-primary);border:0.5px solid var(--color-border-tertiary);border-radius:var(--border-radius-lg);padding:12px 14px;margin-bottom:10px;transition:border-color .2s}
        .intel-card:last-child{margin-bottom:0}
        .intel-card:hover{border-color:var(--color-border-secondary)}
        .intel-title{font-size:13px;font-weight:500;color:var(--color-text-primary);line-height:1.4;margin-bottom:5px}
        .intel-snippet{font-size:12px;color:var(--color-text-secondary);line-height:1.55;margin-bottom:8px;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
        .intel-source{font-size:10px;color:var(--color-text-info);font-family:'IBM Plex Mono',monospace;display:flex;align-items:center;gap:4px}
        .intel-empty{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;padding:40px 12px;opacity:0.5}
        .intel-empty i{font-size:24px}
        .intel-empty p{font-size:12px;color:var(--color-text-secondary);text-align:center;max-width:200px;line-height:1.5}
        .intel-loading{display:flex;align-items:center;gap:8px;padding:24px 0;justify-content:center;color:var(--color-text-secondary);font-size:12px}
        /* Demo controls */
        .demo-btn{font-size:12px;font-weight:500;padding:5px 12px;border-radius:8px;border:none;background:#2563EB;color:#fff;cursor:pointer}
        .demo-btn:disabled{opacity:0.55;cursor:default}
        .demo-btn-reset{background:#DC2626}
        .icon-btn{font-size:14px;padding:4px 9px;line-height:1;border-radius:8px;cursor:pointer}
        .step-badge{font-size:11px;color:var(--color-text-secondary);padding:3px 8px;background:var(--color-background-secondary);border-radius:99px}
        .kbd{font-family:'IBM Plex Mono',monospace;font-size:9px;background:var(--color-background-secondary);border:0.5px solid var(--color-border-tertiary);border-radius:4px;padding:1px 4px}
        /* Live auction pulse */
        .auction{display:inline-flex;align-items:center;gap:5px;font-size:10px;font-weight:500;color:#DC2626;font-family:'IBM Plex Mono',monospace;margin-right:4px}
        .auction-dot{width:8px;height:8px;border-radius:50%;background:#DC2626;animation:auction-ping 1.1s ease-out infinite}
        @keyframes auction-ping{0%{box-shadow:0 0 0 0 rgba(220,38,38,0.5)}70%{box-shadow:0 0 0 7px rgba(220,38,38,0)}100%{box-shadow:0 0 0 0 rgba(220,38,38,0)}}
        /* Misc */
        .err{font-size:12px;color:var(--color-text-danger);padding:6px 12px;background:var(--color-background-danger);border-radius:var(--border-radius-md);margin-bottom:8px}
      `}</style>

      <div className="ip-root">
        {/* Header */}
        <div className="ip-header">
          <div className="ip-logo">
            <div className="ip-dot" />
            <div>
              <div className="ip-title">IntentPulse</div>
              <div className="ip-sub">Real-time conversational intent · sell-side</div>
            </div>
          </div>
          <div className="ip-actions">
            {demoIdx > 0 && (
              <span className="step-badge mono">Step {Math.min(demoIdx, DEMO.length)}/{DEMO.length}</span>
            )}
            <button className="icon-btn" title="Save dashboard screenshot" onClick={screenshot}>📸</button>
            {demoIdx < DEMO.length ? (
              <button className="demo-btn" onClick={nextDemo} disabled={loading}>
                Demo {demoIdx + 1}/{DEMO.length} →
              </button>
            ) : (
              <button className="demo-btn demo-btn-reset" onClick={reset}>Reset ↺</button>
            )}
            {messages.length > 0 && demoIdx < DEMO.length && (
              <button onClick={reset} style={{ fontSize: 12, padding: "4px 10px" }}>Reset</button>
            )}
          </div>
        </div>

        {error && <div className="err">{error}</div>}

        <div className="ip-grid">
          {/* ── LEFT: Chat panel ── */}
          <div className="chat-panel">
            <div className="chat-topbar">
              <div className="chat-label">
                <div style={{ width: 6, height: 6, borderRadius: "50%", background: "#10B981" }} />
                Publisher chat widget
              </div>
              <span style={{ fontSize: 10, color: "var(--color-text-secondary)" }}>
                <kbd className="kbd">Space</kbd> next · <kbd className="kbd">R</kbd> reset
              </span>
            </div>

            <div className="chat-messages" ref={chatRef}>
              {messages.length === 0 && !loading && (
                <div className="chat-empty">
                  <i className="ti ti-message-circle" aria-hidden="true" />
                  <p>Use Demo mode to step through a conversation, or type your own message</p>
                </div>
              )}

              {messages.map((m, i) => {
                const msgTier = getTier(m.score);
                return (
                  <div key={i} className="chat-msg">
                    <div className="chat-bubble">{m.text}</div>
                    {m.score != null && (
                      <div className="chat-score-badge" style={{ color: msgTier?.color ?? "var(--color-text-secondary)" }}>
                        {m.score} · {msgTier?.label}
                      </div>
                    )}
                  </div>
                );
              })}

              {loading && (
                <div className="chat-typing">
                  <div className="dot-pulse">
                    <span /><span /><span />
                  </div>
                  <span style={{ fontSize: 11, color: "var(--color-text-secondary)" }}>scoring intent…</span>
                </div>
              )}
            </div>

            <div className="chat-inputbar">
              <input
                type="text"
                value={input}
                placeholder="Type a message…"
                disabled={loading}
                onChange={e => setInput(e.target.value)}
                onKeyDown={e => e.key === "Enter" && send()}
              />
              <button onClick={() => send()} disabled={loading || !input.trim()}>Send</button>
            </div>
          </div>

          {/* ── RIGHT: Intent dashboard ── */}
          <div className="dash" ref={dashRef}>
            <div className="dash-tabhead">
              <div className="dash-tabs">
                <button
                  className={activeTab === "dashboard" ? "dash-tab active" : "dash-tab"}
                  onClick={() => setActiveTab("dashboard")}
                >
                  <i className="ti ti-gauge" aria-hidden="true" />
                  Dashboard
                </button>
                <button
                  className={activeTab === "market" ? "dash-tab active" : "dash-tab"}
                  onClick={() => setActiveTab("market")}
                >
                  <i className="ti ti-world-search" aria-hidden="true" />
                  Market Intel
                  {groundingData.length > 0 && (
                    <span className="dash-tab-count">{groundingData.length}</span>
                  )}
                </button>
              </div>
            </div>

            {activeTab === "dashboard" && <>
            {/* Score card */}
            <div className="score-card" style={{ borderColor: intent ? accentCol : "var(--color-border-tertiary)" }}>
              <div className="score-top">
                <div>
                  <div className="score-label">Intent score</div>
                  <div>
                    <span className="score-num" style={{ color: intent ? accentCol : "var(--color-text-secondary)" }}>
                      {intent ? displayScore : "—"}
                    </span>
                    {delta != null && (
                      <span className="score-delta" style={{ color: delta > 0 ? "#059669" : delta < 0 ? "#DC2626" : "var(--color-text-secondary)" }}>
                        {delta > 0 ? `+${delta}` : delta}
                      </span>
                    )}
                  </div>
                </div>
                <div className="score-right">
                  {tier && <>
                    <div className="score-tier" style={{ color: accentCol }}>{tier.label}</div>
                    <div className="cpm-row">
                      {displayScore > 85 && (
                        <span className="auction" title="Bid auction is live">
                          <span className="auction-dot" />Auction active
                        </span>
                      )}
                      <span className="cpm-val" style={{ color: accentCol }}>
                        £{displayCpm.toFixed(2)}
                      </span>
                      <span className="cpm-label">CPM</span>
                    </div>
                  </>}
                  {!tier && <div style={{ fontSize: 11, color: "var(--color-text-secondary)", marginTop: 4 }}>Waiting…</div>}
                </div>
              </div>

              <div className="score-bar-track">
                <div
                  className="score-bar-fill"
                  style={{ width: `${intent ? displayScore : 0}%`, background: accentCol }}
                />
              </div>

              {intent?.reasoning && (
                <p className="score-reasoning">{intent.reasoning}</p>
              )}
            </div>

            {/* Ad eligibility */}
            <div className="elig-card">
              <div className="card-title">Ad eligibility</div>
              {TIERS.map((t, i) => {
                const sc = intent ? displayScore : -1;
                const unlocked = sc >= t.min;
                const isCurrent = tier?.label === t.label && !!intent;
                return (
                  <div key={i} className="elig-row" style={{ opacity: unlocked ? 1 : 0.3 }}>
                    <div className="elig-dot" style={{ background: unlocked ? t.color : "var(--color-border-secondary)" }} />
                    <div className="elig-info">
                      <div className="elig-name" style={{ fontWeight: isCurrent ? 500 : 400 }}>{t.adType}</div>
                      <div className="elig-range">{t.min}–{t.max}</div>
                    </div>
                    <span className="elig-cpm" style={{ color: unlocked ? t.color : "var(--color-text-secondary)" }}>
                      £{t.cpm.toFixed(2)}
                    </span>
                    {isCurrent && (
                      <span className="elig-badge" style={{ background: t.color + "22", color: t.color }}>live</span>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Signal dimensions */}
            {intent && (
              <div className="dim-card">
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
                  <div className="card-title" style={{ margin: 0 }}>Signal dimensions</div>
                  {intent.category && (
                    <span style={{ fontSize: 10, background: accentCol + "18", color: accentCol, padding: "2px 8px", borderRadius: 99, fontWeight: 500 }}>
                      {intent.category}
                    </span>
                  )}
                </div>

                {[
                  { label: "Urgency",       icon: "ti-clock",          val: intent.urgency       },
                  { label: "Budget signal", icon: "ti-currency-pound", val: intent.budget_signal  },
                  { label: "Specificity",   icon: "ti-crosshair",      val: intent.specificity    },
                ].map((d, i) => (
                  <div key={i} className="dim-row">
                    <div className="dim-header">
                      <span className="dim-key">
                        <i className={`ti ${d.icon}`} aria-hidden="true" />
                        {d.label}
                      </span>
                      <span className="dim-val">{d.val}</span>
                    </div>
                    <div className="dim-track">
                      <div className="dim-fill" style={{ width: `${d.val}%`, background: accentCol }} />
                    </div>
                  </div>
                ))}

                {intent.key_signals?.length > 0 && (
                  <div className="signals">
                    {intent.key_signals.map((s, i) => <span key={i} className="signal">{s}</span>)}
                  </div>
                )}
              </div>
            )}

            {/* Score history sparkline */}
            {scores.length > 1 && (
              <div className="spark-card">
                <div className="card-title">Intent trajectory</div>
                <div className="spark-inner">
                  {scores.map((s, i) => {
                    const t = getTier(s);
                    return (
                      <div
                        key={i}
                        className="spark-bar"
                        style={{ height: `${Math.max((s / 100) * 32, 4)}px`, background: t?.color ?? "#ccc" }}
                        title={`Turn ${i + 1}: ${s}`}
                      />
                    );
                  })}
                </div>
              </div>
            )}
            </>}

            {activeTab === "market" && (
              <div className="elig-card">
                <div className="card-title">
                  Market intel{intent?.category ? ` · ${intent.category}` : ""}
                </div>

                {groundingLoading && (
                  <div className="intel-loading">
                    <div className="dot-pulse"><span /><span /><span /></div>
                    grounding category…
                  </div>
                )}

                {!groundingLoading && groundingData.length === 0 && (
                  <div className="intel-empty">
                    <i className="ti ti-world-search" aria-hidden="true" />
                    <p>Score a message with a detected category to pull live market benchmarks</p>
                  </div>
                )}

                {!groundingLoading && groundingData.map((r, i) => (
                  <a
                    key={i}
                    href={r.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="intel-card"
                  >
                    <div className="intel-title">{r.title}</div>
                    <div className="intel-snippet">{r.snippet}</div>
                    <div className="intel-source">
                      <i className="ti ti-external-link" aria-hidden="true" />
                      {hostOf(r.url)}
                    </div>
                  </a>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
