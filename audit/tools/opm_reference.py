"""Independent reference parser for official OPM FEHB Public Use Files.

This is deliberately separate from the production pipeline (pipeline/) so the
audit does not grade the pipeline with its own code. It reads the official
spreadsheets directly and produces one record per enrollment code per year.

Usage:
    python -I opm_reference.py <opm_dir> <out.json>

<opm_dir> must contain the year folders written by pipeline/fetch_opm.py
(or any folder containing the official files under their OPM filenames).
"""
import glob
import json
import os
import re
import sys

import pandas as pd

ENROLL_TYPES = ('Self', 'Self Plus One', 'Self & Family')


def clean(v):
    if v is None or (isinstance(v, float) and pd.isna(v)):
        return ''
    return re.sub(r'\s+', ' ', str(v)).strip()


def money(v):
    """Parse an OPM dollar cell. Returns float, 0.0 for explicit none/N/A, None if blank/unparseable."""
    s = clean(v)
    if s == '':
        return None
    low = s.lower()
    if low in ('not applicable', 'n/a', 'na', 'none', 'no deductible'):
        return 0.0
    s2 = s.replace('$', '').replace(',', '')
    try:
        return float(s2)
    except ValueError:
        return None


def find(opm_dir, year, kind):
    pats = {
        'rates': ['*fehb-rates*', '*fehb_rates*'],
        'benefits': ['*plan-benefits*'],
        'plan_key': ['*plan-key*'],
        'payroll': ['*payroll*'],
    }[kind]
    hits = []
    for p in pats:
        hits += glob.glob(os.path.join(opm_dir, str(year), p))
    hits = sorted(set(h for h in hits if h.endswith('.xlsx') and 'pshb' not in h.lower() and 'fedvip' not in h.lower()))
    if len(hits) != 1:
        raise FileNotFoundError(f'{year} {kind}: expected 1 file, found {hits}')
    return hits[0]


def read_rates(path, year):
    d = pd.read_excel(path, dtype=str)
    d.columns = [clean(c) for c in d.columns]
    freq_col = [c for c in d.columns if c.replace(' ', '').lower() == 'biweekly/monthly'][0]
    # Column 2 is the enrollment suffix in every year (header label varies).
    suffix_col = d.columns[1]
    et_col = 'Enrollment Type2' if 'Enrollment Type2' in d.columns else 'Enrollment Type'
    active = {
        2024: 'All Active Federal Employees (including Postal)',
        2025: 'Active Federal Employees',
    }.get(year, 'NP Active')
    sel = d[(d['Rate Type'].map(clean) == active) & (d[freq_col].map(clean) == 'Biweekly')]
    out = {}
    for _, r in sel.iterrows():
        ec = clean(r['Plan Code']) + clean(r[suffix_col])
        emp = float(clean(r['Employee Pays']).replace(',', ''))
        gov = float(clean(r['Government Pays']).replace(',', ''))
        if ec in out:
            raise ValueError(f'duplicate rate for {ec} {year}')
        out[ec] = {'emp': round(emp, 2), 'gov': round(gov, 2), 'total': round(emp + gov, 2),
                   'rates_enrollment_type': clean(r[et_col]),
                   'rates_option': clean(r['Plan Code Option Type']),
                   'rates_plan_name': clean(r['Plan Code Name'])}
    return out


def read_plan_key(path, year):
    d = pd.read_excel(path, dtype=str)
    d.columns = [clean(c) for c in d.columns]
    out = {}
    for _, r in d.iterrows():
        ec = clean(r['Enrollment Code'])
        if not ec:
            continue
        rec = {
            'plan_code': clean(r['Plan Code']),
            'plan_code_name': clean(r['Plan Code Name']),
            'carrier': clean(r.get('Carrier Name', '')),
            'option_name': clean(r.get('Plan Option Name', '')),
            'option_type': clean(r.get('Plan Option Type', r.get('Plan Code Option Type', ''))),
            'enrollment_type': clean(r['Enrollment Type']),
            'network_type': clean(r['Network Type']),
            'brochure': clean(r['Brochure Number']).replace('RI ', ''),
            'brochure_name': clean(r.get('Brochure Name', '')),
        }
        if ec in out:
            # 2024/2025 plan keys repeat each code per state; fields must agree.
            prev = out[ec]
            for k in ('plan_code', 'enrollment_type', 'network_type', 'option_type'):
                if prev[k] != rec[k]:
                    prev.setdefault('conflicts', []).append((k, prev[k], rec[k]))
            continue
        out[ec] = rec
    return out


