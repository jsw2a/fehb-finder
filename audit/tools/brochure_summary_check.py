"""Option-specific cross-check of 2027 deductible, out-of-pocket maximum and HSA/HRA
amounts against each official 2027 brochure's "Summary of Benefits" section.

Why: the OPM PUF spreadsheets and the OPM comparison tool share one data feed, so
agreement between them is not independent confirmation. The brochure is the plan's
official statement of benefits.

Method (deliberately conservative):
  1. Split brochure text (pdftotext -layout) into "Summary of Benefits for ..." sections
     (the real summary pages, not the table-of-contents lines).
  2. Match each enrollment code to exactly one section using the option label from
     OPM's 2027 state plan pages / plan key and the plan's region/carrier words.
     If no single section matches, the code is reported 'not-auto-verified'.
  3. Within the matched section collect every dollar amount on lines near
     'deductible' / 'catastrophic|out-of-pocket' / 'HSA|HRA|pass through|fund'.
  4. A value is 'match' when the expected amount is present, 'MISMATCH' when the section
     has amounts for that field but not the expected one, 'no-amounts' otherwise.
'MISMATCH' rows are leads for manual review, not automatic corrections.

Usage:
    python -I brochure_summary_check.py <reference_puf.json> <brochure_verification.json>
        <opm_state_pages.json> <brochure_text_dir> <data.json> <out.json>
"""
import json
import os
import re
import sys

ref_path, bv_path, sp_path, txt_dir, data_path, out_path = sys.argv[1:7]
ref = json.load(open(ref_path))['2027']
bv = json.load(open(bv_path))
sp = json.load(open(sp_path))
data = json.load(open(data_path))
site = {p['enrollment_code']: p for p in data['plans'] if p.get('emp_2027') is not None}
code_to_broch = {c: b for b, v in bv.items() for c in v['codes']}
sp_opt = {}
for st in sp['states'].values():
    for r in st['rows']:
        for c in r['enrollment_codes']:
            sp_opt[c] = r['option']

HEAD = re.compile(r'Summary of Benefits for (.*?20\d\d)')
AMT = re.compile(r'\$\s?([0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)(?:\.[0-9]{2})?')
KEYS = {
    'ded': re.compile(r'deductible', re.I),
    'oopm': re.compile(r'catastroph|out-of-pocket', re.I),
    'hsa': re.compile(r'pass[- ]?through|HSA|HRA|fund|credit', re.I),
}
STOP = {'the', 'of', 'for', 'option', 'plan', 'health', '2027', '-', 'and', 'a', 'inc', 'inc.', 'company'}


def sections(broch):
    lines = open(os.path.join(txt_dir, broch + '.txt'), encoding='utf-8', errors='replace').read().splitlines()
    heads = [(i, HEAD.search(l).group(1)) for i, l in enumerate(lines) if HEAD.search(l) and '....' not in l]
    out = []
    for n, (i, h) in enumerate(heads):
        end = heads[n + 1][0] if n + 1 < len(heads) else min(len(lines), i + 400)
        out.append({'heading': re.sub(r'\s+', ' ', h), 'lines': lines[i:end]})
    # The same heading can repeat (page headers); merge by heading text.
    merged = {}
    for s in out:
        merged.setdefault(s['heading'], []).extend(s['lines'])
    return [{'heading': h, 'lines': ls} for h, ls in merged.items()]


def words(s):
    return {w for w in re.findall(r"[a-z0-9']+", s.lower()) if w not in STOP}


def option_tokens(ec):
    r = ref[ec]
    labels = {sp_opt.get(ec, ''), r.get('option_name', '')}
    toks = set()
    for l in labels:
        toks |= words(l)
    return toks


def pick_section(ec, secs):
    if len(secs) == 1:
        return secs[0], 'single-section'
    toks = option_tokens(ec)
    region = words(ref[ec].get('plan_code_name', '')) | words(ref[ec].get('carrier', ''))
    scored = []
    for s in secs:
        hw = words(s['heading'])
        h = s['heading'].lower()
        opt_hit = toks & hw
        # 'High Option' must not match 'High Deductible Health Plan'
        if opt_hit == {'high'} and 'high deductible' in h:
            opt_hit = set()
        if 'hdhp' in toks and ('hdhp' in hw or 'high deductible' in h):
            opt_hit = opt_hit | {'hdhp'}
        if not opt_hit:
            continue
        scored.append((len(opt_hit), len(region & hw), s))
    if not scored:
        return None, 'no-option-match'
    scored.sort(key=lambda x: (-x[0], -x[1]))
    best = [x for x in scored if x[:2] == scored[0][:2]]
    if len(best) > 1:
        return None, 'ambiguous'
    return scored[0][2], 'matched'


def amounts(sec, field):
    found = set()
    ls = sec['lines']
    for i, l in enumerate(ls):
        if KEYS[field].search(l):
            for l2 in ls[max(0, i - 1):i + 4]:
                for m in AMT.finditer(l2):
                    found.add(float(m.group(1).replace(',', '')))
    return found


cache = {}
rows = []
for ec in sorted(ref):
    b = code_to_broch.get(ec)
    if b not in cache:
        cache[b] = sections(b) if b else []
    sec, how = pick_section(ec, cache[b]) if cache[b] else (None, 'no-summary-sections')
    for f in ('ded', 'oopm', 'hsa'):
        puf = ref[ec].get(f)
        sv = (site.get(ec) or {}).get(f'{f}_2027')
        rec = {'enrollment_code': ec, 'field': f, 'brochure': b, 'puf': puf, 'site': sv,
               'section': sec['heading'] if sec else None, 'section_match': how}
        if not sec:
            rec['status'] = 'not-auto-verified'
        elif not puf:
            rec['status'] = 'zero-or-blank-not-checked'
        else:
            am = amounts(sec, f)
            want = {puf, round(puf / 12, 2)} if f == 'hsa' else {puf}
            if want & am:
                rec['status'] = 'match'
            elif am:
                rec['status'] = 'MISMATCH'
                rec['brochure_amounts'] = sorted(am)
            else:
                rec['status'] = 'no-amounts'
        rows.append(rec)

summary = {}
for r in rows:
    summary.setdefault(r['field'], {}).setdefault(r['status'], 0)
    summary[r['field']][r['status']] += 1
json.dump({'summary': summary, 'rows': rows}, open(out_path, 'w'), indent=1)
print(json.dumps(summary, indent=1))
