"""Query the official OPM FEHB Plan Comparison Tool for a list of ZIP codes and save
a compact, structured snapshot of every plan it returns.

Each query asks for: Active Federal Employee (empType=a), Biweekly (payPeriod=c),
IncludeNationwide=True. One query returns Self, Self Plus One and Self & Family.

Usage:
    python -I opm_tool_fetch.py <out_dir> ZIP [ZIP ...]

Writes <out_dir>/<ZIP>.json (one per ZIP). Existing files are skipped so the
run can be resumed. Requests are sequential with a pause to be polite to OPM.
"""
import json
import os
import sys
import time
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from opm_tool_extract import extract_carriers  # noqa: E402

URL = ('https://www.opm.gov/healthcare-insurance/healthcare/plan-information/compare-plans/'
       'fehb/Plans?ZipCode={zip}&IncludeNationwide=True&empType=a&payPeriod=c')
VALID_TIERS = ['in-network', 'ppo', 'hmo', 'in-network 1']  # same order the OPM page uses


def pick_tier(plan):
    tiers = plan.get('Tiers') or {}
    for want in VALID_TIERS:
        for name, t in tiers.items():
            if name.strip().lower() == want and t.get('HasBenefits'):
                return name, t
    return None, None


def compact(carriers):
    out = []
    for c in carriers:
        cf = {}
        for f in c.get('CustomFields') or []:
            fname = next((a['value'] for a in f.get('attributes', []) if a['key'] == 'fieldname'), None)
            if fname:
                cf[fname] = f.get('value')
        for p in c.get('Plans', []):
            tier_name, tier = pick_tier(p)
            rec = {
                'plan_code': c.get('Code'),
                'carrier_name': c.get('Name'),
                'carrier_plan_type': c.get('PlanType'),
                'is_open': c.get('IsOpen'),
                'carrier_brochure_number': c.get('BrochureNumber'),
                'brochure_url_field': cf.get('Brochure Url'),
                'option_name': p.get('Name'),
                'brochure_is_published': p.get('BrochureIsPublished'),
                'tier_used': tier_name,
                'account_type': (((tier or {}).get('Benefits') or {}).get('Type of Account') or {}).get('Value'),
                'enrollments': {},
            }
            for cov, et in (p.get('EnrollmentTypes') or {}).items():
                rate = et.get('Rate') or {}
                costs = {}
                if tier:
                    tet = (tier.get('EnrollmentTypes') or {}).get(cov) or {}
                    for k, v in (tet.get('PlanCosts') or {}).items():
                        costs[k] = {'value': v.get('Value'), 'numeric': v.get('NumericValue')}
                rec['enrollments'][cov] = {
                    'enrollment_code': (c.get('Code') or '') + (et.get('EnrollmentCode') or ''),
                    'employee': rate.get('Employee'),
                    'government': rate.get('Government'),
                    'costs': costs,
                }
            out.append(rec)
    return out


def fetch(zipcode):
    req = urllib.request.Request(URL.format(zip=zipcode), headers={'User-Agent': 'Mozilla/5.0 (audit script)'})
    with urllib.request.urlopen(req, timeout=120) as r:
        return r.read().decode('utf-8', errors='replace')


if __name__ == '__main__':
    out_dir = sys.argv[1]
    os.makedirs(out_dir, exist_ok=True)
    for z in sys.argv[2:]:
        path = os.path.join(out_dir, f'{z}.json')
        if os.path.exists(path):
            continue
        for attempt in range(4):
            try:
                html = fetch(z)
                break
            except Exception as e:  # network hiccup: back off and retry
                print(z, 'retry', attempt, e, flush=True)
                time.sleep(5 * (attempt + 1))
        else:
            print(z, 'FAILED', flush=True)
            continue
        try:
            plans = compact(extract_carriers(html))
            status = 'ok'
        except ValueError as e:
            plans, status = [], f'no-data: {e}'
        with open(path, 'w') as f:
            json.dump({'zip': z, 'status': status, 'fetched': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()),
                       'url': URL.format(zip=z), 'plans': plans}, f, indent=1)
        print(z, status, len(plans), flush=True)
        time.sleep(1.0)
