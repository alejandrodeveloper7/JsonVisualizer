"""UI tests with Playwright against the Vite dev server (npm run test:ui).

Starts `npm run dev` on port 1420 if nothing is listening there, runs every scenario,
saves screenshots in /tmp/jv-shots and exits with 1 if any check fails.
Options: --big also opens a generated 114 MB file; --only NAME runs one scenario.
Needs: pip install playwright, and Chrome at /usr/bin/google-chrome (or set JV_CHROME).
"""
import asyncio, base64, gzip, json, os, socket, subprocess, sys, time
from pathlib import Path
from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parents[2]
FIX = ROOT / 'tests' / 'fixtures'
SHOTS = Path('/tmp/jv-shots'); SHOTS.mkdir(exist_ok=True)
URL = 'http://localhost:1420/'
CHROME = os.environ.get('JV_CHROME', '/usr/bin/google-chrome')
# Just enough of Tauri for the app to believe it runs on the desktop. What it asks to open is kept in window.opened.
FAKE_TAURI = '''window.opened = [];
window.__TAURI_INTERNALS__ = { metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main', windowLabel: 'main' } },
  transformCallback: () => 1, unregisterCallback() {},
  invoke: async (cmd, args) => { if (cmd === 'plugin:app|version') return '0.8.0'; if (cmd === 'open_url') window.opened.push(args.url); return null; } };
window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };'''
OPEN_LABEL = {'es': ('Abrir archivo…', 'Abrir'), 'en': ('Open file…', 'Open')}

failures: list[str] = []

def check(cond, msg):
    print(('ok   ' if cond else 'FAIL ') + msg)
    if not cond: failures.append(msg)

class App:
    """One page of the app with the helpers every scenario uses."""
    def __init__(self, page, lang):
        self.pg, self.lang, self.errors = page, lang, []
        page.on('pageerror', lambda e: self.errors.append(str(e)))
        page.on('console', lambda m: self.errors.append('console: ' + m.text) if m.type == 'error' else None)

    async def start(self):
        await self.pg.goto(URL)
        await self.pg.evaluate(f"localStorage.setItem('jv.lang', '\"{self.lang}\"')")
        await self.pg.reload()

    async def open(self, path, wait='.status', timeout=30000):
        welcome, toolbar = OPEN_LABEL[self.lang]
        async with self.pg.expect_file_chooser() as fc:
            btn = self.pg.locator(f'text={welcome}')
            if await btn.count(): await btn.click()
            else: await self.pg.click(f'.tbtn:has-text("{toolbar}")')
        await (await fc.value).set_files(str(path))
        await self.pg.wait_for_selector(wait, timeout=timeout)
        await self.pg.wait_for_timeout(300)

    async def expand(self, label):
        await self.pg.click(f'.trow:has-text("{label}") .caret'); await self.pg.wait_for_timeout(150)

    async def save_download(self, dest):
        async with self.pg.expect_download() as dl: await self.pg.keyboard.press('Control+s')
        await (await dl.value).save_as(str(dest))
        return Path(dest).read_bytes()

    async def shot(self, name): await self.pg.screenshot(path=str(SHOTS / f'{name}.png'))

# ---------------- scenarios ----------------

