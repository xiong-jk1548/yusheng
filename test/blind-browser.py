import shutil
"""Disposable operator test, using only synthetic replies."""
import os, signal, subprocess, tempfile
from playwright.sync_api import sync_playwright, expect

with tempfile.TemporaryDirectory() as d, sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which("chromium"), headless=True)
    for width in (1280,390):
        p=subprocess.Popen(['npm','run','blind','--','--dir',d+'/'+str(width),'--port','0'],
            stdout=subprocess.PIPE,text=True,start_new_session=True)
        try:
            url=next(line.strip().split()[-1] for line in p.stdout if 'http://127.0.0.1:' in line)
            page=browser.new_page(viewport={'width':width,'height':900},permissions=['clipboard-write','clipboard-read'])
            errors=[]
            page.on('pageerror',lambda e: errors.append(str(e)))
            page.goto(url)
            for k in ['model','product','mode','sessions']:
                page.fill('#'+k,'fixture')
            page.click('#setup-form button')
            expect(page.locator('#turn')).to_be_visible()
            assert page.evaluate("""async()=> (await fetch('/score',{method:'POST',headers:{'X-Blind':'1'},body:'{}'})).status""")==400
            for i in range(9):
                if i==2: page.reload()
                expect(page.locator('#counter')).to_contain_text(str(i)+' / 9')
                page.click('#copy')
                expect(page.locator('#copy')).to_have_text('已复制')
                packet=page.evaluate('navigator.clipboard.readText()')
                assert packet==page.input_value('#packet')
                assert 'truth' not in packet and 'sensor' not in packet
                if i==8: assert '新开独立会话' in page.inner_text('#hint')
                assert page.evaluate('document.body.scrollWidth <= window.innerWidth')
                page.fill('#raw','{"action":"keep"}' if i==8 else '{"plan":"L","check":false}')
                page.click('#send')
            expect(page.locator('#counter')).to_contain_text('9 / 9')
            page.click('#score')
            expect(page.locator('#grade')).to_contain_text('"responses": 9')
            assert page.evaluate('document.body.scrollWidth <= window.innerWidth')
            assert not errors, errors
            print("PASS",width)
            page.close()
        finally:
            if p.poll() is None: os.killpg(p.pid,signal.SIGTERM)
            p.wait()
    browser.close()
