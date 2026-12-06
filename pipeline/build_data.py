"""Build fehb-compare/data.json from official OPM FEHB Public Use Files.

Usage (from the repository root):

    python pipeline/build_data.py                       # years and target from sources.json
    python pipeline/build_data.py --target-year 2027 --years 2024,2025,2026,2027
    python pipeline/build_data.py --out /tmp/data.json  # write somewhere else

What it does, in order:
  1. Verifies the SHA-256 checksum of every input listed in pipeline/sources.json.
     If any file is missing or different, it stops. Nothing is downloaded here.
  2. Reads, for each year: rates (active non-Postal employee, biweekly), plan key,
     and plan benefits (in-network). Joins them by enrollment code.
  3. Applies the documented corrections in pipeline/overrides.json.
  4. Builds ZIP -> plan availability for the target year from the target year's
     OPM service-area file plus the Census ZIP-to-county relationship file.
  5. Writes data.json in the format fehb-compare/app.js expects, with provenance.

Rules for missing values (see pipeline/README.md):
  * deductible blank / "None" / "Not applicable"  -> 0   (OPM's tool shows "None")
  * out-of-pocket maximum blank                   -> null (unknown; shown as a dash)
  * HSA/HRA blank / "Not applicable"              -> 0
  * a premium is never filled in: a plan missing from a year's rates file has no
    value for that year.
"""
import argparse
import csv
import datetime as dt
import hashlib
import json
import os
import re
import sys
from collections import defaultdict

import pandas as pd

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PIPE = os.path.join(ROOT, 'pipeline')
ENROLL = ('Self', 'Self Plus One', 'Self & Family')
# Enrollment-code suffix groups used by the service-area file.
SUFFIX_GROUPS = {'132': ('1', '3', '2'), '465': ('4', '6', '5')}
ACTIVE_RATE_TYPE = {2024: 'All Active Federal Employees (including Postal)',
                    2025: 'Active Federal Employees'}  # 2026+: 'NP Active'
STATE_FIPS = {'01': 'AL', '02': 'AK', '04': 'AZ', '05': 'AR', '06': 'CA', '08': 'CO', '09': 'CT', '10': 'DE',
              '11': 'DC', '12': 'FL', '13': 'GA', '15': 'HI', '16': 'ID', '17': 'IL', '18': 'IN', '19': 'IA',
              '20': 'KS', '21': 'KY', '22': 'LA', '23': 'ME', '24': 'MD', '25': 'MA', '26': 'MI', '27': 'MN',
              '28': 'MS', '29': 'MO', '30': 'MT', '31': 'NE', '32': 'NV', '33': 'NH', '34': 'NJ', '35': 'NM',
              '36': 'NY', '37': 'NC', '38': 'ND', '39': 'OH', '40': 'OK', '41': 'OR', '42': 'PA', '44': 'RI',
              '45': 'SC', '46': 'SD', '47': 'TN', '48': 'TX', '49': 'UT', '50': 'VT', '51': 'VA', '53': 'WA',
              '54': 'WV', '55': 'WI', '56': 'WY', '60': 'AS', '66': 'GU', '69': 'MP', '70': 'PW', '64': 'FM', '68': 'MH', '72': 'PR',
              '78': 'VI'}


class BuildError(Exception):
    pass


# ---------------------------------------------------------------- helpers
def clean(v):
    if v is None or (isinstance(v, float) and pd.isna(v)):
        return ''
    return re.sub(r'\s+', ' ', str(v)).strip()


def parse_amount(v):
    """Return (number or None, kind) where kind is 'number', 'none' or 'blank'."""
    s = clean(v)
    if s == '':
        return None, 'blank'
    if s.lower() in ('none', 'not applicable', 'n/a', 'na', 'no deductible'):
        return None, 'none'
    try:
        return float(s.replace('$', '').replace(',', '')), 'number'
    except ValueError:
        raise BuildError(f'unparseable dollar amount {s!r}')


