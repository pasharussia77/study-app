# Browser test of the student page (class/), in the app's mock mode. Run after `npm run build`:  python3 tests/class_e2e.py
import datetime, json, subprocess, sys, time, urllib.request
from playwright.sync_api import sync_playwright

PORT = 4176
BASE = f'http://localhost:{PORT}/class/?mock=1'
passed = failed = 0
def ok(cond, name):
    global passed, failed
    if cond: passed += 1
    else: failed += 1; print('FAIL:', name)

today = datetime.date.today()
iso = lambda d: d.isoformat()
BANK = ['loaning', 'lower', 'Northerners', 'secretary of the treasury', 'Southerners']
MC = ['Asahel Nettleton', 'biblical faith', 'Charles Finney', 'Harvard', 'rationalism', 'Second Great Awakening', 'Timothy Dwight', 'transcendentalism', 'Yale']
DECK = [
    {'key': 'k1', 'type': 'tf', 'prompt': 'The Constitution required another vote when neither candidate received a minority of the votes.', 'answer': 'False', 'choices': ['True', 'False'], 'correction': 'majority', 'underlined': 'minority', 'number': 2},
    {'key': 'k2', 'type': 'tf', 'prompt': 'John Quincy Adams served as the sixth president.', 'answer': 'True', 'choices': ['True', 'False'], 'correction': '', 'underlined': 'sixth', 'number': 3},
    {'key': 'k3', 'type': 'qa', 'prompt': 'Jackson’s high tariffs caused _____ to pay more.', 'answer': 'Southerners', 'bank': BANK, 'number': 10},
    {'key': 'k4', 'type': 'qa', 'prompt': 'Who was the seventh president?', 'answer': 'Andrew Jackson', 'number': 11},
    {'key': 'k5', 'type': 'mc', 'prompt': 'What did true believers pray for America to turn back to?', 'answer': 'biblical faith', 'choices': MC, 'number': 28},
    {'key': 'k6', 'type': 'term', 'prompt': 'tariff', 'term': 'tariff', 'definition': 'a tax on imported goods', 'answer': 'a tax on imported goods', 'number': None},
]
LINES = [{'key': 'l1', 'type': 'term', 'prompt': 'x', 'text': 'Andrew Jackson was the seventh president of the United States.'}]
def proj(i, name, date, archived=False, deck=DECK, lines=LINES):
    return {'id': 'p' + str(i), 'name': name, 'testDate': date, 'archived': archived, 'updatedAt': 1, 'deck': deck, 'lines': lines, 'kind': 'questions'}
SEED = {'n': 1, 'classes': {'abcde-fgh01': {'code': 'abcde-fgh01', 'name': 'Mrs. Russia’s 5th grade'}}, 'projects': {'abcde-fgh01': {
    'p1': proj(1, 'Chapter 5', ''),
    'p2': proj(2, 'Chapter 6', iso(today + datetime.timedelta(days=10)), lines=[]),
    'p3': proj(3, 'Chapter 7', iso(today + datetime.timedelta(days=3))),
    'p4': proj(4, 'Chapter 4', iso(today - datetime.timedelta(days=5))),
    'p5': proj(5, 'Hidden archived', iso(today + datetime.timedelta(days=1)), archived=True),
}}}

