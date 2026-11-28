from playwright.sync_api import sync_playwright
# Link-preview images (1200x630) on Design System v1. Run from the repo root:
#   mkdir -p /tmp/ogfonts && curl -sL -o /tmp/ogfonts/Inter.ttf 'https://raw.githubusercontent.com/google/fonts/main/ofl/inter/Inter%5Bopsz%2Cwght%5D.ttf'
#   curl -sL -o /tmp/ogfonts/Gelasio.ttf 'https://raw.githubusercontent.com/google/fonts/main/ofl/gelasio/Gelasio%5Bwght%5D.ttf'
#   PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers python3 scripts/build_og.py
# Then bump ?v= on every og:image / twitter:image reference (index.html, page-seo.js,
# site_chrome.py, counties/updates/mcp pages, wrapped-image.ts) so social sites refetch.
# Stats are point-in-time; refresh them from the About page numbers when they change.
F='/tmp/ogfonts'
PAGES=[
 ('og-image.png','Free bank &amp; credit union data','Every U.S. bank and credit union, one search.','Financials, branch history, peers and M&amp;A from FDIC and NCUA data.'),
 ('og-industry.png','Industry analytics','50 years of U.S. banking, in charts.','Charters, failures, branches and deposits from FDIC data.'),
 ('og-lenders.png','Find a lender','Rank local lenders by real lending activity.','Lending score, capital strength and loan mix for every bank.'),
 ('og-charters.png','New charters','Every new FDIC bank charter, tracked.','De novo banks, with the latest news on each.'),
 ('og-about.png','About Vault','Free banking data, built with Claude.','Made by iDENTIFY in Tulsa, Oklahoma.'),
]
STATS=[('4,212','banks'),('4,299','credit unions'),('$26.5T','in assets'),('18','MCP tools')]
def html(over,head,lede):
    st=''.join(f'<div><b>{v}</b><span>{l}</span></div>' for v,l in STATS)
    return f'''<html><head><style>
@font-face{{font-family:Inter;src:url(file://{F}/Inter.ttf);font-weight:100 900}}
@font-face{{font-family:Gel;src:url(file://{F}/Gelasio.ttf);font-weight:400 700}}
*{{box-sizing:border-box}}body{{margin:0;width:1200px;height:630px;font-family:Inter;-webkit-font-smoothing:antialiased;background:#1b2a78;color:#fff;display:flex;flex-direction:column}}
.nav{{height:96px;background:#0f1240;border-bottom:1px solid #34409a;display:flex;align-items:center;justify-content:space-between;padding:0 72px}}
.wm{{font-family:Gel;font-weight:400;font-size:46px;letter-spacing:-1px;line-height:1}}.wm span{{color:#3b82f6}}
.url{{font:500 24px Inter;color:#b9bddb}}
.main{{flex:1;padding:52px 72px 0;display:flex;flex-direction:column}}
.ov{{font:600 20px/24px Inter;letter-spacing:.08em;text-transform:uppercase;color:#7cccff;margin-bottom:16px}}
h1{{margin:0;font:650 60px/66px Inter;letter-spacing:-.03em;max-width:1000px}}
p{{margin:18px 0 0;font:400 26px/36px Inter;color:#b9bddb;max-width:980px}}
.stats{{margin-top:auto;border-top:1px solid #34409a;padding:24px 72px 30px;display:flex;gap:56px}}
.stats div{{display:flex;align-items:baseline;gap:10px}}.stats b{{font:650 30px Inter;letter-spacing:-.02em;font-variant-numeric:tabular-nums}}.stats span{{font:400 22px Inter;color:#b9bddb}}
</style></head><body>
<div class="nav"><div class="wm">Vault<span>.</span></div><div class="url">vaultbot.ai</div></div>
<div class="main"><div class="ov">{over}</div><h1>{head}</h1><p>{lede}</p></div>
<div class="stats">{st}</div>
</body></html>'''
with sync_playwright() as p:
    b=p.chromium.launch()
    for name,o,h,l in PAGES:
        pg=b.new_page(viewport={'width':1200,'height':630})
        pg.set_content(html(o,h,l)); pg.wait_for_timeout(300)
        lines=pg.evaluate("Math.round(document.querySelector('h1').getBoundingClientRect().height/66)")
        fit=pg.evaluate("document.querySelector('.main').scrollHeight<=document.querySelector('.main').clientHeight+1")
        pg.screenshot(path=name); print(name,'headline lines',lines,'fits',fit); pg.close()
    b.close()
