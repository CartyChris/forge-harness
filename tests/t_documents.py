#!/usr/bin/env python3
"""Documents: reads files made by other programs, makes files other programs accept. Needs python-docx, openpyxl, python-pptx, reportlab.
PDFJS_DIR = unpacked npm pdfjs-dist 6.5.438 (package/) runs the scan and encrypted cases. usage: t_documents.py <abs html>"""
import sys, os, asyncio, io, base64, zipfile, datetime, tempfile, subprocess, shutil
from playwright.async_api import async_playwright
fails = []; PJ = os.environ.get('PDFJS_DIR', '')
def check(n, c, i=''):
    print(('PASS ' if c else 'FAIL ') + n + ((' — ' + str(i)[:900]) if not c else ''), flush=True)
    if not c: fails.append(n)
try: import docx, openpyxl, pptx; from reportlab.pdfgen import canvas; from reportlab.lib import pdfencrypt; from reportlab.platypus import SimpleDocTemplate, Paragraph, Table; from reportlab.lib.styles import getSampleStyleSheet
except ImportError as e: print('SKIP', e); print('FAILS: none'); sys.exit(0)
def out(f): b = io.BytesIO(); f(b); return b.getvalue()
def word():
    d = docx.Document(); d.add_heading('Quarterly plan', 1); p = d.add_paragraph('Hello '); p.add_run('bold words').bold = True; p.add_run(' & <tags> é'); d.add_paragraph('First', style='List Bullet'); d.add_paragraph('Step', style='List Number'); t = d.add_table(2, 2); t.cell(0, 0).text = 'Name'; t.cell(0, 1).text = 'Qty'; t.cell(1, 0).text = 'Pipe | x'; t.cell(1, 1).text = '7'; return out(d.save)
def excel():
    w = openpyxl.Workbook(); s = w.active; s.title = 'Deals'; s.append(['Account', 'Close', 'Value', 'Share']); s.append(['Acme, Inc', datetime.date(2027, 3, 31), 1250.5, 0.25]); s['D2'].number_format = '0%'; s2 = w.create_sheet('Zwei'); s2['C3'] = 'far'; return out(w.save)
def deck():
    p = pptx.Presentation(); s = p.slides.add_slide(p.slide_layouts[1]); s.shapes.title.text = 'Roadmap'; s.placeholders[1].text = 'One\nTwo'; s.notes_slide.notes_text_frame.text = 'say hi'; return out(p.save)
def pdf(enc=None):
    def f(b):
        d = SimpleDocTemplate(b, encrypt=enc) ; st = getSampleStyleSheet(); d.build([Paragraph('Invoice “summary” — March', st['Title']), Paragraph('The total comes to <b>$1,250.50</b> and is due soon. ' * 12, st['Normal']), Table([['Item', 'Qty'], ['Paper', '3']])])
    return out(f)
def scan():
    from reportlab.lib.utils import ImageReader
    from PIL import Image
    im = Image.new('RGB', (600, 800), 'white'); im.paste((0, 0, 0), (100, 100, 400, 200))
    def f(b): c = canvas.Canvas(b); c.drawImage(ImageReader(im), 0, 0, 595, 842); c.showPage(); c.drawImage(ImageReader(im), 0, 0, 595, 842); c.save()
    return out(f)
def zipped():
    b = io.BytesIO(); z = zipfile.ZipFile(b, 'w', zipfile.ZIP_DEFLATED); z.writestr('proj/src/a.js', 'let a = 1;\n' * 50); z.writestr('proj/../../evil.txt', 'x'); z.writestr('proj/__MACOSX/._a', 'x'); z.writestr('proj/i.png', b'\x89PNG\r\n\x1a\n\x00\x00'); z.close(); return b.getvalue()
