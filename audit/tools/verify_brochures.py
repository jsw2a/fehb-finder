"""Verify official 2027 FEHB brochure PDFs by content, not by HTTP status.

For each brochure PDF linked from OPM's 2027 state pages, check that:
  * the file is a readable PDF,
  * the cover (page 1) names plan year 2027 and not an older year only,
  * the expected RI document number (e.g. "RI 73-879") appears on the cover,
  * the carrier/plan name appears in the first pages,
  * every enrollment code OPM assigns to the brochure appears in the brochure text.

Usage: python -I verify_brochures.py <pdf_dir> <state_pages.json> <reference_puf.json> <out.json>
"""
import json
import os
import re
import subprocess
import sys
import hashlib

pdf_dir, pages_path, ref_path, out_path = sys.argv[1:5]
pages = json.load(open(pages_path))
ref = json.load(open(ref_path))['2027']

by_pdf = {}
for st in pages['states'].values():
    for r in st['rows']:
        b = by_pdf.setdefault(r['brochure_pdf'], {'plans': set(), 'codes': set()})
        b['plans'].add(r['plan'])
        b['codes'].update(r['enrollment_codes'])


def pdftext(path, first=None, last=None):
    cmd = ['pdftotext', '-layout']
    if first:
        cmd += ['-f', str(first)]
    if last:
        cmd += ['-l', str(last)]
    cmd += [path, '-']
    return subprocess.run(cmd, capture_output=True, text=True, timeout=120).stdout


def norm(s):
    return re.sub(r'[^a-z0-9]', '', s.lower())


results = {}
for url, info in sorted(by_pdf.items()):
    num = os.path.basename(url)[:-4]
    path = os.path.join(pdf_dir, num + '.pdf')
    res = {'url': url, 'brochure_number': num, 'plans': sorted(info['plans']), 'codes': sorted(info['codes']), 'checks': {}}
    if not os.path.exists(path):
        res['status'] = 'missing-file'
        results[num] = res
        continue
    res['sha256'] = hashlib.sha256(open(path, 'rb').read()).hexdigest()
    cover = pdftext(path, 1, 1)
    front = pdftext(path, 1, 3)
    full = pdftext(path)
    years_on_cover = sorted(set(re.findall(r'\b(20[12]\d)\b', cover)))
    res['cover_years'] = years_on_cover
    res['checks']['readable'] = len(full) > 1000
    res['checks']['cover_says_2027'] = '2027' in years_on_cover
    ri = re.search(r'RI\s*(7\d)\s*-\s*(\d{3})', cover)
    res['cover_ri'] = f'{ri.group(1)}-{ri.group(2)}' if ri else None
    res['checks']['ri_matches'] = res['cover_ri'] == num
    # carrier name: any expected plan name (first two significant words) on the first pages
    fn = norm(front)
    res['checks']['carrier_named'] = any(norm(' '.join(p.split()[:2])) in fn for p in info['plans'])
    # enrollment codes appear in brochure as whole tokens
    missing = [c for c in sorted(info['codes']) if not re.search(r'(?<![A-Za-z0-9])' + re.escape(c) + r'(?![A-Za-z0-9])', full)]
    res['codes_missing_in_text'] = missing
    res['checks']['all_codes_in_text'] = not missing
    # expected brochure number per PUF plan key for these codes
    pk = {ref[c]['brochure'] for c in info['codes'] if c in ref}
    res['plan_key_brochure_numbers'] = sorted(pk)
    res['status'] = 'verified' if all(res['checks'].values()) else 'needs-review'
    results[num] = res

json.dump(results, open(out_path, 'w'), indent=1)
ok = sum(r['status'] == 'verified' for r in results.values())
print(f'{ok}/{len(results)} brochures verified')
for n, r in results.items():
    if r['status'] != 'verified':
        print(n, r['status'], {k: v for k, v in r['checks'].items() if not v}, 'cover_years', r.get('cover_years'), 'cover_ri', r.get('cover_ri'), 'missing', r.get('codes_missing_in_text'), r['plans'])
