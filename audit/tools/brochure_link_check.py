"""Check the brochure links the website shows (Dec 2026 frontend review).

1. Mapping: every 2027 plan record in fehb-compare/data.json links to the official 2027 OPM
   brochure for its RI number. The RI number is taken independently from OPM's 2027 plan key.
   That brochure must be marked verified in pipeline/inputs/brochures_2027.json, and the
   enrollment code must be one of the codes printed in it.
2. Destinations (optional, --online): each unique brochure URL is requested ONCE with a HEAD
   request (no PDF download). The size is compared with the previously verified copy, when one is
   given with --cache. If OPM refuses HEAD, the script asks for the first 1 KB only (Range request).

Usage (from the repository root):
    python audit/tools/brochure_link_check.py [--online] [--cache DIR] [--out audit/brochure_link_check.json]
"""
import argparse
import hashlib
import json
import os
import re
import subprocess
import sys
import time

import pandas as pd

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
BASE = 'https://www.opm.gov/healthcare-insurance/healthcare/plan-information/plans/pdf/2027/brochures/'
UA = 'Mozilla/5.0 (FEHB Finder link check)'


def plan_key_ri():
    src = json.load(open(os.path.join(ROOT, 'pipeline', 'sources.json')))
    path = next(f['path'] for f in src['opm_fehb_puf'] if f['year'] == 2027 and f['kind'] == 'plan_key')
    pk = pd.read_excel(os.path.join(ROOT, path), dtype=str)
    out = {}
    for _, r in pk.iterrows():
        # OPM writes most as "RI 73-881" but some as "RI-73 899"
        ri = re.sub(r'^RI[\s-]*', '', str(r['Brochure Number']).strip()).strip().replace(' ', '-')
        out[str(r['Enrollment Code']).strip()] = ri
    return out


def check_mapping():
    data = json.load(open(os.path.join(ROOT, 'fehb-compare', 'data.json')))
    bro = json.load(open(os.path.join(ROOT, 'pipeline', 'inputs', 'brochures_2027.json')))['brochures']
    ri_of = plan_key_ri()
    problems, used = [], {}
    recs = [p for p in data['plans'] if p.get('emp_2027') is not None]
    for p in recs:
        ec = p['enrollment_code']
        ri = ri_of.get(ec)
        expected = BASE + ri + '.pdf' if ri else None
        b = bro.get(ri, {})
        checks = {
            'in_2027_plan_key': ri is not None,
            'url_matches_plan_key_ri': p.get('brochure_url') == expected,
            'brochure_field_matches': p.get('brochure') == ri,
            'brochure_verified': b.get('status') == 'verified',
            'code_printed_in_brochure': ec in b.get('codes', []),
            'year_2027': p.get('brochure_year') == 2027 and p.get('brochure_status') == 'verified',
        }
        if not all(checks.values()):
            problems.append({'enrollment_code': ec, 'plan': p['plan_name'], 'url': p.get('brochure_url'),
                             'failed': [k for k, v in checks.items() if not v]})
        used.setdefault(p.get('brochure_url'), []).append(ec)
    # every code a brochure lists should be a 2027 record that links to it
    reverse = []
    for ri, b in bro.items():
        for ec in b.get('codes', []):
            if ec not in {p['enrollment_code'] for p in recs if p.get('brochure') == ri}:
                reverse.append({'brochure': ri, 'code_without_record': ec})
    # records whose link is not a 2027 OPM brochure
    non_2027 = [p['enrollment_code'] for p in data['plans']
                if p.get('brochure_url') and '/2027/brochures/' not in p['brochure_url']]
    return {
        'records_checked': len(recs),
        'unique_urls': len(used),
        'records_per_url': {u: len(c) for u, c in sorted(used.items())},
        'shared_brochures': {u.rsplit('/', 1)[-1]: sorted(c) for u, c in used.items() if len(set(c)) > 3},
        'problems': problems,
        'brochure_codes_without_record': reverse,
        'links_not_to_2027_brochure': non_2027,
    }, sorted(u for u in used if u)


