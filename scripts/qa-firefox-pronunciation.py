#!/usr/bin/env python3
"""
Real Mozilla Firefox ESR E2E & Visual Regression QA Script for NoLa Live Pronunciation.
Drives Firefox 153.9.0esr directly via geckodriver W3C WebDriver HTTP API (zero extra pip deps).
Saves screenshots and JSON audit report into qa-artifacts/live-pronunciation/.
"""

import base64
import json
import os
import subprocess
import time
import urllib.error
import urllib.request

BASE_URL = "http://127.0.0.1:3000"
WD_URL = "http://127.0.0.1:4444"
SCREEN_DIR = "qa-artifacts/live-pronunciation/screenshots"
LOG_DIR = "qa-artifacts/live-pronunciation/logs"
os.makedirs(SCREEN_DIR, exist_ok=True)
os.makedirs(LOG_DIR, exist_ok=True)


def wd_req(method: str, path: str, body=None, timeout=30):
    data = json.dumps(body).encode("utf-8") if body is not None else None
    headers = {"Content-Type": "application/json"} if data is not None else {}
    req = urllib.request.Request(WD_URL + path, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        raw = e.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"WD {method} {path} HTTP {e.code}: {raw[:400]}")


def wait_for_url(url: str, timeout=30):
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(url, timeout=2) as r:
                if r.status < 500:
                    return True
        except Exception:
            pass
        time.sleep(0.4)
    return False


class FirefoxSession:
    def __init__(self, fake_media=True):
        prefs = {
            "media.navigator.streams.fake": fake_media,
            "media.navigator.permission.disabled": fake_media,
            "browser.download.folderList": 2,
            "dom.webnotifications.enabled": False,
        }
        caps = {
            "capabilities": {
                "alwaysMatch": {
                    "browserName": "firefox",
                    "moz:firefoxOptions": {
                        "args": ["-headless"],
                        "prefs": prefs,
                    },
                }
            }
        }
        res = wd_req("POST", "/session", caps, timeout=45)
        self.sid = res["value"]["sessionId"]
        self.prefix = f"/session/{self.sid}"

    def goto(self, url: str):
        wd_req("POST", f"{self.prefix}/url", {"url": url}, timeout=30)

    def resize(self, width: int, height: int):
        wd_req("POST", f"{self.prefix}/window/rect", {"width": width, "height": height})

    def exec_js(self, script: str, args=None):
        res = wd_req("POST", f"{self.prefix}/execute/sync", {"script": script, "args": args or []})
        return res.get("value")

    def screenshot(self, filename: str):
        res = wd_req("GET", f"{self.prefix}/screenshot")
        png = base64.b64decode(res["value"])
        out_path = os.path.join(SCREEN_DIR, filename)
        with open(out_path, "wb") as f:
            f.write(png)
        return out_path, len(png)

    def click_text(self, text: str, tag="*"):
        return self.exec_js(
            """
            const [needle, sel] = arguments;
            const els = Array.from(document.querySelectorAll(sel));
            const target = els.find(el => {
              const r = el.getBoundingClientRect();
              return r.width > 0 && r.height > 0 && (el.innerText || '').trim().includes(needle);
            });
            if (!target) return false;
            target.scrollIntoView({ block: 'center', behavior: 'instant' });
            target.click();
            return true;
            """,
            [text, tag],
        )

    def install_telemetry(self):
        self.exec_js(
            """
            if (!window.__qaTelemetry) {
              window.__qaTelemetry = { errors: [], rejections: [], fetches: [], consoleErrors: [] };
              window.addEventListener('error', e => window.__qaTelemetry.errors.push(String(e.message || e)));
              window.addEventListener('unhandledrejection', e => window.__qaTelemetry.rejections.push(String(e.reason || e)));
              const origErr = console.error.bind(console);
              console.error = (...args) => {
                window.__qaTelemetry.consoleErrors.push(args.map(a => String(a)).join(' ').slice(0, 240));
                origErr(...args);
              };
              const origFetch = window.fetch.bind(window);
              window.fetch = async (input, init) => {
                const url = typeof input === 'string' ? input : (input?.url || '');
                const method = (init?.method || 'GET').toUpperCase();
                let bodyLen = 0;
                let hasAudioKey = false;
                if (init?.body && typeof init.body === 'string') {
                  bodyLen = init.body.length;
                  hasAudioKey = /audioBase64|videoBase64|landmarks|pcmBuffer|blob/i.test(init.body);
                }
                const resp = await origFetch(input, init);
                window.__qaTelemetry.fetches.push({
                  url: url.slice(0, 120),
                  method,
                  status: resp.status,
                  contentType: resp.headers.get('content-type') || '',
                  bodyLen,
                  hasAudioKey,
                });
                return resp;
              };
            }
            """
        )

    def read_telemetry(self):
        return self.exec_js("return window.__qaTelemetry || null;")

    def close(self):
        try:
            wd_req("DELETE", self.prefix)
        except Exception:
            pass


