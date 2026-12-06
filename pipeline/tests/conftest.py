"""Showcase-only pytest hook.

The full suite (22 tests) runs in the private production repository, which holds every input
listed in pipeline/sources.json. Some of those inputs are not included in this public
repository (see NOTICE.md), so tests that rebuild the dataset or read those files are
skipped here with a clear reason instead of failing.
"""
import json
import os

import pytest

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
NEEDS_INPUTS = {'test_checksum_mismatch_stops_the_build', 'test_override_refuses_to_apply_if_source_changed'}
NEEDS_BASELINE = {'test_validator_catches_production_errors'}


def _missing_inputs():
    man = json.load(open(os.path.join(ROOT, 'pipeline', 'sources.json')))
    paths = [s['path'] for group in man.values() if isinstance(group, list) for s in group if 'path' in s]
    return [p for p in paths if not os.path.exists(os.path.join(ROOT, p))]


def pytest_collection_modifyitems(config, items):
    missing = _missing_inputs()
    baseline = os.path.join(ROOT, 'audit', 'baseline', 'data.production-2026-10-25.json')
    for item in items:
        name = item.originalname if hasattr(item, 'originalname') else item.name
        if missing and ('built' in getattr(item, 'fixturenames', ()) or name in NEEDS_INPUTS):
            item.add_marker(pytest.mark.skip(
                reason=f'needs the full pipeline inputs ({len(missing)} files not in the public repository)'))
        elif name in NEEDS_BASELINE and not os.path.exists(baseline):
            item.add_marker(pytest.mark.skip(reason='needs the archived October 2026 production data'))