async def edit_and_save(app: App):
    """Tree, table edit, search, embedded JSON, rename, delete, save keeps everything else."""
    await app.start()
    await app.open(FIX / 'save.json', wait='.trow')
    await app.expand('player')
    await app.pg.click('.trow:has-text("inventory") .badge.tbl'); await app.pg.wait_for_timeout(400)
    check(await app.pg.locator('.tableview .tr').count() == 4, 'inventory opens as a 4-row table')
    await app.pg.click('.th:has-text("qty")'); await app.pg.wait_for_timeout(300)
    await app.shot('table_sorted')
    cell = app.pg.locator('.tr:has-text("sword_iron") .td.t4').first
    await cell.dblclick(); await app.pg.keyboard.press('Control+a'); await app.pg.keyboard.type('great_sword'); await app.pg.keyboard.press('Enter')
    await app.pg.wait_for_timeout(300)
    await app.pg.click('.tab:has-text("Árbol")'); await app.pg.wait_for_timeout(200)
    await app.pg.fill('.search input', 'potion'); await app.pg.keyboard.press('Enter'); await app.pg.wait_for_timeout(400)
    check('1/' in (await app.pg.locator('.search .count').inner_text()), 'search finds potion')
    await app.pg.keyboard.press('Escape')
    await app.pg.click('.trow:has-text("settingsJson")'); await app.pg.wait_for_timeout(200)
    await app.pg.click('text=Ver JSON embebido'); await app.pg.wait_for_timeout(300)
    ta = app.pg.locator('.code-edit'); await ta.fill((await ta.input_value()).replace('0.8', '0.5'))
    await app.pg.wait_for_timeout(300); await app.pg.click('.modal .btn.primary'); await app.pg.wait_for_timeout(300)
    await app.pg.click('.trow:has-text("playTimeSeconds")'); await app.pg.keyboard.press('F2')
    # F2 focuses the key field once the node's detail has loaded (never the previous node's)
    await app.pg.wait_for_function("document.activeElement?.closest('.detail') && document.activeElement.value === 'playTimeSeconds'", timeout=3000)
    await app.pg.keyboard.press('Control+a'); await app.pg.keyboard.type('playTime'); await app.pg.keyboard.press('Enter'); await app.pg.wait_for_timeout(300)
    await app.pg.click('.trow:has-text("achievements")', button='right'); await app.pg.wait_for_timeout(200)
    check(await app.pg.locator('.ctxmenu .mitem').count() >= 5, 'context menu opens with the path entries')
    await app.shot('context_menu'); await app.pg.keyboard.press('Escape')
    await app.pg.click('.trow:has-text("companion")'); await app.pg.keyboard.press('Delete'); await app.pg.wait_for_timeout(300)
    out = (await app.save_download('/tmp/jv-out-save.json')).decode()
    src = (FIX / 'save.json').read_text()
    check('"great_sword"' in out and 'sword_iron' not in out, 'table edit saved')
    check('\\"volume\\":0.5' in out, 'embedded JSON edit saved, still minified')
    check('"playTime":' in out and 'playTimeSeconds' not in out, 'rename saved')
    check('"companion"' not in out, 'delete saved')
    check('"speed": NaN' in out and src.count('\n') - out.count('\n') <= 1, 'untouched parts keep their format')

async def layers_and_binary(app: App):
    """Base64+gzip save round trip in English, binary file falls back to hex."""
    await app.start()
    await app.open(FIX / 'save_b64gz.sav', wait='.trow')
    check(await app.pg.locator('.pipeline .layer:has-text("Base64")').count() == 1, 'pipeline shows Base64')
    await app.pg.click('.trow:has-text("version")'); await app.pg.wait_for_timeout(200)
    await app.pg.fill('.detail input.inp >> nth=1', '13'); await app.pg.keyboard.press('Enter'); await app.pg.wait_for_timeout(300)
    raw = await app.save_download('/tmp/jv-out.sav')
    inner = gzip.decompress(base64.b64decode(raw)).decode()
    check('"version": 13' in inner, 'Base64+gzip saved in the same format with the edit')
    await app.open(FIX / 'binary.sav', wait='.hexview')
    check(await app.pg.locator('.tab.on:has-text("Hex")').count() == 1, 'binary opens in hex view')
    await app.shot('binary_hex')

async def broken_file(app: App):
    """A broken file opens in text view with the error line."""
    await app.start()
    await app.open(FIX / 'broken.json')
    chip = await app.pg.locator('.issuechip').inner_text()
    check(await app.pg.locator('.issuechip.bad').count() == 1 and '2' in chip, f'error chip points at line 2 ({chip.strip()})')
    await app.shot('broken')