def benefit_value(field, v):
    num, kind = parse_amount(v)
    if kind == 'number':
        return num
    if field == 'oopm':
        return None  # no published maximum: unknown, never shown as $0
    return 0  # deductible / hsa: blank or "none" means $0


def sha256(path):
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        for chunk in iter(lambda: f.read(1 << 20), b''):
            h.update(chunk)
    return h.hexdigest()


def read_xlsx(path):
    d = pd.read_excel(path, dtype=str)
    d.columns = [clean(c) for c in d.columns]
    return d


# ---------------------------------------------------------------- sources
def load_sources(years):
    man = json.load(open(os.path.join(PIPE, 'sources.json')))
    files = defaultdict(dict)
    for s in man['opm_fehb_puf']:
        if s['year'] in years:
            files[s['year']][s['kind']] = s
    for s in man['geography']:
        files['geo'][s['kind']] = s
    problems = []
    for group in files.values():
        for s in group.values():
            p = os.path.join(ROOT, s['path'])
            if not os.path.exists(p):
                problems.append(f'missing: {s["path"]}')
            elif sha256(p) != s['sha256']:
                problems.append(f'checksum mismatch: {s["path"]}')
    for y in years:
        for k in ('rates', 'plan_key', 'benefits'):
            if k not in files[y]:
                problems.append(f'no {k} file listed for {y} in sources.json')
    if problems:
        raise BuildError('source verification failed:\n  ' + '\n  '.join(problems))
    return man, files


# ---------------------------------------------------------------- readers
def read_rates(path, year):
    d = read_xlsx(path)
    freq = next(c for c in d.columns if c.replace(' ', '').lower() == 'biweekly/monthly')
    suffix = d.columns[1]  # enrollment-code suffix column (header text varies by year)
    rate_type = ACTIVE_RATE_TYPE.get(year, 'NP Active')
    sel = d[(d['Rate Type'].map(clean) == rate_type) & (d[freq].map(clean) == 'Biweekly')]
    if sel.empty:
        raise BuildError(f'{year}: no rows for rate type {rate_type!r}, Biweekly')
    out = {}
    for _, r in sel.iterrows():
        ec = clean(r['Plan Code']) + clean(r[suffix])
        if ec in out:
            raise BuildError(f'{year}: duplicate rate row for {ec}')
        emp = float(clean(r['Employee Pays']).replace(',', ''))
        gov = float(clean(r['Government Pays']).replace(',', ''))
        out[ec] = {'emp': round(emp, 2), 'total': round(emp + gov, 2),
                   'option_label': clean(r['Plan Code Option Type'])}
    return out


def read_plan_key(path, year):
    d = read_xlsx(path)
    out = {}
    for _, r in d.iterrows():
        ec = clean(r['Enrollment Code'])
        if not ec or ec in out:
            continue  # 2024/2025 plan keys repeat each code once per state
        out[ec] = {
            'plan_code': clean(r['Plan Code']),
            'plan_code_name': clean(r['Plan Code Name']),
            'carrier': clean(r.get('Carrier Name', '')),
            'option_name': clean(r.get('Plan Option Name', '')),
            'option_type': clean(r.get('Plan Option Type', r.get('Plan Code Option Type', ''))),
            'enrollment': clean(r['Enrollment Type']),
            'network_type': clean(r['Network Type']),
            'brochure': clean(r['Brochure Number']).replace('RI ', '').replace('RI', '').strip(),
        }
    return out