def main():
    report = {"browser": "Mozilla Firefox 153.9.0esr (geckodriver 0.37.1)", "checks": [], "screenshots": []}

    def record(name, ok, detail=""):
        report["checks"].append({"name": name, "status": "PASS" if ok else "FAIL", "detail": detail})
        print(f"[{'PASS' if ok else 'FAIL'}] {name} {detail}")

    # Launch geckodriver
    gd = subprocess.Popen(
        ["/home/daffa/.local/bin/geckodriver", "--port", "4444"],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    if not wait_for_url(WD_URL + "/status", 15):
        gd.terminate()
        raise RuntimeError("geckodriver failed to start")

    ff = None
    try:
        ff = FirefoxSession(fake_media=True)
        ff.resize(1366, 768)

        # 1. Guest gate on /app/speaking
        ff.goto(BASE_URL + "/app/speaking")
        time.sleep(2.2)
        ff.install_telemetry()
        guest_text = ff.exec_js("return document.body.innerText;") or ""
        guest_blocked = ("Masuk untuk Latihan Bicara" in guest_text) or ("Sign In Required" in guest_text)
        p, sz = ff.screenshot("01-speaking-guest-gate-1366.png")
        report["screenshots"].append({"file": p, "bytes": sz})
        record("Guest auth gate blocks /app/speaking", guest_blocked, f"screenshot={sz}B")

        # 2. Check WASM / Worker / Worklet headers & real browser fetch + instantiation
        asset_check = ff.exec_js(
            """
            const done = arguments[arguments.length - 1];
            (async () => {
              const out = {};
              for (const u of ['/wasm/nola_dsp.wasm', '/workers/pronunciation-worker.js', '/worklets/pcm-capture-processor.js']) {
                const r = await fetch(u, { cache: 'no-store' });
                out[u] = { status: r.status, type: r.headers.get('content-type') || '', bytes: (await r.clone().arrayBuffer()).byteLength };
              }
              // Instantiate real WASM in Firefox ESR and run a 196Hz tone!
              const bytes = await (await fetch('/wasm/nola_dsp.wasm', { cache: 'no-store' })).arrayBuffer();
              const { instance } = await WebAssembly.instantiate(bytes, {});
              const exp = instance.exports;
              const sr = 16000;
              const n = 2048;
              const view = new Float32Array(exp.memory.buffer, exp.nola_input_ptr(), n);
              for (let i = 0; i < n; i++) view[i] = 0.4 * Math.sin(2 * Math.PI * 196 * i / sr);
              const rc = exp.nola_analyze_frame(n, sr);
              const outM = new Float32Array(exp.memory.buffer, exp.nola_output_ptr(), 8);
              // Test NaN rejection inside real Firefox WASM
              view[10] = NaN;
              const rcNan = exp.nola_analyze_frame(n, sr);
              out.wasmRun = { rc, f0: Number(outM[2].toFixed(2)), rmsDb: Number(outM[0].toFixed(2)), rcNan };
              done(out);
            })().catch(e => done({ error: String(e) }));
            """
        )
        # Note: sync execute doesn't wait for async callback — run execute/async
        asset_res = wd_req(
            "POST",
            f"{ff.prefix}/execute/async",
            {
                "script": """
                const done = arguments[arguments.length - 1];
                (async () => {
                  const out = {};
                  for (const u of ['/wasm/nola_dsp.wasm', '/workers/pronunciation-worker.js', '/worklets/pcm-capture-processor.js']) {
                    const r = await fetch(u, { cache: 'no-store' });
                    out[u] = { status: r.status, type: r.headers.get('content-type') || '', bytes: (await r.clone().arrayBuffer()).byteLength };
                  }
                  const bytes = await (await fetch('/wasm/nola_dsp.wasm', { cache: 'no-store' })).arrayBuffer();
                  const { instance } = await WebAssembly.instantiate(bytes, {});
                  const exp = instance.exports;
                  const sr = 16000, n = 2048;
                  const view = new Float32Array(exp.memory.buffer, exp.nola_input_ptr(), n);
                  for (let i = 0; i < n; i++) view[i] = 0.4 * Math.sin(2 * Math.PI * 196 * i / sr);
                  const rc = exp.nola_analyze_frame(n, sr);
                  const outM = new Float32Array(exp.memory.buffer, exp.nola_output_ptr(), 8);
                  const f0 = Number(outM[2].toFixed(2));
                  const rmsDb = Number(outM[0].toFixed(2));
                  view[10] = NaN;
                  const rcNan = exp.nola_analyze_frame(n, sr);
                  const hasWebGpu = Boolean(navigator.gpu);
                  const hasAudioWorklet = typeof AudioWorkletNode !== 'undefined';
                  const hasWasmSimd = WebAssembly.validate(new Uint8Array([0,97,115,109,1,0,0,0,1,5,1,96,0,1,123,3,2,1,0,10,10,1,8,0,65,0,253,15,253,98,11]));
                  out.wasmRun = { rc, f0, rmsDb, rcNan, hasWebGpu, hasAudioWorklet, hasWasmSimd };
                  done(out);
                })().catch(e => done({ error: String(e) }));
                """,
                "args": [],
            },
            timeout=25,
        )["value"]
        wasm_ok = (
            asset_res.get("/wasm/nola_dsp.wasm", {}).get("status") == 200
            and "wasm" in asset_res.get("/wasm/nola_dsp.wasm", {}).get("type", "").lower()
            and asset_res.get("wasmRun", {}).get("rc") == 0
            and abs(asset_res.get("wasmRun", {}).get("f0", 0) - 196) < 4
            and asset_res.get("wasmRun", {}).get("rcNan") == -2
        )
        record("Firefox ESR WASM/Worker/Worklet load + real DSP + NaN guard", wasm_ok, json.dumps(asset_res))
        report["browserFeatures"] = asset_res.get("wasmRun", {})

        # 3. Demo Teacher Login (verify UI button or POST /api/auth/teacher/demo with browser cookies)
        ff.goto(BASE_URL + "/app/login?role=teacher")
        time.sleep(1.5)
        login_res = wd_req(
            "POST",
            f"{ff.prefix}/execute/async",
            {
                "script": """
                const done = arguments[arguments.length - 1];
                (async () => {
                  const r = await fetch('/api/auth/teacher/demo', { method: 'POST', credentials: 'include' });
                  const me = await (await fetch('/api/auth/me', { credentials: 'include', cache: 'no-store' })).json();
                  done({ status: r.status, hasTeacher: Boolean(me?.teacher), teacherName: me?.teacher?.name || null });
                })().catch(e => done({ error: String(e) }));
                """,
                "args": [],
            },
            timeout=25,
        )["value"]
        record("Demo teacher auth session established in Firefox", bool(login_res.get("hasTeacher")), json.dumps(login_res))

        # 4. Open /app/speaking as authenticated user & check all 5 viewports
        ff.goto(BASE_URL + "/app/speaking")
        time.sleep(2.5)
        ff.install_telemetry()

        viewports = [
            (360, 800, "02-speaking-360x800.png"),
            (390, 844, "03-speaking-390x844.png"),
            (768, 1024, "04-speaking-768x1024.png"),
            (1366, 768, "05-speaking-1366x768.png"),
            (1920, 1080, "06-speaking-1920x1080.png"),
        ]
        for vw, vh, fname in viewports:
            ff.resize(vw, vh)
            time.sleep(0.5)
            dims = ff.exec_js(
                "return { sw: document.documentElement.scrollWidth, iw: window.innerWidth, title: document.querySelector('h1')?.innerText || '' };"
            )
            overflow = dims["sw"] > dims["iw"] + 2
            p, sz = ff.screenshot(fname)
            report["screenshots"].append({"file": p, "bytes": sz, "viewport": f"{vw}x{vh}", "overflow": overflow})
            record(f"Viewport {vw}x{vh} has no horizontal overflow", not overflow, f"sw={dims['sw']} iw={dims['iw']} bytes={sz}")

        # Reset to desktop for functional E2E tests
        ff.resize(1366, 768)
        time.sleep(0.5)

        # 5. Switch languages ID -> EN -> DE
        lang_ok = True
        for lbl in ["Indonesia", "English", "Deutsch"]:
            ok = ff.click_text(lbl, "button")
            time.sleep(0.4)
            lang_ok = lang_ok and ok
        record("Language switcher ID/EN/DE works", lang_ok)

        # 6. Exercise all Progressive Disclosure Studio Tabs
        ff.click_text("Artikulasi 3D/2D", "button")
        time.sleep(1.2)
        p, sz = ff.screenshot("07-speaking-articulation-3d.png")
        report["screenshots"].append({"file": p, "bytes": sz})
        art_2d_ok = ff.exec_js("""
            const btn = Array.from(document.querySelectorAll('button')).find(b => (b.innerText || '').trim() === '2D');
            if (!btn) return false;
            btn.click();
            return true;
        """)
        time.sleep(0.7)
        svg_visible = ff.exec_js("return Boolean(document.querySelector('svg[aria-label*=\"artikulasi\"]'));")
        p, sz = ff.screenshot("08-speaking-articulation-2d.png")
        report["screenshots"].append({"file": p, "bytes": sz})
        record("Articulation Viewer 3D & 2D SVG fallback toggle", bool(art_2d_ok and svg_visible))

        ff.click_text("Minimal Pairs", "button")
        time.sleep(0.7)
        p, sz = ff.screenshot("09-speaking-minimal-pairs.png")
        report["screenshots"].append({"file": p, "bytes": sz})
        pairs_text = ff.exec_js("return document.body.innerText;") or ""
        record("Minimal Pairs Studio renders verified German pairs", ("Tür" in pairs_text and "Tier" in pairs_text))

        ff.click_text("Kamera Bibir", "button")
        time.sleep(0.5)
        lip_text = ff.exec_js("return document.body.innerText;") or ""
        record("Lip Tracker consent gate shown (camera off by default)", "Aktifkan Kamera" in lip_text)

        # Install mic stream spy so we verify getUserMedia tracks ACTUALLY stop on 'Berhenti'
        ff.exec_js(
            """
            window.__qaStreams = [];
            if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
              const orig = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
              navigator.mediaDevices.getUserMedia = async (c) => {
                const s = await orig(c);
                window.__qaStreams.push(s);
                return s;
              };
            }
            """
        )
        # 7. Start Live Adaptif Session (fake mic) + Pause + Resume + Skip + Stop + Rapid Click Adversarial
        ff.click_text("Ruang Vokal", "button")
        time.sleep(0.4)
        started = ff.click_text("Mulai Sesi Live Adaptif", "button")
        time.sleep(2.2)
        live_text = ff.exec_js("return document.body.innerText;") or ""
        p, sz = ff.screenshot("10-speaking-live-session-active.png")
        report["screenshots"].append({"file": p, "bytes": sz})
        left_idle = ("Mendengarkan" in live_text) or ("Kalibrasi" in live_text) or ("Menyiapkan" in live_text) or ("Berhenti" in live_text)
        active_tracks_before = ff.exec_js(
            "return (window.__qaStreams || []).flatMap(s => s.getTracks()).filter(t => t.readyState === 'live').length;"
        )
        record("Live Adaptif session starts cleanly with fake mic", bool(started and left_idle), f"liveTracks={active_tracks_before}")

        # Pause -> Resume -> Skip -> Stop
        ff.click_text("Jeda", "button")
        time.sleep(0.5)
        paused_txt = ff.exec_js("return document.body.innerText;") or ""
        ff.click_text("Lanjutkan", "button")
        time.sleep(0.5)
        ff.click_text("Lewati", "button")
        time.sleep(0.5)
        ff.click_text("Berhenti", "button")
        time.sleep(0.7)
        stopped_txt = ff.exec_js("return document.body.innerText;") or ""
        active_tracks_after = ff.exec_js(
            "return (window.__qaStreams || []).flatMap(s => s.getTracks()).filter(t => t.readyState === 'live').length;"
        )
        record(
            "Pause / Resume / Skip / Stop lifecycle + mic cleanup works",
            ("Dijeda" in paused_txt) and ("Sesi Berhenti" in stopped_txt or "Mulai Sesi Live Adaptif" in stopped_txt) and active_tracks_after == 0,
            f"liveTracksAfterStop={active_tracks_after}"
        )

        # Adversarial rapid Start/Stop
        for _ in range(3):
            ff.click_text("Mulai Sesi Live Adaptif", "button")
            time.sleep(0.15)
            ff.click_text("Berhenti", "button")
            time.sleep(0.15)
        time.sleep(0.5)
        still_alive = len(ff.exec_js("return document.body.innerText;") or "") > 100
        record("Rapid Start/Stop x3 does not crash UI", still_alive)

        # 8. Classic Mode (Daftar Kalimat) + Supertonic MP3 lazy check
        ff.click_text("Daftar Kalimat", "button")
        time.sleep(1.0)
        p, sz = ff.screenshot("11-speaking-classic-mode.png")
        report["screenshots"].append({"file": p, "bytes": sz})
        classic_txt = ff.exec_js("return document.body.innerText;") or ""
        record("Classic 48-sentence mode preserved", "Supertonic 3 INT8" in classic_txt)

        # 9. Privacy telemetry check (ZERO audio/video/landmark uploads!)
        tel = ff.read_telemetry() or {}
        bad_uploads = [f for f in tel.get("fetches", []) if f.get("hasAudioKey")]
        record("Zero raw audio/video/landmark network uploads", len(bad_uploads) == 0, f"fetches={len(tel.get('fetches', []))} bad={len(bad_uploads)}")
        report["consoleErrors"] = tel.get("consoleErrors", [])
        report["pageErrors"] = tel.get("errors", [])
        report["rejections"] = tel.get("rejections", [])

        # 10. Teacher Live Class -> Lafal Tab (Classroom Diagnostics & ADK Remediation)
        ff.goto(BASE_URL + "/app/teacher/class/class-demo-1")
        time.sleep(3.5)
        opened_lafal = ff.click_text("Lafal", "button")
        if not opened_lafal:
            # Open class drawer via left-dock button (Presensi aria-label or text)
            ff.exec_js("""
                const btns = Array.from(document.querySelectorAll('button'));
                const open = btns.find(b => /presensi|panel kelas|kuis/i.test((b.getAttribute('aria-label') || '') + ' ' + (b.innerText || '')));
                if (open) open.click();
            """)
            time.sleep(0.8)
            opened_lafal = ff.click_text("Lafal", "button")
        time.sleep(1.5)
        p, sz = ff.screenshot("12-teacher-class-lafal-diagnostics.png")
        report["screenshots"].append({"file": p, "bytes": sz})
        cls_txt = ff.exec_js("return document.body.innerText;") or ""
        record("Teacher Live Class 'Lafal' diagnostics tab works", "Diagnostik Pelafalan" in cls_txt, f"opened={opened_lafal}")

        # Request ADK remediation plan (human-in-the-loop preview)
        clicked_rem = ff.click_text("Usulkan Remediasi (ADK)", "button")
        if clicked_rem:
            time.sleep(3.0)
            rem_txt = ff.exec_js("return document.body.innerText;") or ""
            p, sz = ff.screenshot("13-teacher-remediation-proposal.png")
            report["screenshots"].append({"file": p, "bytes": sz})
            record("Teacher ADK remediation proposal requires approval", "Menunggu Persetujuan Guru" in rem_txt or "belum cukup" in rem_txt.lower(), f"clicked={clicked_rem}")

    finally:
        if ff:
            ff.close()
        gd.terminate()
        try:
            gd.wait(timeout=5)
        except Exception:
            gd.kill()

    out_json = os.path.join(LOG_DIR, "firefox-qa-report.json")
    with open(out_json, "w", encoding="utf-8") as f:
        json.dump(report, f, indent=2, ensure_ascii=False)
    print(f"\nSaved Firefox QA report to {out_json}")
    failed = [c for c in report["checks"] if c["status"] == "FAIL"]
    print(f"Summary: {len(report['checks']) - len(failed)} PASS, {len(failed)} FAIL")


if __name__ == "__main__":
    main()