async def big_file(app: App):
    """114 MB: open, expand, scaled scrolling, search."""
    big = Path('/tmp/jv-big-400000.json')
    if not big.exists(): subprocess.run(['node', str(ROOT / 'tests/gen.cjs'), '400000', str(big)], check=True)
    await app.start()
    t = time.time(); await app.open(big, timeout=120000); print(f'     open {time.time() - t:.1f} s')
    await app.expand('players')
    await app.pg.evaluate("document.querySelector('.tree').scrollTop = document.querySelector('.tree').scrollHeight / 2")
    await app.pg.wait_for_timeout(500); await app.shot('big_middle')
    t = time.time(); await app.pg.fill('.search input', 'Player_399999'); await app.pg.keyboard.press('Enter'); await app.pg.wait_for_timeout(1500)
    check('1/1' in await app.pg.locator('.search .count').inner_text(), f'big search finds the last player ({time.time() - t:.1f} s)')

async def encrypted_save(app: App):
    """AES-CBC save (Base64 of IV + data): wrong key refused, right key opens, saving re-encrypts."""
    await app.start()
    await app.open(FIX / 'save_aes_cbc.sav', wait='.unlock')
    await app.shot('encrypted_locked')
    await app.pg.fill('.unlock input.inp', 'WrongKey12345678'); await app.pg.keyboard.press('Enter')
    await app.pg.wait_for_selector('.unlock .err', timeout=15000)
    check(True, 'wrong key shows an error')
    await app.pg.fill('.unlock input.inp', 'MySecretKey12345'); await app.pg.keyboard.press('Enter')
    await app.pg.wait_for_selector('.trow', timeout=15000); await app.pg.wait_for_timeout(300)
    check(await app.pg.locator('.pipeline .layer.locked:has-text("AES-CBC")').count() == 1, 'pipeline shows the AES-CBC layer')
    await app.shot('encrypted_open')
    await app.pg.click('.trow:has-text("version")'); await app.pg.wait_for_timeout(200)
    await app.pg.fill('.detail input.inp >> nth=1', '13'); await app.pg.keyboard.press('Enter'); await app.pg.wait_for_timeout(300)
    raw = await app.save_download('/tmp/jv-out-aes.sav')
    js = ("const {createDecipheriv}=require('crypto');const b=Buffer.from(require('fs').readFileSync(process.argv[1],'utf8'),'base64');"
          "const d=createDecipheriv('aes-128-cbc',Buffer.from('MySecretKey12345'),b.subarray(0,16));"
          "process.stdout.write(Buffer.concat([d.update(b.subarray(16)),d.final()]))")
    plain = subprocess.run(['node', '-e', js, '/tmp/jv-out-aes.sav'], capture_output=True, text=True).stdout
    check('"version": 13' in plain and '"version": 12' not in plain, 'saved file is Base64 + AES-CBC again, with the edit')

async def binary_formats(app: App):
    """MessagePack opens as a tree and saves back as MessagePack; BinaryFormatter is read only and exports JSON."""
    await app.start()
    await app.open(FIX / 'save.msgpack', wait='.trow')
    check(await app.pg.locator('.pipeline .layer:has-text("MessagePack")').count() == 1, 'pipeline shows MessagePack')
    await app.expand('player')
    await app.pg.click('.trow:has-text("level")'); await app.pg.wait_for_timeout(200)
    await app.pg.fill('.detail input.inp >> nth=1', '13'); await app.pg.keyboard.press('Enter'); await app.pg.wait_for_timeout(300)
    raw = await app.save_download('/tmp/jv-out.msgpack')
    check(b'\xa5level\x0d' in raw and raw[:1] == b'\x87', 'saved as MessagePack with level = 13')
    await app.shot('msgpack_tree')
    await app.open(FIX / 'save.nrbf', wait='.trow')
    check(await app.pg.locator('.pipeline .layer:has-text("BinaryFormatter")').count() == 1, 'pipeline shows BinaryFormatter')
    await app.pg.click('.trow:has-text("playerName")'); await app.pg.wait_for_timeout(200)
    check(await app.pg.locator('.detail .readonly:has-text("BinaryFormatter")').count() == 1, 'detail panel explains read only')
    check(await app.pg.locator('.tbtn:has-text("Exportar JSON")').count() == 1, 'Export JSON replaces Save')
    async with app.pg.expect_download() as dl: await app.pg.click('.tbtn:has-text("Exportar JSON")')
    d = await dl.value
    data = json.loads(Path(await d.path()).read_text())
    check(d.suggested_filename == 'save.json' and data['playerName'] == 'Aria' and data['equipped'] == {'$ref': '7'}, f'exported {d.suggested_filename} as JSON')
    await app.shot('nrbf_readonly')

