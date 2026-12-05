"""2.22.0 變好用：每一頁設定只先放平常會用到的，其他收進「更多設定」；快速鍵只先放常用的四組；歷史頁一打開就看得到對話。"""

import re
from pathlib import Path

UI = Path(__file__).resolve().parent.parent / "livelingo" / "ui"
LANGS = ("zh-TW", "zh-CN", "en", "ko", "ja", "vi", "th", "id", "es", "pt", "ru", "de", "fr")


def _func(js: str, name: str) -> str:
    """一個函式的內容：從 function name( 到下一個同一層的 function。"""
    start = js.index(f"  function {name}(")
    end = js.find("\n  function ", start + 10)
    return js[start:end]


def test_settings_pages_show_everyday_settings_first():
    js = (UI / "app.js").read_text(encoding="utf-8")
    i18n = (UI / "i18n.js").read_text(encoding="utf-8")
    css = (UI / "style.css").read_text(encoding="utf-8")

    # 每一頁畫完就收：收的是標了 data-adv 的區，放進 #adv-fold；展開過的那一頁重畫後還是展開的
    render = _func(js, "renderSettingsPage")
    assert render.index("pageHTML(S.ui.tab)") < render.index("foldAdvanced(page, S.ui.tab)")
    fold = _func(js, "foldAdvanced")
    assert 'section[data-adv]' in fold and 'details' in fold and 'adv-fold' in fold and "S.ui.advOpen" in fold
    # 搜尋跳到收起來的區：先展開
    assert 'closest("details.adv-fold")' in _func(js, "sqMark")

    # 每天會用到的留在外面；比較少用的收起來
    must_stay = ['h2>${esc(t("ui_title"))}', 'h2>${esc(t("trans_title"))}', 'h2>${esc(t("hk_title"))}', 'h2>${esc(t("out_title"))}',
                 'h2>${esc(t("in_title"))}', 'id="apps-section"', 'id="regions-section"', 'h2>${esc(t("mode_title"))}',
                 'h2>${esc(t("engine_title"))}', 'id="keep-section"', 'id="timeline-section"', 'id="hist-list"']      # 2.23.0：歷史頁最上面是每一場對話（可以直接匯出），保存設定收起來
    for key in must_stay:
        at = js.index(key)
        opening = js.rfind("<section", 0, at)
        assert "data-adv" not in js[opening:js.index(">", opening)], key
    for sid in ("stream-section", "wall-section", "layouts-section", "speak-section", "heard-section", "voice-fix-section",
                "voice-help-section", "chat-send-section", "unsure-section", "qc-section", "wr-section", "players-section",
                "mem-section", "image-section", "game-tools-section", "album-section", "privacy-section",
                "story-section", "recap-section", "stats-section", "practice-section", "sent-section",
                "recommend-section", "saver-section", "session-section", "phrase-section"):      # 2.23.0：手把拿掉、小考和回放併成「練習」
        assert re.search(rf'<section id="{sid}"[^>]*\bdata-adv\b', js), sid

    # 快速鍵：前四組在「快速鍵」，其他在收起來的「其他快速鍵」
    assert "HOTKEYS.slice(0, HOTKEYS_MAIN).map(hotkeyRow)" in _func(js, "hotkeysHTML")
    more = _func(js, "moreHotkeysHTML")
    assert "HOTKEYS.slice(HOTKEYS_MAIN).map(hotkeyRow)" in more and "data-adv" in more and "hk_more_title" in more
    assert re.search(r"const HOTKEYS_MAIN = 5;", js)      # 2.23.0：有預設的五組
    assert js.index("${hotkeysHTML()}</section>") < js.index("${moreHotkeysHTML()}")

    # 每種介面語言都有這兩句（加在每一種語言區塊的第一行）
    for code in LANGS:
        block = i18n[i18n.index(f'  "{code}": {{'):]
        head = block[:block.index("\n  }", 1)]      # 只看這一種語言的區塊
        assert "adv_more:" in head and "{n}" in re.search(r'adv_more: "([^"]*)"', head).group(1), code
        assert re.search(r'hk_more_title: "[^"]+"', head), code
    assert i18n.count("adv_more:") == len(LANGS) and i18n.count("hk_more_title:") == len(LANGS)

    # 樣子：收合的標題、展開後的內容；視窗很窄時快速鍵換行，不會超出畫面
    assert ".adv-fold > summary" in css and ".adv-body" in css
    assert re.search(r"@media \(max-width: 560px\) \{ \.hotkey-row \{ flex-wrap: wrap; \}", css)