server = subprocess.Popen(['npx', 'vite', 'preview', '--port', str(PORT), '--strictPort'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
try:
    for _ in range(40):
        try: urllib.request.urlopen(BASE); break
        except Exception: time.sleep(0.25)
    with sync_playwright() as p:
        b = p.chromium.launch()
        ctx = b.new_context(viewport={'width': 384, 'height': 854})
        ctx.add_init_script('window.__classMock = ' + json.dumps(SEED) + ';')
        pg = ctx.new_page()
        errors, requests = [], []
        pg.on('pageerror', lambda e: errors.append(str(e)))
        pg.on('request', lambda r: requests.append(r.url))
        text = lambda: pg.inner_text('body')
        btn = lambda n: pg.get_by_role('button', name=n, exact=True)

        # No code, wrong code
        pg.goto(BASE); pg.wait_for_timeout(300)
        ok('Ask your teacher for the link' in text(), 'no code: ask your teacher')
        ok(pg.locator('a').count() == 0, 'no code: no links at all')
        pg.goto('about:blank'); pg.goto(BASE + '#zzzzz-zzzzz'); pg.wait_for_timeout(400)
        ok('doesn’t work' in text(), 'wrong code: link does not work')

        # The class screen
        pg.goto('about:blank'); pg.goto(BASE + '#abcde-fgh01'); pg.get_by_test_id('cls-title').wait_for()
        ok('5th grade' in pg.inner_text('[data-testid=cls-title]'), 'class name shown')
        names = [t.split('\n')[0] for t in pg.locator('[data-testid=cls-project]').all_inner_texts()]
        ok(names == ['Chapter 7', 'Chapter 6', 'Chapter 5', 'Chapter 4'], 'order: nearest test first, undated, then passed (' + str(names) + ')')
        days = pg.locator('[data-testid=cls-days]').all_inner_texts()
        ok(days == ['3 days left', '10 days left', 'Test date passed'], 'days labels (' + str(days) + ')')
        ok('Hidden archived' not in text(), 'archived project hidden')
        first = pg.locator('[data-testid=cls-project]').first
        ok(first.get_by_test_id('cls-missed').count() == 1, 'What’s Missed? shown when the project has lines')
        ok(pg.locator('[data-testid=cls-project]').nth(1).get_by_test_id('cls-missed').count() == 0, 'What’s Missed? hidden when no lines')
        ok(pg.locator('a').count() == 0 and 'Voice' not in text() and 'photo' not in text().lower(), 'no links, voice or photos')

        # Flashcards: definition first for words, All cards by default
        first.get_by_test_id('cls-flash').click(); pg.wait_for_timeout(300)
        ok('Flashcards' in text(), 'flashcards setup opens')
        btn('Start').click(); pg.wait_for_timeout(300)
        seen_def = False
        for _ in range(8):
            if 'a tax on imported goods' in pg.locator('.face-front').inner_text(): seen_def = True; break
            btn('Got it').click(); pg.wait_for_timeout(250)
        ok(seen_def, 'flashcards: a word card shows the definition first')
        pg.go_back(); pg.wait_for_timeout(300); pg.go_back(); pg.wait_for_timeout(300)

        # Written quiz: no Choosing/Typing switch; type only where needed
        pg.locator('[data-testid=cls-project]').first.get_by_test_id('cls-quiz').click(); pg.wait_for_timeout(300)
        ok('Answer by' not in text() and 'Typing' not in text() and 'Choosing' not in text(), 'quiz: no Choosing/Typing switch')
        ok('Question shows' not in text(), 'quiz: no word/definition switch')
        btn('Start').click(); pg.wait_for_timeout(400)
        if pg.get_by_test_id('intro-ok').count(): pg.get_by_test_id('intro-ok').click()
        ok('1 / 6' in text() or '1/6' in text().replace(' ', ''), 'quiz: starts on all 6 cards')
        pg.get_by_role('button', name='False', exact=True).click(); pg.wait_for_timeout(300)
        ok(pg.get_by_test_id('fix-sheet').count() == 1, 'quiz: false statement asks for the correction')
        pg.get_by_label('Your answer').fill('Majority'); pg.get_by_test_id('fix-confirm').click(); pg.get_by_test_id('fix-check').click(); pg.get_by_test_id('fix-done').click()
        ok('Correct' in pg.inner_text('[data-testid=verdict]'), 'quiz: correction judged right')
        pg.get_by_test_id('next').click(); pg.wait_for_timeout(200)
        pg.get_by_role('button', name='True', exact=True).click(); pg.get_by_test_id('next').click(); pg.wait_for_timeout(300)
        ok(pg.locator('button.opt').count() == 5 and pg.locator('button.opt', has_text='Southerners').count() == 1, 'quiz: fill-in with a word box offers the whole box')
        pg.locator('button.opt', has_text='Southerners').click(); pg.get_by_test_id('next').click(); pg.wait_for_timeout(300)
        ok(pg.get_by_label('Your answer').count() == 1 and pg.locator('button.opt').count() == 0, 'quiz: plain question is typed (no borrowed choices)')
        pg.get_by_label('Your answer').fill('andrew jackson'); btn('Check').click(); pg.wait_for_timeout(200)
        ok('Correct' in pg.inner_text('[data-testid=verdict]'), 'quiz: typed answer judged without AI')
        pg.get_by_test_id('next').click(); pg.wait_for_timeout(300)
        ok(pg.locator('button.opt').count() == 9, 'quiz: multiple choice shows all nine')
        pg.locator('button.opt', has_text='biblical faith').click(); pg.get_by_test_id('next').click(); pg.wait_for_timeout(300)
        ok('a tax on imported goods' in pg.inner_text('[data-testid=question]') and pg.get_by_label('Your answer').count() == 1, 'quiz: a word is asked from its definition and typed')
        pg.get_by_label('Your answer').fill('tarif'); btn('Check').click(); pg.wait_for_timeout(200)
        ok('Correct' in pg.inner_text('[data-testid=verdict]'), 'quiz: a small typo is accepted')
        pg.get_by_test_id('next').click(); pg.wait_for_timeout(400)

        # Progress stays on this phone and survives a reload; Start over needs two taps
        pg.goto('about:blank'); pg.goto(BASE + '#abcde-fgh01'); pg.get_by_test_id('cls-title').wait_for()
        ok('6 of 6 covered' in pg.locator('[data-testid=cls-project]').first.inner_text(), 'progress is remembered after a reload')
        ok(pg.evaluate("Object.keys(localStorage).some(k => k.startsWith('cs:abcde-fgh01:p3'))"), 'progress key is in localStorage')
        pg.get_by_test_id('cls-reset').first.click()
        ok('Tap again' in pg.locator('[data-testid=cls-project]').first.inner_text() and '6 of 6' in pg.locator('[data-testid=cls-project]').first.inner_text(), 'start over: first tap only asks')
        pg.get_by_test_id('cls-reset').first.click(); pg.wait_for_timeout(200)
        ok('0 of 6 covered' in pg.locator('[data-testid=cls-project]').first.inner_text(), 'start over: second tap erases')

        # Study What's Missed
        pg.locator('[data-testid=cls-project]').first.get_by_test_id('cls-missed').click(); pg.wait_for_timeout(300)
        ok("What's Missed" in text() or 'What’s Missed' in text(), 'missed opens')

        ok(not any('firestore' in u or 'firebase' in u for u in requests), 'no Firebase traffic from the student page')
        ok(not any('class/admin' in u or '/chat' in u or '/vision' in u for u in requests), 'no admin or AI calls')
        ok(not errors, 'no page errors: ' + '; '.join(errors))
        b.close()
finally:
    server.terminate()
print(f'class e2e: {passed} passed, {failed} failed')
sys.exit(1 if failed else 0)