async def binarywriter_schema(app: App):
    """Unknown binary + BinaryWriter schema: error with the offset, then the right schema opens it, edit, save, change schema."""
    await app.start()
    await app.open(FIX / 'save_binarywriter.dat', wait='.schema textarea')
    await app.pg.fill('.schema textarea', 'version: int32\nplayerName: string')
    await app.pg.click('.schema button[type=submit]')
    await app.pg.wait_for_selector('.schema .err')
    err = await app.pg.locator('.schema .err').inner_text()
    check('17' in err and '132' in err, f'short schema says what is left over ({err.strip()})')
    await app.shot('schema_error')
    await app.pg.fill('.schema textarea', (FIX / 'save_binarywriter.schema').read_text())
    await app.pg.keyboard.press('Control+Enter')
    await app.pg.wait_for_selector('.trow:has-text("playerName")')
    check(await app.pg.locator('.pipeline .layer:has-text("BinaryWriter")').count() == 1, 'pipeline shows the schema layer')
    await app.pg.click('.trow:has-text("version")'); await app.pg.wait_for_timeout(200)
    await app.pg.fill('.detail input.inp >> nth=1', '7'); await app.pg.keyboard.press('Enter'); await app.pg.wait_for_timeout(300)
    raw = await app.save_download('/tmp/jv-out.dat')
    orig = (FIX / 'save_binarywriter.dat').read_bytes()
    check(raw[:4] == b'\x07\x00\x00\x00' and raw[4:] == orig[4:], 'saved as BinaryWriter data with version = 7')
    await app.shot('schema_tree')
    await app.pg.click('.infobar button:has-text("Cambiar esquema")')
    await app.pg.wait_for_selector('.schema textarea')
    check('struct Item' in await app.pg.input_value('.schema textarea'), 'change schema shows the remembered schema without re-reading')
    await app.open(FIX / 'save_binarywriter.dat', wait='.trow:has-text("playerName")')
    check(True, 'remembered schema is applied when the file is opened again')