def read_benefits(path, year):
    d = read_xlsx(path)
    out = {}
    if 'In-network/out-of-network' in d.columns:  # 2026 and later
        d = d[d['In-network/out-of-network'].map(clean) == 'In-network']
        cols = {'ded': 'Annual deductible ({})', 'oopm': 'Annual out-of-pocket maximum ({})',
                'hsa': 'Medical account contribution ({})'}
        opt_col = 'Plan Option Name'
    else:  # 2024, 2025
        d = d[d['Network Type'].map(clean) == 'In-Network 1']
        cols = {'ded': 'Calendar Year Deductible {}', 'oopm': 'Catastrophic Limit {}',
                'hsa': 'Premium Pass Through HSA/HRA Contribution {}'}
        opt_col = 'Plan Code Option'
    for _, r in d.iterrows():
        key = (clean(r['Plan Code']), clean(r[opt_col]).lower())
        if key in out:
            raise BuildError(f'{year}: duplicate benefits row {key}')
        out[key] = {et: {f: benefit_value(f, r[c.format(et)]) for f, c in cols.items()} for et in ENROLL}
    return out


# ---------------------------------------------------------------- plans
def build_plans(files, years, target, overrides, plan_pages, brochures):
    per_year = {}
    for y in years:
        rates = read_rates(os.path.join(ROOT, files[y]['rates']['path']), y)
        pk = read_plan_key(os.path.join(ROOT, files[y]['plan_key']['path']), y)
        ben = read_benefits(os.path.join(ROOT, files[y]['benefits']['path']), y)
        missing_pk = sorted(set(rates) - set(pk))
        if missing_pk:
            raise BuildError(f'{y}: enrollment codes in rates but not in plan key: {missing_pk}')
        recs = {}
        for ec, r in rates.items():
            k = pk[ec]
            opt_key = (k['option_name'] or k['option_type']).lower()
            b = ben.get((k['plan_code'], opt_key))
            if b is None:
                raise BuildError(f'{y}: no in-network benefits row for {ec} {k["plan_code"]} {opt_key!r}')
            if k['enrollment'] not in ENROLL:
                raise BuildError(f'{y}: unknown enrollment type {k["enrollment"]!r} for {ec}')
            recs[ec] = {**k, **r, **b[k['enrollment']]}
        per_year[y] = recs

    # Option labels: OPM's 2027 plan information pages (short labels, e.g. "High",
    # "Standard"), which match the official brochures. Fallback: rates-file label.
    page_label = {}
    restricted_codes = set()
    for st in plan_pages['states'].values():
        for row in st['rows']:
            for c in row['enrollment_codes']:
                page_label[c] = row['option']
                if 'Specific Groups' in row['section']:
                    restricted_codes.add(c)

    code_to_broch = {}
    for num, b in brochures['brochures'].items():
        for c in b['codes']:
            code_to_broch[c] = num

    applied = []
    plans = []
    all_codes = sorted(set().union(*per_year.values()))
    for ec in all_codes:
        present = [y for y in years if ec in per_year[y]]
        last = per_year[present[-1]][ec]
        pc = last['plan_code']
        name = overrides['plan_name'].get(pc, last['plan_code_name'])
        if pc in overrides['plan_name']:
            applied.append({'type': 'plan_name', 'enrollment_code': ec, 'from': last['plan_code_name'], 'to': name})
        option = page_label.get(ec) if present[-1] == target else None
        option = option or last['option_label'] or last['option_name']
        ptype = last['option_type'] if last['option_type'] in ('HDHP', 'CDHP') else 'Traditional'
        p = {'enrollment_code': ec, 'plan_code': pc, 'option': option, 'enrollment': last['enrollment'],
             'plan_name': name, 'plan_structure': last['network_type'], 'plan_type': ptype,
             'brochure': last['brochure']}
        # Brochure link: only an official target-year PDF whose contents were verified.
        bn = code_to_broch.get(ec) if target in present else None
        b = brochures['brochures'].get(bn) if bn else None
        if b and b['status'] == 'verified':
            p.update({'brochure': bn, 'brochure_url': b['url'], 'brochure_year': brochures['year'],
                      'brochure_requested_year': target, 'brochure_status': 'verified'})
        else:
            p.update({'brochure_url': None, 'brochure_year': None, 'brochure_requested_year': target,
                      'brochure_status': 'not-offered' if target not in present else 'unverified'})
        elig = overrides['eligibility'].get(pc)
        if elig and target in present:
            p['eligibility_note'] = elig['note']
            p['eligibility_restricted'] = bool(elig['restricted'])
            p['eligibility_source'] = elig['source']
        for y in years:
            r = per_year[y].get(ec)
            for f in ('emp', 'total', 'ded', 'oopm', 'hsa'):
                p[f'{f}_{y}'] = r[f] if r else None
        plans.append(p)

    # Restricted plans per OPM must all carry an eligibility note.
    by_code = {p['enrollment_code']: p for p in plans}
    for c in restricted_codes:
        if c in by_code and not by_code[c].get('eligibility_restricted'):
            raise BuildError(f'{c} is "open only to specific groups" on OPM plan pages but has no eligibility override')

    for o in overrides['benefits']:
        for ec in o['codes']:
            p = by_code[ec]
            key = f"{o['field']}_{o['year']}"
            if p[key] != o['puf_value']:
                raise BuildError(f'override for {ec} {key} expects PUF value {o["puf_value"]}, found {p[key]}; '
                                 'the source file changed - review the override')
            applied.append({'type': 'benefit', 'enrollment_code': ec, 'field': key, 'from': p[key],
                            'to': o['value'], 'source': o['source']})
            p[key] = o['value']
    return plans, per_year, applied


