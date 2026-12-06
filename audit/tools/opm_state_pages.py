"""Fetch and parse OPM's official "2027 Plan Information for <State>" pages.

Each page lists, by section (Nationwide FFS open to all / Nationwide FFS open only
to specific groups / State-specific HMO, HDHP and CDHP plans), every plan option
with its enrollment codes and its official brochure PDF link.

Usage:
    python -I opm_state_pages.py <year> <out.json>
"""
import html
import json
import re
import sys
import time
import urllib.request

STATES = ('al ak az ar ca co ct de dc fl ga gu hi id il in ia ks ky la me md ma mi mn ms mo mt ne nv nh nj '
          'nm ny nc nd mp oh ok or pw pa pr ri sc sd tn tx ut vt vi va wa wv wi wy').split()
BASE = 'https://www.opm.gov/healthcare-insurance/healthcare/plan-information/plans/{year}/state/{st}'


def text(s):
    return re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', ' ', s))).strip()


def parse(page):
    rows = []
    # Section headings are <h5 class="tableHeading"> followed by a table.
    parts = re.split(r'<h5 class="tableHeading">', page)
    for part in parts[1:]:
        heading = text(part[:part.find('</h5>')])
        tbody = part[part.find('<tbody'):part.find('</tbody>')]
        for tr in re.findall(r'<tr>(.*?)</tr>', tbody, flags=re.S):
            th = re.search(r'<th scope="row">(.*?)</th>', tr, flags=re.S)
            tds = re.findall(r'<td[^>]*>(.*?)</td>', tr, flags=re.S)
            if not th or len(tds) < 2:
                continue
            name = text(re.search(r'<div>(.*?)</div>', th.group(1), flags=re.S).group(1))
            pdf = re.search(r'href="([^"]*\.pdf)"', th.group(1))
            codes = [c.strip(' ;') for c in text(tds[1]).split(',') if c.strip(' ;')]
            rows.append({'section': heading, 'plan': name, 'option': text(tds[0]), 'enrollment_codes': codes,
                         'brochure_pdf': ('https://www.opm.gov' + pdf.group(1)) if pdf else None})
    return rows


if __name__ == '__main__':
    year, out = sys.argv[1], sys.argv[2]
    result = {'year': int(year), 'fetched': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()), 'states': {}}
    for st in STATES:
        url = BASE.format(year=year, st=st)
        req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0 (audit script)'})
        with urllib.request.urlopen(req, timeout=120) as r:
            page = r.read().decode('utf-8', errors='replace')
        rows = parse(page)
        result['states'][st] = {'url': url, 'rows': rows}
        print(st, len(rows), flush=True)
        time.sleep(0.5)
    with open(out, 'w') as f:
        json.dump(result, f, indent=1)