async def signed_save(app: App):
    """AES-CBC + HMAC-SHA256: without the MAC key it opens read only; the key from the bar or the salt field makes it editable and it saves re-signed."""
    await app.start()
    await app.open(FIX / 'save_aes_hmac.sav', wait='.unlock')
    await app.pg.fill('.unlock input.inp', 'MySecretKey12345'); await app.pg.keyboard.press('Enter')
    await app.pg.wait_for_selector('.trow', timeout=20000); await app.pg.wait_for_timeout(300)
    await app.pg.click('.trow:has-text("version")'); await app.pg.wait_for_timeout(200)
    check(await app.pg.locator('.detail .readonly:has-text("HMAC")').count() == 1, 'unknown HMAC key: detail panel explains read only')
    check(await app.pg.locator('.tbtn:has-text("Exportar JSON")').count() == 1, 'Export JSON replaces Save')
    await app.shot('hmac_readonly')
    # the signature key can be added afterwards, from the bar, without reopening the file
    await app.pg.fill('.mackey input.inp', 'WrongMacKey'); await app.pg.keyboard.press('Enter'); await app.pg.wait_for_timeout(1500)
    check(await app.pg.locator('.mackey').count() == 1, 'wrong HMAC key in the bar: still read only')
    await app.pg.fill('.mackey input.inp', 'MacKey-2024'); await app.pg.keyboard.press('Enter')
    await app.pg.wait_for_selector('.mackey', state='detached', timeout=20000); await app.pg.wait_for_timeout(300)
    check(await app.pg.locator('.tbtn:has-text("Exportar JSON")').count() == 0, 'HMAC key from the bar: editable again')
    await app.open(FIX / 'save_aes_hmac.sav', wait='.unlock')
    await app.pg.fill('.unlock input.inp', 'MySecretKey12345')
    await app.pg.click('.unlock summary')
    await app.pg.fill('.unlock-grid input.inp >> nth=0', 'MacKey-2024'); await app.pg.keyboard.press('Enter')
    await app.pg.wait_for_selector('.trow', timeout=20000); await app.pg.wait_for_timeout(300)
    await app.pg.click('.trow:has-text("version")'); await app.pg.wait_for_timeout(200)
    await app.pg.fill('.detail input.inp >> nth=1', '13'); await app.pg.keyboard.press('Enter'); await app.pg.wait_for_timeout(300)
    raw = await app.save_download('/tmp/jv-out-hmac.sav')
    js = ("const c=require('crypto');const b=require('fs').readFileSync(process.argv[1]);const body=b.subarray(0,b.length-32);"
          "const ok=c.createHmac('sha256','MacKey-2024').update(body).digest().equals(b.subarray(b.length-32));"
          "const d=c.createDecipheriv('aes-128-cbc',Buffer.from('MySecretKey12345'),body.subarray(0,16));"
          "process.stdout.write((ok?'MAC-OK ':'MAC-BAD ')+Buffer.concat([d.update(body.subarray(16)),d.final()]))")
    out = subprocess.run(['node', '-e', js, '/tmp/jv-out-hmac.sav'], capture_output=True, text=True).stdout
    check(out.startswith('MAC-OK') and '"version": 13' in out, 'saved file is AES-CBC again with a valid HMAC and the edit')

async def other_ciphers(app: App):
    """Blowfish-CBC save: narrowed with the algorithm selector, opened, edited and saved; the format bar names the cipher."""
    await app.start()
    await app.open(FIX / 'save_blowfish.sav', wait='.unlock')
    await app.pg.click('.unlock summary')
    await app.pg.select_option('.unlock-grid select >> nth=0', 'bf')
    await app.pg.select_option('.unlock-grid select >> nth=1', 'cbc')
    await app.pg.fill('.unlock input.inp >> nth=0', 'blowfish-key'); await app.pg.keyboard.press('Enter')
    await app.pg.wait_for_selector('.trow', timeout=20000); await app.pg.wait_for_timeout(300)
    check(await app.pg.locator('.pipeline .layer.locked:has-text("Blowfish-CBC")').count() == 1, 'pipeline shows the Blowfish-CBC layer')
    title = await app.pg.locator('.pipeline .layer.locked').get_attribute('title')
    check('Blowfish-CBC' in title and 'IV' in title, f'cipher tooltip describes the scheme ({title})')
    await app.shot('blowfish_open')
    await app.pg.click('.trow:has-text("version")'); await app.pg.wait_for_timeout(200)
    await app.pg.fill('.detail input.inp >> nth=1', '13'); await app.pg.keyboard.press('Enter'); await app.pg.wait_for_timeout(300)
    raw = await app.save_download('/tmp/jv-out-bf.sav')
    check(len(raw) % 8 == 0 and raw[:8] == (FIX / 'save_blowfish.sav').read_bytes()[:8], 'saved as Blowfish-CBC with the same IV in front')

