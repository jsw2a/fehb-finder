"""Shared, dependency-free source manifest checks for the builder and validator."""
import hashlib
from pathlib import Path

OPM_KINDS = ('rates', 'plan_key', 'benefits', 'service_area', 'payroll')
GEO_KINDS = ('census_zcta_county',)
INPUT_KINDS = ('overrides', 'plan_pages', 'brochures', 'reference')
# The curated public demo is intentionally limited to these ZIP codes.
DEMO_ZIPS = ('22201', '20001', '10001', '02108', '15213', '30303', '60601', '77002', '80202', '98101', '99501', '96813', '00901', '00680', '59001', '04730', '33101', '22121', '92331', '87102', '76701', '89101', '44113', '92101', '84101', '96910', '08087')


def sha256(path):
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        for chunk in iter(lambda: f.read(1 << 20), b''):
            h.update(chunk)
    return h.hexdigest()


def source_path(root, pipe, relative):
    """Resolve repository-relative sources; support isolated pipeline test copies."""
    p = Path(relative)
    if p.is_absolute() or '..' in p.parts:
        raise ValueError(f'invalid source path: {relative}')
    if p.parts[0] == 'pipeline':
        return Path(pipe).joinpath(*p.parts[1:])
    return Path(root) / p


def catalog(manifest, years, target):
    """Select exactly the required source entries, rejecting omissions/duplicates."""
    groups = {y: {} for y in years}
    groups.update({'geo': {}, 'inputs': {}})
    errors = []

    def add(group, entry):
        kind = entry['kind']
        allowed = OPM_KINDS if group in years else GEO_KINDS if group == 'geo' else INPUT_KINDS
        if kind not in allowed:
            errors.append(f'unexpected public source entry {group} {kind}')
            return
        if kind in groups[group]:
            errors.append(f'duplicate source entry {group} {kind}')
        groups[group][kind] = entry

    for s in manifest['opm_fehb_puf']:
        if s['year'] in years:
            add(s['year'], s)
    for s in manifest['geography']:
        add('geo', s)
    for s in manifest.get('pipeline_inputs', []):
        if s.get('year', target) == target:
            add('inputs', s)

    for group, kinds in [(y, OPM_KINDS) for y in years] + [('geo', GEO_KINDS), ('inputs', INPUT_KINDS)]:
        for kind in kinds:
            if kind not in groups[group]:
                errors.append(f'no {kind} file listed for {group} in sources.json')
    expected_paths = {
        'overrides': 'pipeline/overrides.json',
        'plan_pages': f'pipeline/inputs/opm_plan_pages_{target}.json',
        'brochures': f'pipeline/inputs/brochures_{target}.json',
        'reference': 'audit/reference_puf.json',
    }
    for k, path in expected_paths.items():
        if k in groups['inputs'] and groups['inputs'][k]['path'] != path:
            errors.append(f'wrong path for {k}: expected {path}')
    return groups, errors


def verify_files(root, pipe, groups):
    errors = []
    for group in groups.values():
        for s in group.values():
            path = source_path(root, pipe, s['path'])
            if not path.is_file():
                errors.append(f'missing: {s["path"]}')
            elif sha256(path) != s['sha256']:
                errors.append(f'checksum mismatch: {s["path"]}')
    return errors


def metadata(group):
    return {k: {kk: v for kk, v in s.items() if kk != 'kind'} for k, s in group.items()}