# ---------------------------------------------------------------- geography
def load_census(path):
    counties = defaultdict(dict)  # zcta -> county -> land area of the overlap
    names = {}
    with open(path, encoding='utf-8-sig') as f:
        for r in csv.DictReader(f, delimiter='|'):
            names[r['GEOID_COUNTY_20']] = r['NAMELSAD_COUNTY_20']
            if r['GEOID_ZCTA5_20']:
                counties[r['GEOID_ZCTA5_20']][r['GEOID_COUNTY_20']] = (int(r['AREALAND_PART'] or 0),
                                                                     int(r['AREAWATER_PART'] or 0))
    return counties, names


def read_service_area(path, label_for):
    d = read_xlsx(path).fillna('')
    nationwide, statewide = set(), defaultdict(set)
    countywide, ziplist = defaultdict(set), defaultdict(set)
    ziplist_county = defaultdict(set)
    for _, r in d.iterrows():
        pc, grp = clean(r['Plan Code']), clean(r['Enrollment Code'])
        if grp not in SUFFIX_GROUPS:
            raise BuildError(f'unexpected service-area enrollment group {grp!r} for {pc}')
        key = label_for(pc, grp)
        if key is None:
            raise BuildError(f'service area lists {pc}/{grp} but it has no target-year rates')
        if clean(r['Nationwide (Y/N)']) == 'Y':
            nationwide.add(key)
        elif clean(r['Statewide (Y/N)']) == 'Y':
            statewide[clean(r['State code'])].add(key)
        elif clean(r['Countywide (Y/N)']) == 'Y':
            countywide[clean(r['County FIPS']).zfill(5)].add(key)
        else:
            for z in re.split(r'[,\s]+', clean(r['ZIP code'])):
                if z:
                    ziplist[z.zfill(5)].add(key)
                    ziplist_county[z.zfill(5)].add(clean(r['County FIPS']).zfill(5))
    return nationwide, statewide, countywide, ziplist, ziplist_county