MD = "# Plan for **Q1**\n\nIntro with *style*, `code` and [a link](https://example.com/a?b=1&c=2).\n\n## Steps\n1. One\n2. Two\n   - inner\n\nText\n\n1. Again\n\n| Item | Qty |\n| --- | ---: |\n| Paper & ink | 3 |\n\n> quoted\n\n```\nx < y\n```\n"
async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(); pg = await b.new_page(viewport={'width': 390, 'height': 844}); errs = []; pg.on('pageerror', lambda e: errs.append(str(e))); hits = []
        async def cdn(r):
            n = r.request.url.split('/')[-1]; hits.append(n)
            if not PJ: return await r.abort()
            await r.fulfill(status=200, headers={'access-control-allow-origin': '*', 'content-type': 'text/javascript'}, body=open(PJ + '/legacy/build/' + n, 'rb').read())
        await pg.route('https://cdn.jsdelivr.net/npm/pdfjs-dist**', cdn); web = await b.new_page(); await web.set_content('<h1>Chrome page</h1><p>Première ligne, ligature office.</p><ul><li>alpha</li><li>beta</li></ul><div style="break-before:page">second page</div>'); skia = await web.pdf(); await web.close()
        await pg.goto('file://' + os.path.abspath(sys.argv[1])); await pg.wait_for_function('window.DS && DS.ready')
        async def read(name, data): return await pg.evaluate("async ([n, b]) => { try { return await DS.service('forge.documents').read('data:x;base64,' + b, n); } catch (e) { return { err: e.message, text: '' }; } }", [name, base64.b64encode(data).decode()])
        r = await read('a.docx', word()); t = r['text']; check('Word: headings, bold, lists, tables', all(x in t for x in ('# Quarterly plan', '**bold words** & <tags> é', '- First', '1. Step', '| Name | Qty |', 'Pipe \\| x | 7')), r)
        r = await read('a.xlsx', excel()); t = r['text']; check('Excel: sheets, dates, percent, quoting', all(x in t for x in ('Sheet: Deals', '"Acme, Inc",2027-03-31,1250.5,25%', 'Sheet: Zwei', ',,far')), r)
        r = await read('a.pptx', deck()); t = r['text']; check('PowerPoint: titles, points, notes', all(x in t for x in ('Slide 1: Roadmap', '- One', 'Notes: say hi')), r)
        r = await read('a.pdf', pdf()); t = r['text']; check('PDF from ReportLab, read without any download', 'Invoice “summary” — March' in t and '$1,250.50 and is due soon.' in t and 'Paper' in t and not hits, [r, hits])
        r = await read('b.pdf', skia); t = r['text']; check('PDF from Chrome', 'Chrome page' in t and 'Première ligne, ligature office.' in t and 'second page' in t and r.get('pages') == 2 and not hits, [r, hits])
        for p in filter(os.path.exists, os.environ.get('PDF_SAMPLES', '').split(':')): r = await read(p, open(p, 'rb').read()); print('NOTE', p, r.get('pages'), r.get('note'), len(r['text']), repr(r['text'][:160]), r.get('err'))
        r = await read('x.pdf', b'hello'); check('something else is refused in plain words', 'not a PDF' in r.get('err', ''), r); r = await read('x.docx', word()[:900]); check('a cut-off file is refused', 'cut off' in r.get('err', ''), r)
        if PJ:
            r = await read('e.pdf', pdf(pdfencrypt.StandardEncryption('', ownerPassword='o'))); check('an encrypted PDF without a password opens', 'Invoice' in r['text'], r)
            r = await read('e.pdf', pdf(pdfencrypt.StandardEncryption('pw', ownerPassword='o'))); check('a password is asked for', 'needs a password' in r.get('err', ''), r)
        # the composer
        d = tempfile.mkdtemp(prefix='forge-doc-'); F = {'plan.docx': word(), 'proj.zip': zipped(), 'long.txt': ('line of text\n' * 9000).encode(), 'old.doc': b'\xd0\xcf\x11\xe0'}; F.update({'scan.pdf': scan()} if PJ else {})
        for n, x in F.items(): open(d + '/' + n, 'wb').write(x)
        await pg.evaluate("DS.shell.show('thread')"); await pg.evaluate("() => { window.__f = document.createElement('input'); __f.type = 'file'; __f.multiple = true; document.body.appendChild(__f); }"); await pg.locator('input[type=file]').last.set_input_files([d + '/' + n for n in F])
        r = await pg.evaluate("async () => { await DS.threadView.addFiles([...__f.files]); return { ctx: DS.threadView.ctx.map(c => [c.name, c.text || '', !!c.image]), files: Object.keys(DS.store.wsFiles()).filter(p => p.startsWith('/uploads') || /evil/.test(p)) }; }"); N = {c[0]: c for c in r['ctx']}
        check('attach a Word file', '**bold words**' in N.get('plan.docx', ['', ''])[1], list(N)); check('a zip is unpacked inside its own folder', '/uploads/proj/src/a.js' in r['files'] and not any('MACOSX' in f or f == '/evil.txt' for f in r['files']), r['files']); check('a long text goes to the workspace, the model gets the start', '/uploads/long.txt' in r['files'] and len(N['long.txt'][1]) < 11000 and '/uploads/long.txt' in N['long.txt'][1])
        if PJ: check('a scan becomes pictures', sum(1 for c in r['ctx'] if c[2]) == 2 and 'scan without text' in N['scan.pdf'][1], [c[0] for c in r['ctx']])
        check('no sideways scrolling', await pg.evaluate('document.documentElement.scrollWidth <= innerWidth')); await pg.evaluate("() => { DS.threadView.ctx = []; DS.threadView.renderCtx(); }")
        # making files
        r = await pg.evaluate("""async md => { const s = DS.store.settings(); s.permission = 'unrestricted'; const th = DS.store.newThread(); const call = async (name, args) => { const part = { type: 'tool', id: 'q', name, args }; const r = await DS.agent.callTool({ id: 'q', name, args }, th, { id: 'm', parts: [part] }, part, new AbortController().signal); return [part.status, r]; }; const o = {}; o.d = await call('doc_create', { path: '/out/a.docx', markdown: md }); o.x = await call('doc_create', { path: '/out/a.xlsx', sheets: [{ name: 'A/B', rows: [['Name', 'Value', 'When', 'Share', 'Id'], ['=x', '$1,200.50', '2027-02-03', '12%', '007'], ['b', 3, '', '', ''], ['Sum', '=SUM(B2:B3)']] }, { name: 'A/B', rows: [{ k: 1 }] }] }); o.p = await call('doc_create', { path: '/out/a.pptx', markdown: '# Deck\\nSubtitle\\n\\n## Points\\n- One **two**\\n- Three\\n\\n## Table\\n| A | B |\\n| --- | --- |\\n| 1 | 2 |' }); o.back = await call('doc_read', { path: '/out/a.docx' }); o.data = {}; for (const k of ['docx', 'xlsx', 'pptx']) o.data[k] = (await DS.fs.read('/out/a.' + k)).content.split(',')[1]; return o; }""", MD)
        D = {k: base64.b64decode(v) for k, v in r['data'].items()}; w = docx.Document(io.BytesIO(D['docx'])); ps = [(p.style.name, p.text) for p in w.paragraphs]
        check('the Word file opens in python-docx', ('Heading 1', 'Plan for Q1') in ps and ('Heading 2', 'Steps') in ps and w.tables[0].cell(1, 0).text == 'Paper & ink' and any(x.bold and x.text == 'Q1' for p in w.paragraphs for x in p.runs), ps); check('and reads back as the same text', all(x in str(r['back'][1]) for x in ('# Plan for Q1', '1. One', '2. Two', '- inner', '1. Again', '[a link](https://example.com/a?b=1&c=2)', '| Paper & ink | 3 |')), r['back'])
        x = openpyxl.load_workbook(io.BytesIO(D['xlsx'])); s = x.worksheets[0]; check('the Excel file opens in openpyxl with real numbers and dates', x.sheetnames == ['A B', 'A B 2'] and s['B2'].value == 1200.5 and s['C2'].value == datetime.datetime(2027, 2, 3) and s['D2'].value == 0.12 and s['E2'].value == '007' and s['B4'].value == '=SUM(B2:B3)' and s['A1'].font.b, [x.sheetnames, [[c.value for c in q] for q in s.rows]])
        q = pptx.Presentation(io.BytesIO(D['pptx'])); check('the PowerPoint file opens in python-pptx', [z.shapes.title.text for z in q.slides] == ['Deck', 'Points', 'Table'] and any(h.has_table for h in q.slides[2].shapes), [z.shapes.title.text for z in q.slides])
        if shutil.which('soffice'):
            for k, v in D.items(): open(d + '/' + k + '-made.' + k, 'wb').write(v)
            try: subprocess.run(['soffice', '--headless', '-env:UserInstallation=file://' + d + '/lo', '--convert-to', 'pdf', '--outdir', d + '/pdf'] + [d + '/' + k + '-made.' + k for k in D], capture_output=True, timeout=70)
            except Exception as e: print('NOTE', e)
            if os.path.isdir(d + '/pdf'): check('LibreOffice opens all three', len(os.listdir(d + '/pdf')) == 3, os.listdir(d + '/pdf')); keep = os.environ.get('KEEP'); keep and shutil.copytree(d, keep, dirs_exist_ok=True)
        check('no page errors', not errs, errs); shutil.rmtree(d, ignore_errors=True); await b.close()
    print('FAILS:', fails or 'none'); return 1 if fails else 0
sys.exit(asyncio.run(main()))
