"""2.23.0「一次只給一件事」：第一次開啟三頁、主畫面一顆「開始翻譯」、模式選單、用到才出現的提示、快速鍵只留五組預設、
拿掉攝影機／語音指令／手把／剪貼簿圖片／迷你模式、送進遊戲聊天只貼上、歷史每一場可以匯出、練習併成一區。"""

import json
import re
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent / "livelingo"
LANGS = ["zh-TW", "zh-CN", "en", "ko", "ja", "vi", "th", "id", "es", "pt", "ru", "de", "fr"]


def _func(js, name):
    start = js.index(f"function {name}(")
    return js[start:js.index("\n  }\n", start)]


def test_removed_features_are_gone():
    from livelingo import imagetext
    from livelingo.config import DEFAULTS, EDITABLE

    for file in ("gamepad.py", "voicecmd.py"):
        assert not (ROOT / file).exists(), file
    for key in ("mini", "gamepad_on", "gamepad_keys", "chat_send_enter", "camera_index", "voice_commands"):
        assert key not in DEFAULTS and key not in EDITABLE, key
    assert "clipimg" not in DEFAULTS["hotkeys"] and not hasattr(imagetext, "clipboard_image")
    server = (ROOT / "server.py").read_text(encoding="utf-8")
    for route in ("/api/clipimage", "/api/camera", "/api/voicepause"):
        assert f'"{route}"' not in server, route
    app = (ROOT / "ui" / "app.js").read_text(encoding="utf-8")
    html = (ROOT / "ui" / "index.html").read_text(encoding="utf-8")
    for gone in ('"mini-toggle"', '"clip-image"', '"camera"', '"voice-resume"', "gamepad: (d)", 'id="btn-mini"', 'id="btn-record"', 'id="scen-row"'):
        assert gone not in app and gone not in html, gone


def test_hotkeys_five_defaults_and_upgrade_from_2_22(tmp_path):
    from livelingo.config import DEFAULTS, HOTKEYS_V, V2_HOTKEYS, Config, migrate_hotkeys

    keys = DEFAULTS["hotkeys"]
    assert HOTKEYS_V == 3 and {k for k, v in keys.items() if v} == {"overlay", "mic", "copy", "quick", "snap"}
    old = {**keys, **V2_HOTKEYS, "clipimg": "Ctrl+Shift+V"}      # 2.22.0 的預設（還有已經拿掉的剪貼簿圖片）
    assert migrate_hotkeys(old, 2) == keys
    mine = {**old, "reply": "Ctrl+Alt+R", "mark": ""}      # 自己改過的不動（2.12.0 以前的預設，但 2.22.0 時是自己設的）
    got = migrate_hotkeys(mine, 2)
    assert got["reply"] == "Ctrl+Alt+R" and got["pick"] == "" and "clipimg" not in got
    folder = tmp_path / "v2"
    folder.mkdir()
    (folder / "config.json").write_text(json.dumps({"hotkeys_v": 2, "hotkeys": old}), encoding="utf-8")
    cfg = Config(folder)
    assert cfg["hotkeys"] == keys and cfg["hotkeys_v"] == 3


def test_run_button_mode_menu_and_hints(tmp_path):
    from livelingo.service import Service

    service = Service(tmp_path)
    calls = []
    service.set_source = lambda key, on: (calls.append((key, on)), service.sources[key].update(on=on))
    try:
        assert service.cfg["start_sources"] == {"screen": True, "listen": True, "mic": False}
        assert service.run(True) == {"ok": False, "error": "not_ready"} and calls == []
        service.phase = "ready"
        done = service.run(True)
        assert done["ok"] and done["need_region"] is True and sorted(calls) == [("listen", True), ("screen", True)]
        assert service.running() and service.run(False)["on"] is False and not service.running()
        service.update_config({"start_sources": {"screen": False, "listen": False, "mic": 1}})
        assert service.cfg["start_sources"] == {"screen": False, "listen": False, "mic": True}
        service.update_config({"start_sources": {"screen": False, "listen": False, "mic": False}})
        assert service.run(True)["error"] == "nothing"

        # 模式：內建的、自己存的都在同一個選單；選了就記名字（主畫面顯示）
        calls.clear()
        assert service.mode_action("apply", "video")["ok"] and service.cfg["mode_name"] == "video" and calls == []
        assert service.cfg["start_sources"]["listen"] is True and service.cfg["overlay_form"] == "bar"
        assert service.mode_action("save", " 我的 ")["ok"] and service.cfg["mode_name"] == "我的"
        service.mode_action("apply", "game")
        assert service.mode_action("apply", "我的")["ok"] and service.cfg["mode_name"] == "我的" and service.cfg["overlay_form"] == "bar"
        assert service.mode_action("remove", "我的")["ok"] and service.cfg["mode_name"] == ""
        assert service.mode_action("apply", "沒有")["ok"] is False

        # 提示：按過就記住，不重複記
        assert service.hint_seen("overlay")["ok"] and service.hint_seen("overlay")["ok"] and service.cfg["hints_seen"] == ["overlay"]
        assert service.hint_seen("")["ok"] is False
        from livelingo import profiles
        from livelingo.service import SETTINGS_SKIP
        assert {"hints_seen", "mode_name"} <= set(SETTINGS_SKIP) and {"hints_seen", "mode_name"} <= set(profiles.SKIP)
    finally:
        service.shutdown()


