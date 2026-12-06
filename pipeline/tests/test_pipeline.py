"""Automated tests for the FEHB Finder data pipeline.

Run from the repository root:
    python -m pytest pipeline/tests -q

The build test reads the official OPM files in opm-data/ (about 10 seconds).
"""
import json
import os
import shutil
import sys

import pytest

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, os.path.join(ROOT, 'pipeline'))

import build_data  # noqa: E402
import validate  # noqa: E402

REFERENCE = os.path.join(ROOT, 'audit', 'reference_puf.json')
SNAPSHOTS = os.path.join(ROOT, 'audit', 'opm_tool_snapshots')


# ------------------------------------------------------------------ unit tests
@pytest.mark.parametrize('raw,expected', [
    ('$1,500', (1500.0, 'number')),
    ('750', (750.0, 'number')),
    ('', (None, 'blank')),
    (None, (None, 'blank')),
    ('Not applicable', (None, 'none')),
    ('NONE', (None, 'none')),
    ('NOT APPLICABLE', (None, 'none')),
])
def test_parse_amount(raw, expected):
    assert build_data.parse_amount(raw) == expected


def test_parse_amount_rejects_text():
    with pytest.raises(build_data.BuildError):
        build_data.parse_amount('see brochure')


def test_missing_value_rules():
    # deductible and HSA: blank / none -> 0 ; out-of-pocket max: blank -> unknown (None)
    assert build_data.benefit_value('ded', '') == 0
    assert build_data.benefit_value('ded', 'Not applicable') == 0
    assert build_data.benefit_value('hsa', 'Not applicable') == 0
    assert build_data.benefit_value('oopm', '') is None
    assert build_data.benefit_value('oopm', '$9,000') == 9000.0


# ------------------------------------------------------------------ build tests
@pytest.fixture(scope='session')
def built(tmp_path_factory):
    out = tmp_path_factory.mktemp('build') / 'data.json'
    data = build_data.build([2024, 2025, 2026, 2027], 2027, str(out))
    return json.loads(out.read_text()), data


def test_build_passes_validation_and_matches_independent_reference(built):
    data, _ = built
    ref = json.load(open(REFERENCE))
    assert validate.validate(data, ref) == []


def test_committed_data_json_is_current_build(built):
    """fehb-compare/data.json must be exactly what the pipeline produces (except the build date)."""
    data, _ = built
    committed = json.load(open(os.path.join(ROOT, 'fehb-compare', 'data.json')))
    for d in (data, committed):
        d['meta'].pop('last_updated', None)
    assert committed == data


def test_plan_counts(built):
    data, _ = built
    assert data['meta']['plan_counts'] == {'2024': 468, '2025': 438, '2026': 396, '2027': 354}


def test_known_corrections(built):
    data, _ = built
    p = {x['enrollment_code']: x for x in data['plans']}
    # Values the October 2026 site had wrong (confirmed by OPM PUF, OPM tool and brochure)
    assert p['NM1']['oopm_2027'] == 3500 and p['NM2']['oopm_2027'] == 7000
    assert p['YJ1']['ded_2027'] == 4800 and p['YJ2']['ded_2027'] == 9600
    assert p['9K4']['hsa_2027'] == 750 and p['9K5']['hsa_2027'] == 1500
    assert p['UX2']['oopm_2027'] == 13000
    assert p['A84']['ded_2027'] == 350
    # Brochure-based overrides where the OPM spreadsheet disagrees with the brochure
    assert p['A84']['oopm_2027'] == 6000 and p['A85']['oopm_2027'] == 12000
    assert p['UX1']['oopm_2027'] == 6500
    # TakeCare HDHP: OPM's 2026/2027 PUF holds the monthly HSA amount; brochure annual credit used
    assert p['KX1']['hsa_2027'] == 509.21 and p['KX2']['hsa_2027'] == 1365.20 and p['KX3']['hsa_2027'] == 1229.35
    assert p['KX1']['hsa_2026'] == 444.99
    # Blank 2025 out-of-pocket max is unknown, not $0
    assert p['YJ6']['oopm_2025'] is None
    # Carrier name instead of OPM's generic product label
    assert p['8W4']['plan_name'] == 'UPMC Health Plan'
    # Sharp option label follows the 2027 brochure, not the plan key's "High Option"
    assert p['YJ4']['option'] == 'Standard'


def test_unchanged_premiums_are_genuine(built):
    data, _ = built
    same = sorted(p['enrollment_code'] for p in data['plans']
                  if p['emp_2026'] is not None and p['emp_2027'] == p['emp_2026'])
    assert same == ['254', '255', '256', '314', '315', '316', '341', '342', '343',
                    'B41', 'B42', 'B43', 'B44', 'B45', 'B46']


def test_restricted_plans_are_labelled(built):
    data, _ = built
    for p in data['plans']:
        if p['plan_code'] in ('40', '43') and p['emp_2027'] is not None:
            assert p['eligibility_restricted'] is True and p['eligibility_note']


