import shutil
"""Optional browser smoke test. Use a throwaway lab, because this changes its state."""
import sys
from playwright.sync_api import sync_playwright, expect

with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path=shutil.which("chromium"), headless=True)
    for width in (1280, 390):
        page = browser.new_page(viewport={"width": width, "height": 940})
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(sys.argv[1])
        expect(page.locator("#connection")).to_have_text("本地已连接")
        for section in ["记忆库","自我变化","伙伴原话","经验总结","活动时间线"]:
            page.get_by_role("button",name=section,exact=True).click()
            assert page.locator("#stream").inner_text()
            assert page.evaluate("document.body.scrollWidth <= window.innerWidth")
        for op in ["snapshot","step","pause","resume","restore"]:
            page.locator(f'[data-op="{op}"]').click()
            if op in ["snapshot","restore"]:
                page.locator('#confirm [value="ok"]').click()
            expect(page.locator("#notice")).to_contain_text("完成")
            if op == "pause":
                expect(page.locator('[data-op="step"]')).to_be_disabled()
        page.get_by_role("button",name="对照实验").click()
        expect(page.locator("#stream details").first).to_be_attached()
        expect(page.locator(".finding")).to_have_count(5)
        expect(page.locator("#stream table")).to_have_count(4)
        assert page.evaluate("document.body.scrollWidth <= window.innerWidth")
        page.locator("#review-link").click()
        expect(page.locator(".review-buttons button")).to_have_count(9)
        expect(page.locator(".review-rounds button")).to_have_count(8)
        expect(page.locator(".versions")).to_contain_text("本轮撤下 R")
        page.get_by_role("button",name="传感器误导").click()
        expect(page.locator(".review-score")).to_contain_text("未命中")
        page.get_by_role("button",name="循环引用造成误判").click()
        expect(page.locator(".lineage")).to_contain_text("#M12")
        page.get_by_role("button",name="人工撤销与恢复",exact=False).click()
        page.locator(".review-rounds button").nth(5).click()
        expect(page.locator(".versions")).to_contain_text("当前生效 无")
        page.locator(".review-rounds button").nth(6).click()
        expect(page.locator(".versions")).to_contain_text("恢复 L")
        assert page.evaluate("document.body.scrollWidth <= window.innerWidth")
        page.locator("#review-link").click()
        expect(page.locator("#lab")).to_be_visible()
        page.locator("#lives-link").click()
        expect(page.locator(".life-panel")).to_have_count(5)
        expect(page.locator(".life-curves svg")).to_have_count(3)
        for i in range(3):
            page.locator(".life-controls button").nth(i).click()
        for i in range(5):
            page.locator(".life-examples button").nth(i).click()
            expect(page.locator(".life-rounds button")).to_have_count(8)
            page.locator(".life-rounds button").last.click()
            assert page.locator(".life-round").inner_text()
        assert page.evaluate("document.body.scrollWidth <= window.innerWidth")
        page.locator("#review-link").click()
        expect(page.locator(".review-buttons button")).to_have_count(9)
        page.goto(sys.argv[1].rstrip("/")+"/#lives")
        expect(page.locator(".life-panel")).to_have_count(5)
        page.locator("#meta-link").click()
        expect(page.locator("#meta-score")).to_contain_text("未支持")
        expect(page.locator("#meta-case option")).to_have_count(36)
        expect(page.locator("#meta-details")).to_contain_text("2212 · 传言经历")
        for option, ruling in [("0","回退"),("1","拒绝"),("35","接受")]:
            page.locator("#meta-case").select_option(option)
            expect(page.locator("#meta-details")).to_contain_text(ruling)
            expect(page.locator("#meta-episode option")).to_have_count(28)
            page.locator("#meta-episode").select_option("6")
            page.locator("#meta-details summary").click()
            expect(page.locator("#meta-details")).to_contain_text("条件购买率")
            assert page.evaluate("document.body.scrollWidth <= window.innerWidth")
        page.get_by_text("传言经历 · 报告恢复 · 查看核查与计算代价").click()
        expect(page.locator("#meta-body details").nth(1)).to_contain_text("2311")
        assert page.evaluate("document.body.scrollWidth <= window.innerWidth")
        page.reload()
        expect(page.locator("#meta-details small")).to_contain_text("一致")
        page.locator("#meta-link").click()
        expect(page.locator("#lab")).to_be_visible()
        assert not errors, errors
        print("PASS", width)
    browser.close()