def test_export_one_session_from_history(tmp_path):
    from livelingo import timeline
    from livelingo.service import RECAP_GAP, Service

    service = Service(tmp_path)
    service.cfg.set(transcript_dir=str(tmp_path / "out"))
    try:
        now = time.time()
        for i, (who, text, out) in enumerate([("them", "안녕", "你好"), ("me", "你好", "안녕"), ("them", "gg", "打得好")]):
            service._post({"id": i + 1, "who": who, "via": "heard" if who == "them" else "typed", "original": text, "translated": out,
                           "pending": False, "error": "", "lang": "ko", "at": now - 600 + i * 5})
        items = timeline.build(service.history._matching(), RECAP_GAP)
        assert items
        seg = items[0]["id"]
        for kind in ("txt", "srt", "md", "docx"):
            done = service.segment_export(seg, kind)
            assert done["ok"] and done["count"] == 3 and (tmp_path / "out" / done["name"]).is_file(), kind
        text = (tmp_path / "out" / service.segment_export(seg, "txt")["name"]).read_text(encoding="utf-8-sig")
        assert "你好" in text and "打得好" in text
        assert service.segment_export(seg, "exe")["error"] == "kind" and service.segment_export("nope", "txt")["error"] == "empty"
    finally:
        service.shutdown()


def test_chat_send_only_pastes(tmp_path, monkeypatch):
    from livelingo import oswin
    from livelingo.service import Service

    sent = []
    monkeypatch.setattr(oswin, "foreground_is_self", lambda: False)
    monkeypatch.setattr(oswin, "send_chat", lambda text, key="enter", submit=True: sent.append((text, submit)) or True)
    service = Service(tmp_path)
    try:
        service.cfg.set(chat_send=True)
        service._chat_send({"who": "me", "via": "spoken"}, "gg wp")
        end = time.time() + 2
        while not sent and time.time() < end:
            time.sleep(0.01)
        assert sent == [("gg wp", False)]
    finally:
        service.shutdown()


def test_ui_wiring_and_texts():
    app = (ROOT / "ui" / "app.js").read_text(encoding="utf-8")
    html = (ROOT / "ui" / "index.html").read_text(encoding="utf-8")
    css = (ROOT / "ui" / "style.css").read_text(encoding="utf-8")
    i18n = (ROOT / "ui" / "i18n.js").read_text(encoding="utf-8")
    for el in ("run-row", "mode-btn", "mode-menu", "hint-bar", "btn-gear"):
        assert f'id="{el}"' in html, el
    assert '#app[data-view="main"] .rail' in css and ".run-btn" in css and ".wz-opt" in css and ".hint-bar" in css
    assert "    run: async" in app
    for act in ("mode-menu", "mode-apply", "mode-save", "mode-remove", "open-settings", "hint-ok", "tl-export", "practice-tab",
                "wz-their", "wz-src", "wz-next", "wz-finish"):
        assert f'"{act}":' in app, act
    for route in ("/api/mode", "/api/run", "/api/hint", "/api/histexport"):
        assert f'"{route}"' in app, route
    # 第一次開啟：三頁、一頁一個問題
    wizard = _func(app, "renderWizard")
    assert "Math.min(3" in wizard and "wzPage1()" in wizard and "wzPage3()" in wizard
    # 提示一次只出一句
    assert "HINTS.find(" in _func(app, "renderHint")
    for key in ("run_start", "run_stop", "run_on_line", "run_off_line", "mode_label", "mode_save", "mode_remove", "hint_overlay", "hint_quick",
                "hint_ok", "wz_of", "wz_q_lang", "wz_q_what", "wz_q_ready", "wz_src_screen_d", "tl_export", "ex_txt", "lp_title"):
        assert len(re.findall(rf'(?<![\w]){key}: "', i18n)) == len(LANGS), key
    for key in ("hint_overlay", "hint_quick", "hint_mic", "hint_copy", "hint_snap"):
        assert len(re.findall(rf'(?<![\w]){key}: "[^"]*\{{key\}}', i18n)) == len(LANGS), key
    notes = json.loads((ROOT / "data" / "changes.json").read_text(encoding="utf-8"))["2.23.0"]
    assert set(notes) == set(LANGS) and len({len(v) for v in notes.values()}) == 1