def test_every_2027_plan_links_to_a_verified_2027_brochure(built):
    data, _ = built
    for p in data['plans']:
        if p['emp_2027'] is not None:
            assert p['brochure_status'] == 'verified'
            assert '/2027/brochures/' in p['brochure_url']


# ------------------------------------------------------------------ geography
def shown(data, z, partial=False):
    out = set()
    for e in data['plan_sets'][data['zip_index'][z]]:
        if len(e) > 2 and not partial:
            continue
        out.add((e[0], e[1]))
    return out


def test_military_zips_show_nationwide_plans_only(built):
    data, _ = built
    nationwide = shown(data, '09011')
    assert data['zip_state']['09011'] == 'AE'
    assert data['zip_state']['96202'] == 'AP'
    assert shown(data, '96202') == nationwide
    assert {pc for pc, _ in nationwide} <= {'10', '11', '13', '25', '31', '34', '40', '42', '43', '44', '45', '47'}


def test_zip_fixes(built):
    data, _ = built
    assert '00680' in data['zip_index']                      # Mayaguez PR was not searchable
    assert any(pc == 'F5' for pc, _ in shown(data, '33101'))  # Miami-Dade county code fixed
    assert any(pc == 'JS' for pc, _ in shown(data, '47614'))  # Indiana statewide Aetna


def test_against_opm_tool_snapshots(built):
    """Every plan OPM's comparison tool lists for a ZIP must be shown (in full or as partial),
    except documented limitations; every plan shown in full must be in the tool, except where
    OPM's own service-area ZIP lists include it (documented source conflict)."""
    data, _ = built
    by_pair = {}
    for p in data['plans']:
        if p['emp_2027'] is not None:
            by_pair.setdefault((p['plan_code'], p['option']), set()).add(p['enrollment_code'])
    known_missing_zips = {'05601'}                       # PO Box ZIP in no source file
    known_conflicts = {'92331', '93558', '93619', '98605'}  # OPM ZIP list vs OPM tool
    fn, fp = [], []
    for f in sorted(os.listdir(SNAPSHOTS)):
        snap = json.load(open(os.path.join(SNAPSHOTS, f)))
        z = snap['zip']
        tool = {e['enrollment_code'] for pl in snap['plans'] for e in pl['enrollments'].values()}
        local = {pl['plan_code'] for pl in snap['plans']} - {'10', '11', '13', '25', '31', '34', '40', '42',
                                                              '43', '44', '45', '47'}
        if not tool or not local or z in known_missing_zips:
            continue  # tool did not locate the ZIP
        full = set().union(*(by_pair[k] for k in shown(data, z)))
        anyv = set().union(*(by_pair[k] for k in shown(data, z, partial=True)))
        fn += [(z, c) for c in tool - anyv]
        if z not in known_conflicts:
            fp += [(z, c) for c in full - tool]
    assert fn == [] and fp == []


# ------------------------------------------------------------------ safety
def test_checksum_mismatch_stops_the_build(tmp_path, monkeypatch):
    pipe = tmp_path / 'pipeline'
    shutil.copytree(os.path.join(ROOT, 'pipeline'), pipe, ignore=shutil.ignore_patterns('tests', '__pycache__'))
    man = json.load(open(pipe / 'sources.json'))
    man['opm_fehb_puf'][0]['sha256'] = '0' * 64
    json.dump(man, open(pipe / 'sources.json', 'w'))
    monkeypatch.setattr(build_data, 'PIPE', str(pipe))
    with pytest.raises(build_data.BuildError, match='checksum mismatch'):
        build_data.build([2024, 2025, 2026, 2027], 2027, str(tmp_path / 'out.json'))


def test_override_refuses_to_apply_if_source_changed(tmp_path, monkeypatch):
    pipe = tmp_path / 'pipeline'
    shutil.copytree(os.path.join(ROOT, 'pipeline'), pipe, ignore=shutil.ignore_patterns('tests', '__pycache__'))
    ov = json.load(open(pipe / 'overrides.json'))
    ov['benefits'][0]['puf_value'] = 1234
    json.dump(ov, open(pipe / 'overrides.json', 'w'))
    monkeypatch.setattr(build_data, 'PIPE', str(pipe))
    with pytest.raises(build_data.BuildError, match='expects PUF value'):
        build_data.build([2024, 2025, 2026, 2027], 2027, str(tmp_path / 'out.json'))


def test_validator_catches_production_errors():
    """The validator must flag the known errors in the October 2026 production data."""
    prod = json.load(open(os.path.join(ROOT, 'audit', 'baseline', 'data.production-2026-10-25.json')))
    errs = validate.validate(prod, json.load(open(REFERENCE)))
    assert any('NM1 2027 oopm' in e for e in errs)
    assert any('YJ1 2027 ded' in e for e in errs)
    assert any('9K4 2027 hsa' in e for e in errs)
    assert any('YJ6 2025' in e for e in errs)