def read_benefits(path, year):
    d = pd.read_excel(path, dtype=str)
    d.columns = [clean(c) for c in d.columns]
    out = {}
    if 'In-network/out-of-network' in d.columns:  # 2026+
        d = d[d['In-network/out-of-network'].map(clean) == 'In-network']
        for _, r in d.iterrows():
            key = (clean(r['Plan Code']), clean(r['Plan Option Name']).lower())
            rec = {'benefit_option_type': clean(r['Plan Option Type']),
                   'account_type': clean(r['Type of account'])}
            for et, lab in (('Self', 'Self'), ('Self Plus One', 'Self Plus One'), ('Self & Family', 'Self & Family')):
                rec[et] = {
                    'ded': money(r[f'Annual deductible ({lab})']),
                    'net_ded': money(r[f'Net deductible ({lab})']),
                    'oopm': money(r[f'Annual out-of-pocket maximum ({lab})']),
                    'hsa': money(r[f'Medical account contribution ({lab})']),
                    'raw': {k: clean(r[k]) for k in (f'Annual deductible ({lab})', f'Annual out-of-pocket maximum ({lab})', f'Medical account contribution ({lab})')},
                }
            if key in out:
                raise ValueError(f'duplicate benefits row {key} {year}')
            out[key] = rec
    else:  # 2024/2025
        d = d[d['Network Type'].map(clean) == 'In-Network 1']
        for _, r in d.iterrows():
            key = (clean(r['Plan Code']), clean(r['Plan Code Option']).lower())
            rec = {'account_type': clean(r.get('Services & Benefits - Type of Account', ''))}
            for et in ENROLL_TYPES:
                rec[et] = {
                    'ded': money(r[f'Calendar Year Deductible {et}']),
                    'oopm': money(r[f'Catastrophic Limit {et}']),
                    'hsa': money(r[f'Premium Pass Through HSA/HRA Contribution {et}']),
                    'raw': {k: clean(r[k]) for k in (f'Calendar Year Deductible {et}', f'Catastrophic Limit {et}', f'Premium Pass Through HSA/HRA Contribution {et}')},
                }
            if key in out:
                raise ValueError(f'duplicate benefits row {key} {year}')
            out[key] = rec
    return out


def read_payroll(path):
    d = pd.read_excel(path, dtype=str)
    return {clean(r['Enrl_Code']): {'emp': float(r['Emp_Pays']), 'gov': float(r['Gov_Pays'])} for _, r in d.iterrows()}


def build(opm_dir, years):
    ref = {}
    for y in years:
        rates = read_rates(find(opm_dir, y, 'rates'), y)
        pk = read_plan_key(find(opm_dir, y, 'plan_key'), y)
        ben = read_benefits(find(opm_dir, y, 'benefits'), y)
        try:
            payroll = read_payroll(find(opm_dir, y, 'payroll'))
        except FileNotFoundError:
            payroll = {}
        recs = {}
        for ec in sorted(set(rates) | set(pk)):
            r = {'enrollment_code': ec, 'in_rates': ec in rates, 'in_plan_key': ec in pk}
            r.update(pk.get(ec, {}))
            r.update(rates.get(ec, {}))
            if ec in payroll:
                r['payroll_emp'] = payroll[ec]['emp']
                r['payroll_gov'] = payroll[ec]['gov']
            # Benefits join: 2026+ by plan option name, 2024/2025 by option type.
            opt_key = (r.get('option_name') or r.get('option_type') or '').lower()
            b = ben.get((r.get('plan_code', ''), opt_key))
            r['benefits_found'] = b is not None
            if b and r.get('enrollment_type') in ENROLL_TYPES:
                eb = b[r['enrollment_type']]
                r.update({'ded': eb['ded'], 'oopm': eb['oopm'], 'hsa': eb['hsa'],
                          'net_ded': eb.get('net_ded'), 'benefits_raw': eb['raw'],
                          'account_type': b['account_type']})
            recs[ec] = r
        ref[str(y)] = recs
    return ref


if __name__ == '__main__':
    opm_dir, out = sys.argv[1], sys.argv[2]
    years = [int(y) for y in (sys.argv[3].split(',') if len(sys.argv) > 3 else ['2024', '2025', '2026', '2027'])]
    ref = build(opm_dir, years)
    with open(out, 'w') as f:
        json.dump(ref, f, indent=1, sort_keys=True)
    for y, recs in ref.items():
        print(y, len(recs), 'codes;', sum(r['in_rates'] for r in recs.values()), 'with rates;',
              sum(r['benefits_found'] for r in recs.values()), 'with benefits')
