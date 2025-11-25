import React, { useEffect, useRef, useState } from 'react';
import './App.css';

export default function App() {
    const audioCtxRef = useRef(null);
    const ensureAudio = () => {
        if (!audioCtxRef.current) audioCtxRef.current = new (window.AudioContext || window.webkitAudioContext)();
        return audioCtxRef.current;
    };

    const [bpm, setBpm] = useState(120);
    const [isRunning, setIsRunning] = useState(false);
    const [soundPreset, setSoundPreset] = useState('click');
    const [timeSig, setTimeSig] = useState('4/4');
    const [dark, setDark] = useState(false);
    const [editingBpm, setEditingBpm] = useState(false);
    const [flashBeat, setFlashBeat] = useState({ beatIndex: 0, ts: 0 });

    const tapTimesRef = useRef([]);
    const nextNoteTimeRef = useRef(0);
    const currentBeatRef = useRef(0);
    const schedulerTimerRef = useRef(null);
    const lookahead = 25.0;
    const scheduleAheadTime = 0.1;

    const beatsPerBar = (() => {
        const [n] = timeSig.split('/').map(Number);
        return n || 4;
    })();

    const persianMap = {
        '\u06F0': '0','\u06F1':'1','\u06F2':'2','\u06F3':'3','\u06F4':'4','\u06F5':'5','\u06F6':'6','\u06F7':'7','\u06F8':'8','\u06F9':'9',
        '\u0660':'0','\u0661':'1','\u0662':'2','\u0663':'3','\u0664':'4','\u0665':'5','\u0666':'6','\u0667':'7','\u0668':'8','\u0669':'9'
    };

    const clampBpm = (v) => Math.max(30, Math.min(240, Math.round(v)));
    const normalizeDigits = (s) => String(s).replace(/[\u06F0-\u06F9\u0660-\u0669]/g, (ch) => persianMap[ch] || ch);

    const velocityRef = useRef(0);
    const lastAngleRef = useRef(null);
    const momentumRef = useRef(null);

    function playClickAt(time, isAccent) {
        const ctx = ensureAudio();
        if (!ctx) return;

        if (soundPreset === 'click') {
            const bufferSize = Math.floor(0.02 * ctx.sampleRate);
            const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
            const data = buffer.getChannelData(0);
            for (let i = 0; i < bufferSize; i++) {
                data[i] = (Math.random() * 2 - 1) * Math.exp(-10 * (i / bufferSize));
            }
            const src = ctx.createBufferSource();
            src.buffer = buffer;
            const gain = ctx.createGain();
            gain.gain.value = isAccent ? 1.0 : 0.6;
            src.connect(gain).connect(ctx.destination);
            src.start(time);
            src.stop(time + 0.05);
        } else {
            const o = ctx.createOscillator();
            const g = ctx.createGain();
            o.type = soundPreset;
            o.frequency.value = isAccent ? 1100 : 800;
            g.gain.value = isAccent ? 0.12 : 0.08;
            o.connect(g).connect(ctx.destination);
            o.start(time);
            g.gain.setValueAtTime(g.gain.value, time);
            g.gain.exponentialRampToValueAtTime(0.0001, time + 0.06);
            o.stop(time + 0.07);
        }
    }

    function nextNote() {
        const secondsPerBeat = 60.0 / bpm;
        nextNoteTimeRef.current += secondsPerBeat;
        currentBeatRef.current = (currentBeatRef.current + 1) % beatsPerBar;
    }

    function scheduleNotes() {
        const ctx = ensureAudio();
        while (nextNoteTimeRef.current < ctx.currentTime + scheduleAheadTime) {
            const beatIndex = currentBeatRef.current;
            const isAccent = beatIndex === 0;
            const time = nextNoteTimeRef.current;
            playClickAt(time, isAccent);
            const when = Math.max(0, (time - ctx.currentTime) * 1000);
            setTimeout(() => setFlashBeat({ beatIndex, ts: Date.now() }), when);
            nextNote();
        }
    }

    function scheduler() {
        scheduleNotes();
        schedulerTimerRef.current = window.setTimeout(scheduler, lookahead);
    }

    useEffect(() => {
        if (isRunning) {
            const ctx = ensureAudio();
            nextNoteTimeRef.current = ctx.currentTime + 0.05;
            currentBeatRef.current = 0;
            scheduler();
        } else if (schedulerTimerRef.current) {
            clearTimeout(schedulerTimerRef.current);
            schedulerTimerRef.current = null;
        }
        return () => {
            if (schedulerTimerRef.current) clearTimeout(schedulerTimerRef.current);
        };
    }, [isRunning, bpm, beatsPerBar, soundPreset]);

    const decrease = () => setBpm((p) => clampBpm(p - 1));
    const increase = () => setBpm((p) => clampBpm(p + 1));

    const tapTempo = () => {
        const now = performance.now();
        const arr = tapTimesRef.current;
        arr.push(now);
        if (arr.length > 6) arr.shift();
        if (arr.length >= 2) {
            const intervals = [];
            for (let i = 1; i < arr.length; i++) intervals.push(arr[i] - arr[i - 1]);
            const avg = intervals.reduce((a, b) => a + b, 0) / intervals.length;
            setBpm(clampBpm(60000 / avg));
        }
    };

    const commitBpmInput = (value) => {
        const parsed = parseInt(normalizeDigits(value), 10);
        if (!Number.isNaN(parsed)) setBpm(clampBpm(parsed));
        setEditingBpm(false);
    };

    const bpmRatio = (bpm - 30) / (240 - 30);
    const arcAngle = bpmRatio * 360;
    const needleAngle = -90 + arcAngle;

    // Dial drag with momentum
    const startDialDrag = (e) => {
        e.preventDefault();
        if (momentumRef.current) cancelAnimationFrame(momentumRef.current);
        const rect = e.currentTarget.getBoundingClientRect();
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        lastAngleRef.current = Math.atan2(e.clientY - cy, e.clientX - cx) * (180 / Math.PI);

        const onMove = (ev) => {
            const angle = Math.atan2(ev.clientY - cy, ev.clientX - cx) * (180 / Math.PI);
            const delta = angle - lastAngleRef.current;
            lastAngleRef.current = angle;
            velocityRef.current = delta;
            setBpm((prev) => clampBpm(prev + delta * 0.66));
        };

        const onUp = () => {
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
            momentum();
        };

        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
    };

    const momentum = () => {
        if (Math.abs(velocityRef.current) < 0.1) return;
        setBpm((prev) => clampBpm(prev + velocityRef.current * 0.66));
        velocityRef.current *= 0.92; // friction
        momentumRef.current = requestAnimationFrame(momentum);
    };

    useEffect(() => {
        function onKey(e) {
            if (e.key === ' ' || e.code === 'Space') {
                e.preventDefault();
                setIsRunning((r) => !r);
            } else if (e.key === '+' || e.key === '=') increase();
            else if (e.key === '-' || e.key === '_') decrease();
        }
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, []);

    useEffect(() => {
        document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    }, [dark]);

    return (
        <div className="app">
            <div className="card">
                <div className="header">
                    <div className="controls">
                        <div className="small">BPM: <strong>{bpm}</strong></div>
                        <button className="toggle" onClick={() => setDark((d) => !d)}>{dark ? 'Light' : 'Dark'}</button>
                    </div>
                </div>

                <div className="main">
                    <div className="panel-left">
                        <div className="row">
                            <button className="small-btn" onClick={decrease}>−</button>
                            <button className="small-btn" onClick={increase}>+</button>
                            <button className="small-btn" onClick={() => { tapTimesRef.current = []; setBpm(120); }}>Reset</button>
                        </div>

                        <div className="row" style={{ marginTop: 12 }}>
                            <select className="select" value={soundPreset} onChange={(e) => setSoundPreset(e.target.value)}>
                                <option value="click">Click (noise)</option>
                                <option value="sine">Sine</option>
                                <option value="square">Square</option>
                            </select>

                            <select className="select" value={timeSig} onChange={(e) => setTimeSig(e.target.value)}>
                                {['1/4','2/4','3/4','4/4','5/4','7/4','5/8','6/8','7/8','9/8','12/8'].map(ts => (
                                    <option key={ts} value={ts}>{ts}</option>
                                ))}
                            </select>

                            <button className="small-btn" onClick={tapTempo}>Tap</button>
                        </div>

                        <div className="beat-dots">
                            {Array.from({ length: beatsPerBar }).map((_, i) => (
                                <div key={i} className={`dot ${(flashBeat.beatIndex === i && Date.now() - flashBeat.ts < 120) ? 'active' : ''}`} />
                            ))}
                        </div>
                    </div>

                    <div className="panel-right">
                        <div className="dial-wrap">
                            <div
                                className="dial-container"
                                onPointerDown={startDialDrag}
                                role="slider"
                                aria-valuemin={30}
                                aria-valuemax={240}
                                aria-valuenow={bpm}
                                tabIndex={0}
                            >
                                <svg className="dial-svg" viewBox="0 0 100 100">
                                    <circle cx="50" cy="50" r="44" className="dial-bg" />
                                    <g transform="translate(50,50)">
                                        <path d={describeArc(0,0,40,-90, -90 + arcAngle)} className="dial-arc" />
                                    </g>
                                    <line x1="50" y1="50" x2="50" y2="14" className="dial-needle" style={{ transform: `rotate(${needleAngle}deg)`, transformOrigin: '50px 50px' }} />
                                </svg>

                                <button className={`play-btn ${isRunning ? 'start' : 'stop'}`} onClick={() => { ensureAudio(); setIsRunning(r => !r); }}>
                                    {isRunning ? 'Stop' : 'Start'}
                                </button>

                                {!editingBpm ? (
                                    <div className="bpm-number" onClick={() => setEditingBpm(true)}>{bpm}</div>
                                ) : (
                                    <input className="bpm-edit" autoFocus defaultValue={bpm} onBlur={(e) => commitBpmInput(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') commitBpmInput(e.target.value); }} />
                                )}
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}

function polarToCartesian(cx, cy, r, angleDeg) {
    const angleRad = (angleDeg - 90) * Math.PI / 180.0;
    return { x: cx + r * Math.cos(angleRad), y: cy + r * Math.sin(angleRad) };
}

function describeArc(cx, cy, r, startAngle, endAngle) {
    const start = polarToCartesian(cx, cy, r, endAngle);
    const end = polarToCartesian(cx, cy, r, startAngle);
    const largeArcFlag = endAngle - startAngle <= 180 ? '0' : '1';
    return ['M', start.x, start.y, 'A', r, r, 0, largeArcFlag, 0, end.x, end.y].join(' ');
}
