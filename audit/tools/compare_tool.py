"""Compare a FEHB Finder data.json against OPM Plan Comparison Tool snapshots
(and the independent PUF reference) for every ZIP that has a snapshot.

Usage:
    python -I compare_tool.py <data.json> <snapshot_dir> <reference_puf.json> <out.json>

Reports, per ZIP:
  * false positives: enrollment codes FEHB Finder shows that OPM's tool does not
  * false negatives: enrollment codes OPM's tool shows that FEHB Finder does not
And, per enrollment code seen in the tool, value mismatches for employee/government
premium, deductible, out-of-pocket maximum and HSA/HRA pass-through.
"""
import glob
import json
import os
import sys
from collections import Counter, defaultdict

data_path, snap_dir, ref_path, out_path = sys.argv[1:5]
data = json.load(open(data_path))
ref = json.load(open(ref_path))['2027']
latest = max(data['years'])

by_key = defaultdict(list)
for p in data['plans']:
    by_key[(p['plan_code'], p['option'])].append(p)


def site_codes(z, include_partial=False):
    """Enrollment codes FEHB Finder would display for ZIP z (any enrollment type).

    Entries flagged 'partial' (offered in only part of the ZIP) are excluded unless
    include_partial is True.
    """
    if z not in data['zip_index']:
        return None
    out = {}
    for entry in data['plan_sets'][data['zip_index'][z]]:
        pc, opt = entry[0], entry[1]
        if len(entry) > 2 and entry[2] == 'partial' and not include_partial:
            continue
        for p in by_key[(pc, opt)]:
            if p.get(f'emp_{latest}') is not None:
                out[p['enrollment_code']] = p
    return out


def num(v):
    if v is None:
        return None
    s = str(v).strip().replace('$', '').replace(',', '')
    if s == '' or s.upper() in ('N/A',):
        return s.upper() or ''
    try:
        return float(s)
    except ValueError:
        return s


results = {'zips': {}, 'value_mismatches': [], 'summary': {}}
tool_values = {}
fp_total = fn_total = 0
zips_checked = 0
not_found = []
for path in sorted(glob.glob(os.path.join(snap_dir, '*.json'))):
    snap = json.load(open(path))
    z = snap['zip']
    tool = {}
    for pl in snap['plans']:
        for cov, e in pl['enrollments'].items():
            tool[e['enrollment_code']] = (pl, cov, e)
            tool_values.setdefault(e['enrollment_code'], (z, pl, cov, e))
    site = site_codes(z)
    rec = {'tool_count': len(tool), 'tool_status': snap['status']}
    if site is None:
        rec['site'] = 'ZIP not found'
        not_found.append(z)
        rec['false_negatives'] = sorted(tool)
        fn_total += len(tool)
    else:
        site_all = site_codes(z, include_partial=True)
        rec['site_count'] = len(site)
        rec['false_positives'] = sorted(set(site) - set(tool))
        # Not shown at all (a plan shown as 'partial' is still visible to the user).
        rec['false_negatives'] = sorted(set(tool) - set(site_all))
        rec['partial_in_tool'] = sorted((set(site_all) - set(site)) & set(tool))
        rec['partial_not_in_tool'] = sorted((set(site_all) - set(site)) - set(tool))
        fp_total += len(rec['false_positives'])
        fn_total += len(rec['false_negatives'])
    zips_checked += 1
    results['zips'][z] = rec

site_by_code = {p['enrollment_code']: p for p in data['plans']}
fields = Counter()
for ec, (z, pl, cov, e) in sorted(tool_values.items()):
    r = ref.get(ec, {})
    s = site_by_code.get(ec, {})
    costs = e['costs']
    checks = {
        'emp': (e['employee'], r.get('emp'), s.get(f'emp_{latest}')),
        'total': (round((e['employee'] or 0) + (e['government'] or 0), 2), r.get('total'), s.get(f'total_{latest}')),
        'ded': (num((costs.get('Calendar Year Deductible') or {}).get('value')), r.get('ded'), s.get(f'ded_{latest}')),
        'oopm': (num((costs.get('Catastrophic Limit') or {}).get('value')), r.get('oopm'), s.get(f'oopm_{latest}')),
        'hsa': (num((costs.get('Premium Pass Through HSA/HRA Contribution') or {}).get('value')), r.get('hsa'), s.get(f'hsa_{latest}')),
    }
    for f, (tv, pv, sv) in checks.items():
        fields[f] += 1
        # tool value 'N/A' or '' means no value; compare numerically otherwise
        tnum = tv if isinstance(tv, float) else None
        rec = {'enrollment_code': ec, 'field': f, 'tool': tv, 'puf': pv, 'site': sv, 'zip_seen': z}
        issues = []
        if tnum is not None and pv is not None and abs(tnum - pv) > 0.005:
            issues.append('tool!=puf')
        if tnum is not None and sv is not None and abs(tnum - sv) > 0.005:
            issues.append('tool!=site')
        if tnum is None and isinstance(sv, (int, float)) and sv != 0 and f != 'hsa':
            issues.append('tool-blank-site-has-value')
        if tnum is not None and sv is None:
            issues.append('site-missing')
        if issues:
            rec['issues'] = issues
            results['value_mismatches'].append(rec)

results['summary'] = {
    'zips_checked': zips_checked,
    'zips_not_found_on_site': not_found,
    'false_positive_codes_total': fp_total,
    'false_negative_codes_total': fn_total,
    'zips_with_false_positives': sorted(z for z, r in results['zips'].items() if r.get('false_positives')),
    'zips_with_false_negatives': sorted(z for z, r in results['zips'].items() if r.get('false_negatives')),
    'partial_codes_tool_shows': sum(len(r.get('partial_in_tool', [])) for r in results['zips'].values()),
    'partial_codes_tool_omits': sum(len(r.get('partial_not_in_tool', [])) for r in results['zips'].values()),
    'enrollment_codes_seen_in_tool': len(tool_values),
    'value_checks': dict(fields),
    'value_mismatch_count': len(results['value_mismatches']),
}
json.dump(results, open(out_path, 'w'), indent=1)
print(json.dumps(results['summary'], indent=1))