def build_geography(files, target, plans, overrides):
    target_plans = {p['enrollment_code']: p for p in plans if p.get(f'emp_{target}') is not None}

    def label_for(pc, grp):
        p = target_plans.get(pc + SUFFIX_GROUPS[grp][0])
        return (pc, p['option']) if p else None

    nw, sw, cw, zl, zl_county = read_service_area(os.path.join(ROOT, files[target]['service_area']['path']), label_for)
    census, county_names = load_census(os.path.join(ROOT, files['geo']['census_zcta_county']['path']))
    legacy = json.load(open(os.path.join(ROOT, files['geo']['legacy_zip_county']['path'])))
    remap = {k: v for k, v in overrides['county_fips_remap'].items() if not k.startswith('_')}
    valid_counties = set(county_names)
    for c in list(cw):
        if c not in valid_counties:
            raise BuildError(f'service area uses county {c} that is not a Census 2020 county')

    def plans_in(county):
        return sw.get(STATE_FIPS.get(county[:2], ''), set()) | cw.get(county, set())

    military = {pre: code for code, pres in overrides['military_zip_prefixes'].items()
                if not code.startswith('_') for pre in pres}
    zips = sorted(set(census) | set(legacy) | set(zl))
    zip_sets, zip_state, zip_meta = {}, {}, {}
    stats = defaultdict(int)
    for z in zips:
        if z[:3] in military:
            # APO/FPO address: no local service area applies; nationwide plans only.
            zip_sets[z] = [[pc, opt] for pc, opt in sorted(nw)]
            zip_state[z] = military[z[:3]]
            zip_meta[z] = {'primary': [], 'secondary': [], 'military': True}
            stats['military_apo_fpo'] += 1
            continue
        # Candidate counties for this ZIP:
        #   census: counties the Census ZCTA overlaps (land area of each overlap)
        #   opm:    counties OPM's own service-area ZIP lists place this ZIP in
        #   legacy: the single county in the legacy crosswalk (unknown provenance)
        parts = census.get(z, {})
        opm = sorted(c for c in zl_county.get(z, ()) if c in valid_counties)
        lc = legacy.get(z)
        legacy_counties = [lc] if lc in valid_counties else list(remap.get(lc, []))
        stats['zcta' if parts else 'not_zcta'] += 1
        # Primary county - the county whose plans are shown as fully available:
        #  1. the legacy county, when it is a single valid county that agrees with
        #     Census (if a ZCTA) and with OPM's ZIP lists (if listed there);
        #  2. otherwise the county OPM's ZIP lists give (several -> all of them);
        #  3. otherwise the Census county with the largest land-area overlap;
        #  4. otherwise every successor of an obsolete legacy code.
        if (len(legacy_counties) == 1 and (not parts or lc in parts) and (not opm or lc in opm)):
            primary = legacy_counties
            stats['primary_legacy'] += 1
        elif opm:
            primary = [c for c in opm if not parts or c in parts] or opm
            stats['primary_opm_ziplist'] += 1
        elif parts:
            primary = [max(parts, key=lambda c: (parts[c][0], parts[c][1], c))]
            stats['primary_census'] += 1
        else:
            primary = legacy_counties
            stats['primary_legacy_remapped' if primary else 'primary_none'] += 1
        # Every other county the ZIP may touch: its plans are shown as "partial".
        secondary = [c for c in sorted(set(parts) | set(opm) | set(legacy_counties)) if c not in primary]
        if len(primary) > 1:
            # A plan is certain only if offered in every primary county.
            secondary = sorted(set(secondary) | set(primary))
        full = set(nw) | zl.get(z, set())
        if primary:
            full |= set.intersection(*(plans_in(c) for c in primary))
        elif legacy.get(z, '')[:2] in STATE_FIPS:
            # county unknown (invalid legacy code): statewide plans of its state only
            full |= sw.get(STATE_FIPS[legacy[z][:2]], set())
            stats['state_only'] += 1
        partial = defaultdict(set)
        for c in secondary:
            for k in plans_in(c) - full:
                partial[k].add(county_names.get(c, c))
        entries = [[pc, opt] for pc, opt in sorted(full)]
        entries += [[pc, opt, 'partial', '; '.join(sorted(cs))] for (pc, opt), cs in sorted(partial.items())]
        if partial:
            stats['zips_with_partial'] += 1
        zip_sets[z] = entries
        st_county = (primary or [legacy.get(z, '')])[0]
        if st_county[:2] in STATE_FIPS:
            zip_state[z] = STATE_FIPS[st_county[:2]]
        elif zl_county.get(z):
            zip_state[z] = STATE_FIPS.get(sorted(zl_county[z])[0][:2], '')
        zip_meta[z] = {'primary': primary, 'secondary': secondary}

    # de-duplicate plan sets
    set_index, plan_sets, zip_index = {}, [], {}
    for z, entries in zip_sets.items():
        key = json.dumps(entries)
        if key not in set_index:
            set_index[key] = len(plan_sets)
            plan_sets.append(entries)
        zip_index[z] = set_index[key]
    stats['zips'] = len(zip_index)
    stats['plan_sets'] = len(plan_sets)
    return plan_sets, zip_index, zip_state, dict(stats), zip_meta