def head(url):
    """One HEAD request. Returns status, headers, and whether the response came from OPM or the proxy."""
    r = subprocess.run(['curl', '-sS', '-I', '-L', '--max-time', '30', '-A', UA, url],
                       capture_output=True, text=True)
    # drop the sandbox proxy's "200 Connection established" block: it is not a response from OPM
    blocks = [b for b in r.stdout.replace('\r', '').split('\n\n')
              if b.strip() and 'connection established' not in b.split('\n')[0].lower()]
    if not blocks:
        return {'error': (r.stderr or 'no response').strip()[:200]}
    lines = blocks[-1].split('\n')
    status = int(lines[0].split()[1])
    h = {k.strip().lower(): v.strip() for k, v in (l.split(':', 1) for l in lines[1:] if ':' in l)}
    return {'status': status, 'content_type': h.get('content-type'), 'content_length': h.get('content-length'),
            'last_modified': h.get('last-modified'), 'redirects': len(blocks) - 1}


def first_kb(url):
    r = subprocess.run(['curl', '-sS', '-L', '--max-time', '30', '-A', UA, '-r', '0-1023', '-o', '-', url],
                       capture_output=True)
    return r.stdout[:5]


def check_destinations(urls, cache, delay):
    bro = json.load(open(os.path.join(ROOT, 'pipeline', 'inputs', 'brochures_2027.json')))['brochures']
    out = []
    for i, url in enumerate(urls):
        ri = url.rsplit('/', 1)[-1][:-4]
        res = {'url': url, 'ri': ri}
        res.update(head(url))
        if res.get('status') in (403, 405, 501) or 'error' in res:
            res['range_probe_pdf_magic'] = first_kb(url) == b'%PDF-'
        if cache:
            f = os.path.join(cache, ri + '.pdf')
            if os.path.exists(f):
                blob = open(f, 'rb').read()
                res['cached_sha256_matches_verified'] = hashlib.sha256(blob).hexdigest() == bro[ri]['sha256']
                res['size_matches_verified_copy'] = (res.get('content_length') == str(len(blob)))
        ok = res.get('status') == 200 and (res.get('content_type') or '').startswith('application/pdf')
        res['verdict'] = ('ok' if ok and res.get('size_matches_verified_copy', True) else
                          'ok, size differs from verified copy' if ok else
                          'blocked or unreachable from this sandbox' if 'error' in res else 'broken')
        out.append(res)
        if i < len(urls) - 1:
            time.sleep(delay)
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--online', action='store_true')
    ap.add_argument('--cache')
    ap.add_argument('--delay', type=float, default=1.0)
    ap.add_argument('--out', default=os.path.join(ROOT, 'audit', 'brochure_link_check.json'))
    a = ap.parse_args()
    mapping, urls = check_mapping()
    result = {'mapping': mapping}
    if not a.online and os.path.exists(a.out):  # keep the last online results; don't re-request
        prev = json.load(open(a.out))
        for k in ('destinations', 'destination_summary', 'destinations_note'):
            if k in prev:
                result[k] = prev[k]
    if a.online:
        result['destinations'] = check_destinations(urls, a.cache, a.delay)
        result['destination_summary'] = {}
        for d in result['destinations']:
            result['destination_summary'][d['verdict']] = result['destination_summary'].get(d['verdict'], 0) + 1
    json.dump(result, open(a.out, 'w'), indent=1)
    print(json.dumps({'records_checked': mapping['records_checked'], 'unique_urls': mapping['unique_urls'],
                      'mapping_problems': len(mapping['problems']),
                      'brochure_codes_without_record': len(mapping['brochure_codes_without_record']),
                      'links_not_to_2027_brochure': len(mapping['links_not_to_2027_brochure']),
                      'destinations': result.get('destination_summary')}, indent=1))
    if result.get('destinations'):
        bad = [d for d in result['destinations'] if d['verdict'] != 'ok']
        for d in bad:
            print('  ', d['ri'], d['verdict'], d.get('status'), d.get('error', ''))
    return 0 if not mapping['problems'] else 1


if __name__ == '__main__':
    sys.exit(main())