async def settings(app: App):
    """Settings: language, background and accent colors, old language kept, new version notice and its dialog."""
    asked = []
    async def release(route):
        asked.append(route.request.url)
        await route.fulfill(json={'tag_name': 'v9.1.0'}, headers={'access-control-allow-origin': '*'})
    await app.pg.route('https://api.github.com/**', release)
    await app.pg.add_init_script(FAKE_TAURI)
    await app.pg.add_init_script("if (!localStorage.length) { localStorage.setItem('jv.lang', '\"es\"'); }")
    pg = app.pg
    await pg.goto(URL)
    update = pg.locator('.toolbar .btn.primary')
    await update.wait_for(timeout=5000)
    check('9.1.0' in await update.inner_text() and len(asked) == 1, 'new version shown after asking GitHub once')
    check(await pg.locator('.welcome .btn.primary').inner_text() == 'Abrir archivo…', 'language chosen before the common base is kept')
    await pg.click('[title="Ajustes"]'); await app.shot('settings')
    accent = "getComputedStyle(document.querySelector('.modal .btn.primary')).backgroundColor"
    before = await pg.evaluate(accent)
    await pg.click('.base-color[title=amber]'); await pg.wait_for_timeout(100)
    check(await pg.evaluate(accent) != before, 'app color changes the main button'); await app.shot('settings_amber')
    await pg.select_option('.base select', 'en'); await pg.wait_for_timeout(100)
    check('Settings' in await pg.locator('.modal-title').inner_text() and await pg.locator('.welcome .btn.primary').inner_text() == 'Open file…', 'language changes at once')
    await pg.click('.base .base-group:last-child button')
    check((await pg.evaluate('window.opened'))[-1].endswith('/JsonVisualizer/blob/main/LICENSE'), 'License opens its page')
    await pg.keyboard.press('Escape')
    back = "getComputedStyle(document.body).backgroundColor"
    before = await pg.evaluate(back)
    await pg.click('[title="Settings"]'); await pg.click('[data-kind=back] [title=plum]')
    check(await pg.evaluate(back) != before, 'the background color changes the window'); await app.shot('settings_plum')
    await pg.keyboard.press('Escape'); await update.click(); await app.shot('new_version')
    await pg.click('text=Skip this version')
    check(await update.count() == 0, 'a skipped version is not shown again')
    await pg.set_viewport_size({'width': 760, 'height': 480}); await pg.reload(); await pg.wait_for_timeout(400)
    check(await pg.evaluate('document.documentElement.scrollWidth <= innerWidth') and await pg.locator('.welcome .btn.primary').inner_text() == 'Open file…', 'settings survive a restart and the narrow window fits')
    check(len(asked) == 1, 'it does not ask again the same day')

SCENARIOS = [('settings', 'es', settings), ('edit_and_save', 'es', edit_and_save), ('layers_and_binary', 'en', layers_and_binary), ('broken_file', 'es', broken_file), ('encrypted_save', 'en', encrypted_save), ('binary_formats', 'es', binary_formats), ('binarywriter_schema', 'es', binarywriter_schema), ('signed_save', 'es', signed_save), ('other_ciphers', 'en', other_ciphers)]

# ---------------- runner ----------------

def server_up():
    with socket.socket() as s: return s.connect_ex(('localhost', 1420)) == 0

async def main():
    args = sys.argv[1:]
    todo = SCENARIOS + ([('big_file', 'es', big_file)] if '--big' in args else [])
    if '--only' in args: todo = [s for s in todo if s[0] == args[args.index('--only') + 1]]
    dev = None
    if not server_up():
        dev = subprocess.Popen(['npm', 'run', 'dev'], cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        for _ in range(60):
            if server_up(): break
            time.sleep(0.5)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
            for name, lang, fn in todo:
                print(f'\n=== {name}')
                ctx = await b.new_context(viewport={'width': 1400, 'height': 860}, accept_downloads=True)
                app = App(await ctx.new_page(), lang)
                try: await fn(app)
                except Exception as e: check(False, f'{name} crashed: {e}')
                check(not app.errors, f'{name}: no page errors {app.errors[:3] if app.errors else ""}')
                await ctx.close()
            await b.close()
    finally:
        if dev: dev.terminate()
    print(f'\n{len(failures)} FAILED' if failures else '\nALL OK', f'(screenshots in {SHOTS})')
    sys.exit(1 if failures else 0)

asyncio.run(main())