# ---------------------------------------------------------------- main
def build(years, target, out_path):
    man, files = load_sources(years)
    overrides = json.load(open(os.path.join(PIPE, 'overrides.json')))
    plan_pages = json.load(open(os.path.join(PIPE, 'inputs', f'opm_plan_pages_{target}.json')))
    brochures = json.load(open(os.path.join(PIPE, 'inputs', f'brochures_{target}.json')))
    plans, per_year, applied = build_plans(files, years, target, overrides, plan_pages, brochures)
    plan_sets, zip_index, zip_state, geo_stats, _ = build_geography(files, target, plans, overrides)

    source_files = {}
    for y in years:
        source_files[str(y)] = {k: {kk: s[kk] for kk in ('path', 'url', 'date_in_filename', 'accessed', 'sha256')}
                                for k, s in files[y].items()}
    data = {
        'plans': plans,
        'plan_sets': plan_sets,
        'zip_index': zip_index,
        'zip_state': zip_state,
        'years': years,
        'meta': {
            'rate_type': 'Non-Postal Active Federal Employees, Biweekly',
            'source': 'OPM FEHB Public Use Files',
            'last_updated': dt.date.today().isoformat(),
            'availability_year': target,
            'generator': 'pipeline/build_data.py',
            'source_files': source_files,
            'geography_sources': {k: {kk: v for kk, v in s.items() if kk != 'kind'} for k, s in files['geo'].items()},
            'geography_stats': geo_stats,
            'plan_counts': {str(y): len(per_year[y]) for y in years},
            'overrides_applied': applied,
            'missing_value_rules': {
                'ded': 'blank or "None"/"Not applicable" in OPM file -> 0 (no deductible)',
                'oopm': 'blank in OPM file -> null (unknown)',
                'hsa': 'blank or "Not applicable" in OPM file -> 0',
                'premiums': 'never filled in; null when the plan is not in that year\'s rates file',
            },
        },
    }
    with open(out_path, 'w') as f:
        json.dump(data, f, separators=(',', ':'))
    return data


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--years', help='comma-separated plan years, e.g. 2024,2025,2026,2027')
    ap.add_argument('--target-year', type=int, help='year whose service area, brochures and plan list are shown')
    ap.add_argument('--out', default=os.path.join(ROOT, 'fehb-compare', 'data.json'))
    a = ap.parse_args(argv)
    man = json.load(open(os.path.join(PIPE, 'sources.json')))
    all_years = sorted({s['year'] for s in man['opm_fehb_puf']})
    target = a.target_year or max(all_years)
    years = [int(y) for y in a.years.split(',')] if a.years else [y for y in all_years if target - 3 <= y <= target]
    if target not in years:
        raise SystemExit('--target-year must be one of --years')
    try:
        data = build(years, target, a.out)
    except BuildError as e:
        raise SystemExit(f'BUILD FAILED: {e}')
    print(f'wrote {a.out}: {len(data["plans"])} plan records, years {years}, '
          f'{len(data["zip_index"])} ZIPs, {len(data["plan_sets"])} plan sets')
    print('geography:', data['meta']['geography_stats'])
    print('overrides applied:', len(data['meta']['overrides_applied']))


if __name__ == '__main__':
    main()
