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
    assert validate.demo_errors(data, ref) == []


def test_committed_data_json_is_current_build(built):
    """fehb-compare/data.json must be exactly what the pipeline produces (except the build date)."""
    data, _ = built
    committed = json.load(open(os.path.join(ROOT, 'fehb-compare', 'data.json')))
    for d in (data, committed):
        d['meta'].pop('last_updated', None)
    assert committed == data


@pytest.fixture
def committed():
    return json.load(open(os.path.join(ROOT, 'fehb-compare', 'data.json')))


def test_plan_counts(committed):
    data = committed
    assert data['meta']['plan_counts'] == {'2024': 468, '2025': 438, '2026': 396, '2027': 354}


def test_known_corrections(committed):
    data = committed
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


def test_unchanged_premiums_are_genuine(committed):
    data = committed
    same = sorted(p['enrollment_code'] for p in data['plans']
                  if p['emp_2026'] is not None and p['emp_2027'] == p['emp_2026'])
    assert same == ['254', '255', '256', '314', '315', '316', '341', '342', '343',
                    'B41', 'B42', 'B43', 'B44', 'B45', 'B46']


def test_restricted_plans_are_labelled(committed):
    data = committed
    for p in data['plans']:
        if p['plan_code'] in ('40', '43') and p['emp_2027'] is not None:
            assert p['eligibility_restricted'] is True and p['eligibility_note']


def test_every_2027_plan_links_to_a_verified_2027_brochure(committed):
    data = committed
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


def test_demo_zip_fixes(committed):
    assert '00680' in committed['zip_index']
    assert ('F5', 'CDHP') in shown(committed, '33101')
    entries = {tuple(e[:2]): e[2:] for e in committed['plan_sets'][committed['zip_index']['08087']]}
    assert entries[('JR', 'Basic')] == ['partial', 'Ocean County']
    assert entries[('JR', 'High')] == ['partial', 'Ocean County']


def test_candidate_counties_uses_all_official_positive_land_and_opm():
    parts = {'51015': (100, 0), '51125': (1, 0), '51199': (0, 20)}
    assert build_data.candidate_counties(parts, set()) == ({'51015', '51125'}, '51015')
    assert build_data.candidate_counties(parts, {'51127'})[0] == {'51015', '51125', '51127'}
    assert build_data.candidate_counties({'51199': (0, 20)}, set())[0] == {'51199'}


def test_availability_intersects_counties_and_keeps_explicit_zip_matches():
    both = ('AA', 'Basic'); only_a = ('BB', 'High'); only_b = ('CC', 'Standard')
    direct = ('DD', 'High'); nationwide = ('EE', 'High')
    availability = {'a': {both, only_a}, 'b': {both, only_b}}
    entries = build_data.classify_availability({'a', 'b'}, {nationwide}, {direct},
                                              availability.__getitem__, {'a': 'County A', 'b': 'County B'})
    assert {tuple(e) for e in entries} == {both, direct, nationwide,
        (*only_a, 'partial', 'County A'), (*only_b, 'partial', 'County B')}


# ------------------------------------------------------------------ safety
def test_checksum_mismatch_stops_the_build(tmp_path, monkeypatch):
    pipe = tmp_path / 'pipeline'
    shutil.copytree(os.path.join(ROOT, 'pipeline'), pipe, ignore=shutil.ignore_patterns('tests', '__pycache__'))
    man = json.load(open(pipe / 'sources.json'))
    next(e for e in man['pipeline_inputs'] if e['kind'] == 'overrides')['sha256'] = '0' * 64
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
    man = json.load(open(pipe / 'sources.json'))
    next(e for e in man['pipeline_inputs'] if e['kind'] == 'overrides')['sha256'] = build_data.sha256(pipe / 'overrides.json')
    json.dump(man, open(pipe / 'sources.json', 'w'))
    monkeypatch.setattr(build_data, 'PIPE', str(pipe))
    with pytest.raises(build_data.BuildError, match='expects PUF value'):
        build_data.build([2024, 2025, 2026, 2027], 2027, str(tmp_path / 'out.json'))


def test_committed_demo_passes_all_checks(committed):
    assert validate.verify_bundled_inputs(committed) == []
    assert validate.demo_errors(committed, json.load(open(REFERENCE))) == []
    assert len(committed['plans']) == 486
    assert len(committed['zip_index']) == 27


def test_forged_override_rejected(committed):
    p = next(p for p in committed['plans'] if p['enrollment_code'] == '104')
    old = p['ded_2027']; p['ded_2027'] = old + 1
    committed['meta']['overrides_applied'].append({'type': 'benefit', 'enrollment_code': '104',
        'field': 'ded_2027', 'from': old, 'to': old+1, 'source': 'forged'})
    errors = validate.demo_errors(committed, json.load(open(REFERENCE)))
    assert any('benefit override metadata' in e and '104' in e for e in errors)
    assert any('104 2027 ded' in e for e in errors)


def test_both_sides_of_approved_override_are_checked(committed):
    ref = json.load(open(REFERENCE))
    p = next(p for p in committed['plans'] if p['enrollment_code'] == 'A84')
    p['oopm_2027'] = 6500
    ref['2027']['A84']['oopm'] = 7100
    errors = validate.demo_errors(committed, ref)
    assert any('A84' in e and 'approved override value' in e for e in errors)
    assert any('expects PUF' in e and 'A84' in e for e in errors)


def test_missing_provenance_rejected(committed):
    committed['meta']['pipeline_inputs'].pop('brochures')
    assert any('meta.pipeline_inputs' in e for e in validate.demo_errors(committed))


def test_extra_zip_rejected(committed):
    committed['zip_index']['99999'] = 0
    committed['zip_state']['99999'] = 'AK'
    assert any('27 demo ZIP codes' in e for e in validate.demo_errors(committed))


def test_bundled_input_tampering_rejected(committed, tmp_path, monkeypatch):
    pipe = tmp_path / 'pipeline'
    shutil.copytree(os.path.join(ROOT, 'pipeline'), pipe, ignore=shutil.ignore_patterns('tests', '__pycache__'))
    with open(pipe / 'overrides.json', 'a') as f:
        f.write('\n')
    monkeypatch.setattr(validate, 'PIPE', str(pipe))
    assert 'checksum mismatch: pipeline/overrides.json' in validate.verify_bundled_inputs(committed)


def test_manifest_rejects_undocumented_geography():
    from provenance import catalog
    manifest = json.load(open(os.path.join(ROOT, 'pipeline', 'sources.json')))
    manifest['geography'].append({'kind': 'legacy_zip_county'})
    _, errors = catalog(manifest, [2024, 2025, 2026, 2027], 2027)
    assert 'unexpected public source entry geo legacy_zip_county' in errors
