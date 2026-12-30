"""Run the real local UI in a disposable world. No external network or model."""
import os
import shutil
import signal
import subprocess
import tempfile
from playwright.sync_api import expect, sync_playwright


def check(page, url):
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('dialog', lambda d: d.accept())
    page.on('request', lambda req: errors.append(req.url) if not req.url.startswith(url.rstrip('/') + '/') else None)
    page.goto(url)
    find = page.locator

    def click(selector):
        page.click(selector)
        expect(find('#members button').first).to_be_enabled()
        expect(find('#retry')).to_be_hidden()

    def no_overflow():
        assert page.evaluate('document.body.scrollWidth <= window.innerWidth')

    expect(find('#name')).to_have_text('nova')
    expect(find('#members button')).to_have_count(4)
    expect(find('#policy tr')).to_have_count(8)
    expect(find('#round')).to_have_text('第 12 轮')
    no_overflow()
    click('#step')
    expect(find('#round')).to_have_text('第 13 轮')
    click('#batch')
    expect(find('#round')).to_have_text('第 23 轮')
    click('[data-op=pet]')
    click('[data-op=carry]')
    expect(find('[data-op=pet]')).to_be_disabled()
    expect(find('[data-op=carry]')).to_be_disabled()
    click('[data-op=land]')
    expect(find('[data-op=land]')).to_be_disabled()

    click('#pause')
    page.reload()
    expect(find('#status')).to_have_text('已暂停')
    for selector in ['#step', '#batch', '#send', '[data-op=mentor]', '[data-op=pet]']:
        expect(find(selector)).to_be_disabled()
    click('[data-op=snapshot]')
    click('#pause')
    click('#step')
    expect(find('#round')).to_have_text('第 24 轮')
    after = find('#turns').inner_text()
    click('[data-op=restore]')
    expect(find('#round')).to_have_text('第 23 轮')
    expect(find('#turns')).to_have_text(after)
    if find('#status').inner_text() == '已暂停':
        click('#pause')

    text = '<em>synthetic-42</em>'
    page.select_option('#to', 'iris')
    page.fill('#text', text)
    click('#send')
    click('#members button:has-text("iris")')
    expect(find('#name')).to_have_text('iris')
    expect(find('#inbox')).not_to_contain_text(text)
    click('#step')
    expect(find('#inbox')).to_contain_text(text)
    expect(find('#inbox')).to_contain_text('操作者转录')
    expect(find('#inbox em')).to_have_count(0)
    no_overflow()
    click('#members button:has-text("sol")')
    expect(find('#profile')).not_to_contain_text(text)
    click('#members button:has-text("nova")')
    click('[data-op=mentor]')
    expect(find('#versions')).to_contain_text('模拟导师')
    if find('[data-op=undo]').is_enabled():
        click('[data-op=undo]')
        expect(find('#versions')).to_contain_text('已撤销')
    expect(find('#calls')).to_have_text('模型调用 0')
    no_overflow()
    assert not errors, errors


with tempfile.TemporaryDirectory() as root, sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which('chromium'), headless=True)
    for width in (1280, 390):
        server = subprocess.Popen(
            ['npm', 'run', 'home', '--', '--dir', os.path.join(root, str(width)), '--port', '0'],
            stdout=subprocess.PIPE, text=True, start_new_session=True,
        )
        try:
            url = next(line.strip().split()[-1] for line in server.stdout if 'http://127.0.0.1:' in line)
            page = browser.new_page(viewport={'width': width, 'height': 900})
            check(page, url)
            page.close()
            print('PASS home', width)
        finally:
            if server.poll() is None:
                os.killpg(server.pid, signal.SIGTERM)
            server.wait()
    browser.close()
